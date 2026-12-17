import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  extractApprovalItem,
  recordFromStop,
  resolve,
  renderFeed,
  writeFeed,
  backfill,
  writeBacklog,
  readItems,
} from './lib/approval-waiting-feed.mjs';

function tmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-test-'));
  return dir;
}

function readFeedFile(dir) {
  try {
    return fs.readFileSync(path.join(dir, 'latest-approval-waiting.md'), 'utf8');
  } catch { return null; }
}

function readBacklogFile(dir) {
  try {
    return fs.readFileSync(path.join(dir, 'latest-approval-waiting-backlog.md'), 'utf8');
  } catch { return null; }
}

// ============================================================
// test 1: 実事例 fixture — open 1件
// ============================================================
test('実事例 fixture（real-final-1210-gre.txt）→ open 1件、id=AW-014-…、orderId 抽出、title/content 確認', () => {
  const fixture = fs.readFileSync(
    path.join(process.cwd(), 'tools', 'fixtures', 'approval-waiting', 'real-final-1210-gre.txt'),
    'utf8'
  );
  const ctx = {
    cwd: 'C:\\Users\\USER\\gb-orders',
    sessionId: '81465971-8e86-4aa9-b79b-b56b66894944',
    hostname: '014DELL',
    firstHumanText: 'Read C:\\Users\\USER\\gb-orders\\20261210-2045-014-gre.md and carry it out',
  };
  const item = extractApprovalItem(fixture, ctx);
  assert(item !== null, 'should extract an item');
  assert(item.id.startsWith('AW-014-'), `id should start with AW-014-: ${item.id}`);
  assert.equal(item.orderId, '20261210-2045-014-gre');
  assert(item.title.includes('グリーンエナジー'), `title should include グリーンエナジー: ${item.title}`);
  assert(item.fullText.includes('スマートエネルギーWEEK'), 'fullText should include スマートエネルギーWEEK');
  assert(item.fullText.includes('7) 映像・グラフィックの使用範囲'), 'fullText should include the 7th item');
  assert(item.nextKim.includes('上の確認メールを読み'), 'nextKim should include the kim action');
  assert.equal(item.key, 'order:20261210-2045-014-gre');
  assert.equal(item.pc, '014');
  assert.equal(item.sessionId, '81465971-8e86-4aa9-b79b-b56b66894944');
});

// ============================================================
// test 2: 同一 session の Stop を2回 → 1件のまま、firstSeenAt 保持
// ============================================================
test('同一 session の Stop を2回 → 1件のまま、firstSeenAt 保持', () => {
  const dir = tmpDir();
  try {
    const input1 = {
      session_id: 'session-test2',
      cwd: path.join(dir, 'order-20261210-0001-014-test'),
      last_assistant_message: '次に kim がすること: 確認して返事（1回）',
      transcript_path: '',
    };
    const r1 = recordFromStop(input1, { home: dir, gbReportsDir: dir, now: 1000000, hostname: '014DELL',
      readText() { return { text: '' }; },
      readFirstHuman() { return { text: '' }; },
    });
    assert(r1, 'first record should return an item');
    const firstSeen = r1.firstSeenAt;
    assert(firstSeen, 'firstSeenAt should be set');

    const items1 = readItems(dir);
    assert.equal(Object.keys(items1).length, 1, 'should have 1 item after first');

    const input2 = {
      session_id: 'session-test2',
      cwd: path.join(dir, 'order-20261210-0001-014-test'),
      last_assistant_message: '次に kim がすること: 確認して返事（2回目）',
      transcript_path: '',
    };
    const r2 = recordFromStop(input2, { home: dir, gbReportsDir: dir, now: 2000000, hostname: '014DELL',
      readText() { return { text: '' }; },
      readFirstHuman() { return { text: '' }; },
    });
    const items2 = readItems(dir);
    assert.equal(Object.keys(items2).length, 1, 'should still have 1 item');
    assert.equal(items2[Object.keys(items2)[0]].firstSeenAt, firstSeen, 'firstSeenAt should be preserved');
    assert.equal(items2[Object.keys(items2)[0]].nextKim, '確認して返事（2回目）', 'nextKim should be updated');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================
// test 3: 同じ key で nextKim「なし」の Stop → cleared
// ============================================================
test('同じ key で nextKim「なし」の Stop → cleared、フィードから消える', () => {
  const dir = tmpDir();
  try {
    const inputOpen = {
      session_id: 'session-test3',
      cwd: path.join(dir, 'order-20261210-0002-014-test'),
      last_assistant_message: '次に kim がすること: 確認して返事（1回）',
      transcript_path: '',
    };
    recordFromStop(inputOpen, { home: dir, gbReportsDir: dir, now: 1000000, hostname: '014DELL',
      readText() { return { text: '' }; },
      readFirstHuman() { return { text: '' }; },
    });
    const itemsBefore = readItems(dir);
    assert.equal(Object.values(itemsBefore).filter(i => i.status === 'open').length, 1, 'should have 1 open');

    const inputCleared = {
      session_id: 'session-test3',
      cwd: path.join(dir, 'order-20261210-0002-014-test'),
      last_assistant_message: '次に kim がすること: なし',
      transcript_path: '',
    };
    recordFromStop(inputCleared, { home: dir, gbReportsDir: dir, now: 2000000, hostname: '014DELL',
      readText() { return { text: '' }; },
      readFirstHuman() { return { text: '' }; },
    });
    const itemsAfter = readItems(dir);
    const openItems = Object.values(itemsAfter).filter(i => i.status === 'open');
    assert.equal(openItems.length, 0, 'should have 0 open items');
    const clearedItems = Object.values(itemsAfter).filter(i => i.status === 'cleared');
    assert.equal(clearedItems.length, 1, 'should have 1 cleared item');
    assert(clearedItems[0].clearedAt, 'clearedAt should be set');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================
// test 4: 「この後の自動進行」無しでも「次に kim がすること」があれば拾う
// ============================================================
test('この後の自動進行が無くても「次に kim がすること」があれば拾う', () => {
  const ctx = {
    cwd: '',
    sessionId: 'session-test4',
    hostname: 'testpc',
    firstHumanText: '',
  };
  // Only has "次に kim がすること", no "この後の自動進行"
  const text = '作業完了しました。\n次に kim がすること: 添付のPDFを確認して承認する（1回）\n';
  const item = extractApprovalItem(text, ctx);
  assert(item !== null, 'should extract item even without この後の自動進行');
  assert(item.nextKim.includes('添付のPDFを確認'), `should extract the kim action: ${item.nextKim}`);
});

// ============================================================
// test 5: resolve は by 必須、resolve 後フィードから消える
// ============================================================
test('resolve は by 必須で空なら throw、resolve 後フィードから消える', () => {
  const dir = tmpDir();
  try {
    const input = {
      session_id: 'session-test5',
      cwd: path.join(dir, 'order-20261210-0003-014-test'),
      last_assistant_message: '次に kim がすること: 確認して返事（1回）',
      transcript_path: '',
    };
    const item = recordFromStop(input, { home: dir, gbReportsDir: dir, now: 1000000, hostname: 'testpc',
      readText() { return { text: '' }; },
      readFirstHuman() { return { text: '' }; },
    });
    assert(item, 'should record item');
    const id = item.id;

    // Resolve with empty by should throw
    assert.throws(() => resolve(id, '', { home: dir }), /by は必須/);
    assert.throws(() => resolve(id, '  ', { home: dir }), /by は必須/);

    // Resolve with valid by
    resolve(id, '金さんが「送ってよい」とLINEで回答（2026-12-11 10:00）', { home: dir, gbReportsDir: dir, now: 2000000 });

    const items = readItems(dir);
    const resolvedItems = Object.values(items).filter(i => i.status === 'resolved');
    assert.equal(resolvedItems.length, 1, 'should have 1 resolved item');
    assert(resolvedItems[0].resolvedBy.includes('送ってよい'), 'resolvedBy should contain the reason');

    // Feed should not include resolved items (only open)
    const feed = renderFeed(items, { pc: 'test', now: 2000000, originFilter: 'hook' });
    assert(!feed.includes(id), 'feed should not include resolved item ID');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================
// test 6: gb-reports 無ければ書かない。内容不変なら書き直さない。
// ============================================================
test('gb-reports ディレクトリ無ければ書かない、内容不変なら書き直さない', () => {
  const dir = tmpDir();
  try {
    const gbDir = path.join(dir, 'gb-reports');
    // Don't create gbDir → writeFeed should silently skip
    const items = {};
    writeFeed({ home: dir, gbReportsDir: gbDir });
    assert(!fs.existsSync(gbDir), 'gb-reports should not have been created');

    // Now create gbDir
    fs.mkdirSync(gbDir, { recursive: true });
    // Record something first
    const input = {
      session_id: 'session-test6a',
      cwd: path.join(dir, 'order-20261210-0004-014-test'),
      last_assistant_message: '次に kim がすること: 確認（1回）',
      transcript_path: '',
    };
    recordFromStop(input, { home: dir, gbReportsDir: gbDir, now: 1000000, hostname: 'testpc',
      readText() { return { text: '' }; },
      readFirstHuman() { return { text: '' }; },
    });
    const feedFile = path.join(gbDir, 'latest-approval-waiting.md');
    assert(fs.existsSync(feedFile), 'feed should be written when gbDir exists');
    fs.utimesSync(feedFile, 100, 100);
    assert.equal(writeFeed({ home: dir, gbReportsDir: gbDir, pc: 'testpc', now: 2000000 }), false);
    assert.equal(fs.statSync(feedFile).mtimeMs, 100000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================
// test 7: hook モードは壊れた JSON・空入力で exit 0・stdout 空
// ============================================================
test('hook モードは壊れた JSON・空入力で fail-open', () => {
  // recordFromStop should not throw on bad input
  const dir = tmpDir();
  try {
    for (const args of [[], ['--hook']]) {
      for (const input of ['not json', '']) {
        const child = spawnSync(process.execPath, ['tools/approval-waiting-feed.mjs', ...args], {
          input, encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: dir, APPROVAL_FEED_DIR: dir },
        });
        assert.equal(child.status, 0, child.stderr);
        assert.equal(child.stdout, '');
        assert.equal(child.stderr, '');
      }
    }
    // Broken JSON → no crash
    const r1 = recordFromStop('not json', { home: dir, gbReportsDir: dir, hostname: 'testpc',
      readText() { return { text: '' }; },
      readFirstHuman() { return { text: '' }; },
    });
    assert.equal(r1, null, 'broken JSON should return null');

    // Empty input → no crash
    const r2 = recordFromStop({}, { home: dir, gbReportsDir: dir, hostname: 'testpc',
      readText() { return { text: '' }; },
      readFirstHuman() { return { text: '' }; },
    });
    assert.equal(r2, null, 'empty input should return null');

    // No items written
    const items = readItems(dir);
    assert.equal(Object.keys(items).length, 0, 'no items should be written');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================
// test 8: fullText に ``` と ~~~~ が含まれてもフェンスが壊れない
// ============================================================
test('fullText に ``` と ~~~~ が含まれてもフェンスが壊れない', () => {
  const text = '次に kim がすること: 確認（1回）\n```\ncode block\n```\n~~~~\nanother fence\n~~~~\n';
  const ctx = {
    cwd: '',
    sessionId: 'session-test8',
    hostname: 'testpc',
    firstHumanText: '',
  };
  const item = extractApprovalItem(text, ctx);
  assert(item, 'should extract item');

  const items = { [item.key]: { ...item, status: 'open', firstSeenAt: '2026-12-10T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z', origin: 'hook' } };
  const feed = renderFeed(items, { pc: 'test', now: 1000000 });
  const fenceLines = feed.split('\n').filter(l => l.startsWith('~~~~'));
  assert(fenceLines.length >= 2, 'should have at least 2 fence lines');
  // The text should be enclosed in fences
  assert(feed.includes('~~~~~text\n'), 'should have opening fence');
  assert(feed.includes('\n~~~~'), 'should have closing fence');
  // Code blocks inside should not break
  assert(feed.includes('```'), 'code block markers should be preserved');
});

// ============================================================
// test 9: backfill — ledger fixture → backlog 2件、本フィード0件
// ============================================================
test('backfill：ledger fixture（stalled 2件・done 1件・nextKim なし 1件）→ backlog に2件、本フィードは0件', () => {
  const dir = tmpDir();
  try {
    // Create ledger file
    const claudeDir = path.join(dir, '.claude');
    fs.mkdirSync(claudeDir, { recursive: true });

    // Stalled with nextKim → should appear in backlog
    const stalled1 = {
      sessionId: 'session-bf-1',
      status: 'stalled',
      ts: '2026-12-10T11:44:00.000Z',
      nextKim: '確認メールを読んで送ってよいと返す',
      cwd: path.join(dir, 'order-20261210-0100-014-test'),
      transcriptPath: '',
      pc: '014',
    };
    // Stalled with nextKim → should appear in backlog
    const stalled2 = {
      sessionId: 'session-bf-2',
      status: 'stalled',
      ts: '2026-12-11T08:30:00.000Z',
      nextKim: '添付の見積書を確認して承認する',
      cwd: path.join(dir, 'order-20261211-0200-014-other'),
      transcriptPath: '',
      pc: '014',
    };
    // Done → should be filtered out
    const doneRow = {
      sessionId: 'session-bf-3',
      status: 'done',
      ts: '2026-12-10T09:00:00.000Z',
      nextKim: '報告を確認',
      cwd: '',
      transcriptPath: '',
    };
    // nextKim なし → should be filtered out
    const noKim = {
      sessionId: 'session-bf-4',
      status: 'stalled',
      ts: '2026-12-10T10:00:00.000Z',
      promise: '作業完了。特にありません。',
      cwd: '',
      transcriptPath: '',
    };

    const ledgerLines = [stalled1, stalled2, doneRow, noKim]
      .map(r => JSON.stringify(r))
      .join('\n') + '\n';
    fs.writeFileSync(path.join(claudeDir, 'auto-progress-ledger.jsonl'), ledgerLines);

    const mockReadText = () => ({ text: '承認を依頼したメールの全文' });

    const result = backfill({
      home: dir,
      readText: mockReadText,
      now: Date.parse('2026-12-13T00:00:00.000Z'),
      hostname: '014DELL',
    });

    assert.equal(result.items.length, 2, `should have 2 backfilled items, got ${result.items.length}`);
    assert(result.items[0].id.startsWith('AW-014-'), `id should start with AW-014-: ${result.items[0].id}`);
    assert(result.items[1].id.startsWith('AW-014-'), `id should start with AW-014-: ${result.items[1].id}`);
    assert.equal(result.items[0].origin, 'backfill', 'origin should be backfill');

    // Backlog MD should contain these items
    const backlog = result.backlogMd;
    assert(backlog.includes('承認待ちバックログ'), 'should have backlog header');
    assert.equal(backlog.match(/^## AW-014-/gm)?.length, 2, 'backlog should have 2 items with AW-014- IDs');
    assert(backlog.includes('確認メールを読んで'), 'should contain first item nextKim');
    assert(backlog.includes('添付の見積書を確認'), 'should contain second item nextKim');

    // Write backlog to file and verify
    writeBacklog(result.backlogMd, { home: dir, gbReportsDir: dir });
    const backlogFile = readBacklogFile(dir);
    assert(backlogFile, 'backlog file should exist');
    assert(backlogFile.includes('移行分'), 'should have migration header');

    // Main feed should have 0 backfill origin items (if using originFilter)
    const items = readItems(dir);
    const openItems = Object.values(items).filter(i => i.status === 'open');
    assert.equal(openItems.length, 2, 'items.json should have 2 open items (from backfill)');
    // renderFeed with originFilter='hook' should show none
    const feed = renderFeed(items, { originFilter: 'hook' });
    assert(!feed.includes('AW-014-'), 'feed with originFilter=hook should not include backfill items');

    const promoted = recordFromStop({
      cwd: stalled1.cwd, session_id: 'new-session',
      last_assistant_message: '次に kim がすること: 新しい確認メールを承認する',
    }, { home: dir, gbReportsDir: dir, hostname: '014DELL' });
    assert.equal(promoted.origin, 'hook');
    assert.equal(promoted.firstSeenAt, stalled1.ts);
    assert.match(readFeedFile(dir), /未決 1件/);
    assert.match(readFeedFile(dir), /新しい確認メールを承認する/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('gate-hook-runner から引数なしで実行し、最初の人間発話と最後の応答を読む', t => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const transcript = path.join(dir, 'transcript.jsonl');
  const fixture = fs.readFileSync('tools/fixtures/approval-waiting/real-final-1210-gre.txt', 'utf8')
    .replace('kim@orgiast.jp で開いてください', 'kim@orgiast.jp の閲覧権限を確認済み');
  fs.writeFileSync(transcript, [
    { type: 'user', message: { content: '<system-reminder>20261210-2000-014-system' } },
    { type: 'user', message: { content: [{ type: 'text', text: 'Read 20261210-2045-014-gre.md' }] } },
    { type: 'user', message: { content: 'Read 20261210-2050-014-later.md' } },
    { type: 'assistant', message: { content: fixture } },
  ].map(entry => JSON.stringify(entry)).join('\n'));
  const child = spawnSync(process.execPath, ['tools/gate-hook-runner.mjs', 'tools/approval-waiting-feed.mjs'], {
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'runner', cwd: 'C:\\Users\\USER\\gb-orders', transcript_path: transcript }),
    encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: dir, APPROVAL_FEED_DIR: dir },
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout, '');
  assert.equal(child.stderr, '');
  const [item] = Object.values(readItems(dir));
  assert.equal(item.orderId, '20261210-2045-014-gre');
  const feed = readFeedFile(dir);
  assert.match(feed, /未決 1件/);
  assert.match(feed, /グリーンエナジー/);
  assert.match(feed, /スマートエネルギーWEEK/);
  assert.match(feed, /7\) 映像・グラフィックの使用範囲/);
});

// ============================================================
// test 10: 60件超の打ち切り表示
// ============================================================
test('60件超の打ち切り表示', () => {
  const items = {};
  for (let i = 0; i < 65; i++) {
    const key = `session:test-overflow-${i}`;
    items[key] = {
      id: `AW-test-${String(i).padStart(8, '0')}`,
      key,
      pc: 'test',
      sessionId: `session-overflow-${i}`,
      status: 'open',
      firstSeenAt: `2026-12-${String(10 + (i % 20)).padStart(2, '0')}T00:00:00.${String(i).padStart(3, '0')}Z`,
      updatedAt: `2026-12-13T00:00:00.000Z`,
      nextKim: `作業 ${i}`,
      title: `テスト案件 ${i}`,
      fullText: `全文 ${i}`,
      origin: 'hook',
    };
  }
  const feed = renderFeed(items, { pc: 'test', now: Date.parse('2026-12-13T00:00:00.000Z') });
  const sections = feed.split('\n## ').length - 1; // count ## headers
  assert.equal(sections, 60, 'should display exactly 60 items');
  assert(feed.includes('未決 65件中、表示は60件まで'), 'should show truncation message');
  assert(feed.includes('残り 5件'), 'should show remaining count');
});

// ============================================================
// Edge: key が空の場合は null を返す
// ============================================================
test('orderId も sessionId も無ければ extractApprovalItem は null を返す', () => {
  const text = '次に kim がすること: 確認（1回）';
  const item = extractApprovalItem(text, { cwd: '', sessionId: '', firstHumanText: '' });
  assert.equal(item, null, 'should return null when no key can be formed');
});

test('番号違反はフィードに載せたまま様式差し戻しを表示する', () => {
  const item = extractApprovalItem('次に kim がすること: 2-1 送ってよいか\n3-1 日程を決める', { sessionId: 'format-feed', hostname: '014' });
  const open = { ...item, status: 'open', origin: 'hook', firstSeenAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z' };
  const feed = renderFeed({ [item.key]: open });
  assert.match(feed, /様式差し戻し: NUM_SINGLE_BRANCH/);
  assert.match(feed, /2-1 送ってよいか/);
});

test('購入比較違反はフィードに載せたまま様式差し戻しを表示する', () => {
  const item = extractApprovalItem('次に kim がすること: 印刷を60,676円で注文する承認をお願いします。', { sessionId: 'purchase-feed', hostname: '014' });
  const open = { ...item, status: 'open', origin: 'hook', firstSeenAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z' };
  assert.match(renderFeed({ [item.key]: open }), /様式差し戻し: PC_NO_TABLE/);
});

test('金さんの操作依頼はフィードに表示しhookで止める', t => {
  const dir = tmpDir(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const text = '次に kim がすること: 金さんが別セッションを開いて返す。';
  const item = extractApprovalItem(text, { sessionId: 'operation-feed', hostname: '014' });
  const open = { ...item, status: 'open', origin: 'hook', firstSeenAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z' };
  assert.match(renderFeed({ [item.key]: open }), /様式差し戻し・金さんの操作: KIM_OP_OPTION/);
  const result = spawnSync(process.execPath, ['tools/approval-waiting-feed.mjs', '--hook'], {
    input: JSON.stringify({ session_id: 'op-cli', last_assistant_message: text }), encoding: 'utf8',
    env: { ...process.env, ORGIAST_HOME: dir, APPROVAL_FEED_DIR: dir } });
  assert.equal(result.status, 2); assert.match(result.stderr, /KIM_OP_OPTION/);
});

test('登録時の番号違反は exit 2、allow-format なら登録できる', () => {
  const dir = tmpDir();
  try {
    const input = JSON.stringify({ session_id: 'format-cli', cwd: '', last_assistant_message: '次に kim がすること: 2-1 送ってよいか\n3-1 日程を決める' });
    const env = { ...process.env, ORGIAST_HOME: dir, APPROVAL_FEED_DIR: dir };
    const rejected = spawnSync(process.execPath, ['tools/approval-waiting-feed.mjs', '--hook'], { input, encoding: 'utf8', env });
    assert.equal(rejected.status, 2); assert.match(rejected.stderr, /番号チェック: 差し戻し/);
    const allowed = spawnSync(process.execPath, ['tools/approval-waiting-feed.mjs', '--hook', '--allow-format'], { input, encoding: 'utf8', env });
    assert.equal(allowed.status, 0, allowed.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('登録時の行内括弧番号は exit 2 で差し戻す', () => {
  const dir = tmpDir();
  try {
    const message = '次に kim がすること: 1 前件\n2 親：(1) A (2) B\n3 後件';
    const input = JSON.stringify({ session_id: 'paren-format-cli', cwd: '', last_assistant_message: message });
    const env = { ...process.env, ORGIAST_HOME: dir, APPROVAL_FEED_DIR: dir };
    const rejected = spawnSync(process.execPath, ['tools/approval-waiting-feed.mjs', '--hook'], { input, encoding: 'utf8', env });
    assert.equal(rejected.status, 2); assert.match(rejected.stderr, /NUM_PAREN/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
