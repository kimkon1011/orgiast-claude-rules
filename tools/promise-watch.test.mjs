import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { afterEach } from 'node:test';

// runCli は失敗時に process.exitCode=1 を立てる（CLI の終了コード）。各試験で必要なものは明示の主張で確かめ、試験の後は戻す
afterEach(() => { process.exitCode = 0; });
import { fileURLToPath } from 'node:url';
import { parseOrderEntries } from './order-pickup-watch.mjs';
import { parseOrders, normalizeToStandardBlocks } from './order-poll-standard.mjs';
import { extractIds } from './order-append.mjs';
import { completionOf, parseLedger, decide, runCli, deadlineOfEntry, inboxArgs, defaultInbox } from './promise-watch.mjs';
import { memoryScenario, at, orderId, partialSummary } from './fixtures/kaizen-100.mjs';

const tenColumnRow = (chat = 'fixture-chat', target = orderId) => `| P-20261218-1137-01 | 2026-12-18 11:37 | 見張り | ${target} | 2026-12-18 13:00 | ふわ | 振込の準備 | 振込実行 | 2026-12-18 12:30 | ${chat} |`;

test('10列と7列を同時に読み、完了条件・期限前確認・元チャットを保持する', () => {
  const [modern, old] = parseLedger(`${tenColumnRow()}\n| P-20261218-1138-01 | 2026-12-18 11:38 | ふわ | legacy | 2026-12-18 13:00 | ふわ | 旧行 |`);
  assert.equal(modern.doneWhen, '振込実行');
  assert.equal(modern.prePush, at('12:30'));
  assert.equal(modern.chat, 'fixture-chat');
  assert.equal(old.prePush, null);
  assert.equal(old.doneWhen, '');
  assert.equal(old.chat, '');
});

test('追加の止まり語は節の6行目以降もpartial、旧停止語はstopped', () => {
  for (const word of ['未実行', '未確認', '判断待ち', '未送信', '未登録', '未着手', '保留', '残高未確認']) {
    assert.equal(completionOf(orderId, `## ${orderId} 完了\n${'説明\n'.repeat(6)}${word}`).state, 'partial', word);
  }
  assert.equal(completionOf(orderId, `## ${orderId} 停止・未実行`).state, 'stopped');
});

test('完了条件の語が当該節に無ければpartial、別の節の語では完了しない', () => {
  assert.equal(completionOf(orderId, `## ${orderId} 完了\n準備のみ\n## 別件\n振込実行`, '振込実行').state, 'partial');
  assert.equal(completionOf(orderId, `## ${orderId} 完了\n振込実行`, '振込実行').state, 'done');
});

test('pre-pushは12:30以降1回だけ、期限到来は別に元チャットとinboxへ出る', async () => {
  const s = memoryScenario({ ledger: tenColumnRow() });
  s.files.set('summary-015.md', partialSummary);
  s.setTime('12:29'); await s.watch(); assert.equal(s.sends.length, 0);
  s.setTime('12:30'); await s.watch();
  s.setTime('12:35'); await s.watch();
  assert.equal(s.sends.length, 1);
  assert.match(s.sends[0].text, /【期限前・未完】/);
  assert.equal(s.sends[0].chatID, 'fixture-chat');
  assert.equal(s.inbox.length, 0);
  s.setTime('13:00'); await s.watch();
  s.setTime('13:15'); await s.watch();
  assert.equal(s.sends.length, 2);
  assert.match(s.sends[1].text, /【期限到来・未完】/);
  assert.equal(s.inbox.length, 1);
  assert.equal(s.pushes.length, 0);
});

test('元チャット無しの期限前確認はpush-outboxに1回だけ出る', async () => {
  const s = memoryScenario({ ledger: tenColumnRow('') });
  s.setTime('12:30'); await s.watch(); await s.watch();
  assert.equal(s.pushes.length, 1);
  assert.match(s.pushes[0].text, /【期限前・未完】/);
  assert.equal(s.sends.length, 0);
});

test('Beeperが失敗しても期限前・期限到来ともinboxだけで継続する', async () => {
  const s = memoryScenario({ ledger: tenColumnRow() });
  const beeperSend = async () => { throw new Error('offline'); };
  s.setTime('12:30'); assert.equal((await s.watch({ beeperSend })).ok, true);
  s.setTime('12:35'); await s.watch({ beeperSend });
  s.setTime('13:00'); assert.equal((await s.watch({ beeperSend })).ok, true);
  s.setTime('13:05'); await s.watch({ beeperSend });
  assert.equal(s.inbox.length, 2);
  assert.ok(s.inbox.every(row => /元チャットへ送信でき/.test(row.text)));
  assert.equal(s.pushes.length, 0);
  assert.equal(JSON.parse(s.files.get('promise-watch-state.json')).items['P-20261218-1137-01'].stage, 1);
});

test('async inbox失敗後はstageを進めず、再試行でBeeperを二重送信しない', async () => {
  const s = memoryScenario({ ledger: tenColumnRow() });
  s.setTime('13:00');
  const failed = await s.watch({ inbox: async () => { throw new Error('inbox offline'); } });
  assert.equal(failed.ok, false);
  assert.equal(s.sends.length, 1);
  assert.equal((await s.watch()).ok, true);
  assert.equal(s.sends.length, 1);
  assert.equal(s.inbox.length, 1);
});

test('暗黙のpartialは期限到来でfallbackへ進む', () => {
  const decision = decide({ kind: 'implicit', deadline: at('13:00') }, {
    now: at('13:00'), state: {}, completion: completionOf(orderId, partialSummary), config: {},
  });
  assert.equal(decision.plan, 'fallback');
});

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NOW_STR = '2026-12-16T22:05:00+09:00';
const NOW = Date.parse(NOW_STR);

// --- Helper to create a fixture directory ---

function makeFixtureDir(t, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-watch-test-'));
  if (typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }

  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');

  // order-011.md with the accident scenario
  write('order-011.md', `## 指示 20261216-1501-011-sales-hiring-posting-execution（求人掲載）
- 求人掲載作業。期限: 2026-12-16 19:00

---
## 指示 20261216-1716-011-sample-done-item（サンプル作業）
- サンプル作業。期限: 2026-12-16 19:00

`);
  // summary-011.md: stopped for 1501, done for 1716
  write('summary-011.md', `# summary-011

## 指示 20261216-1501-011-sales-hiring-posting-execution（2026-12-16 15時台 JST・011）
- 状態: **停止（ふわへ返す）**

## 指示ID 20261216-1716-011-sample-done-item サンプル作業（2026-12-17 03:38 JST・011）
- 状態: **完了（011 が実施済み。summary確認済み）**
`);

  // promise-ledger.md
  write('promise-ledger.md', `| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |
|---|---|---|---|---|---|---|---|
| P-20261216-2008-01 | 2026-12-16 20:08 | ふわ | 20261216-1501-011-sales-hiring-posting-execution | 2026-12-16 22:00 | ふわ | 掲載作業はふわが直接実行 |
`);

  // Apply extra content
  for (const [k, v] of Object.entries(extra)) {
    if (k === 'order-011.md' || k === 'summary-011.md' || k === 'promise-ledger.md') {
      write(k, v);
    }
  }

  return dir;
}

// ========== deadlineOfEntry の単体テスト ==========

test('deadlineOfEntry: 1. 1501 の行「期限: M1は2026-12-16 19:00、M2〜M5とS4は2026-12-16 23:59」→ 2026-12-16 19:00 JST（最も早い日付）', () => {
  const entry = {
    id: '20261216-1501-011-sales-hiring-posting-execution',
    body: '求人掲載作業。期限: M1は2026-12-16 19:00、M2〜M5とS4は2026-12-16 23:59、M7は2026-12-17 18:00',
    placedAt: Date.parse('2026-12-16T06:01:00+09:00'),
    deadline: null, // Simulate: deadlineFromText couldn't read this
    kind: 'task',
  };
  const ms = deadlineOfEntry(entry);
  assert.notEqual(ms, null, 'should find a deadline');
  assert.equal(ms, Date.parse('2026-12-16T19:00:00+09:00'), 'should be 2026-12-16 19:00 JST');
});

test('deadlineOfEntry: 2. 「### 期限」見出し + 次の行「- 2026-12-16 19:00」→ 2026-12-16 19:00 JST', () => {
  const entry = {
    id: '20261216-1716-011-sample',
    body: '### 期限\n- 2026-12-16 19:00\n\nサンプル作業。',
    placedAt: Date.parse('2026-12-16T17:16:00+09:00'),
    deadline: null,
    kind: 'task',
  };
  const ms = deadlineOfEntry(entry);
  assert.notEqual(ms, null);
  assert.equal(ms, Date.parse('2026-12-16T19:00:00+09:00'));
});

test('deadlineOfEntry: 3. 「期限: 2026-12-17 12:00（日本時間）」→ 2026-12-17 12:00 JST', () => {
  const entry = {
    id: 'test-3',
    body: '期限: 2026-12-17 12:00（日本時間）',
    placedAt: null,
    deadline: null,
    kind: 'task',
  };
  const ms = deadlineOfEntry(entry);
  assert.notEqual(ms, null);
  assert.equal(ms, Date.parse('2026-12-17T12:00:00+09:00'));
});

test('deadlineOfEntry: 4. 「これは依頼です。…期限は2026-12-17 12:00です。」→ 2026-12-17 12:00 JST', () => {
  const entry = {
    id: 'test-4',
    body: 'これは依頼です。作業内容は以下です。期限は2026-12-17 12:00です。よろしく。',
    placedAt: null,
    deadline: null,
    kind: 'task',
  };
  const ms = deadlineOfEntry(entry);
  assert.notEqual(ms, null);
  assert.equal(ms, Date.parse('2026-12-17T12:00:00+09:00'));
});

test('deadlineOfEntry: 5. 「期限」の語が無い → null', () => {
  const entry = {
    id: 'test-5',
    body: 'これは依頼です。特に期限は書いていません。',
    placedAt: null,
    deadline: null,
    kind: 'task',
  };
  assert.equal(deadlineOfEntry(entry), null);
});

test('deadlineOfEntry: entry.deadline があれば優先', () => {
  const entry = {
    id: 'test-priority',
    body: '期限: 2026-12-20 12:00',
    placedAt: null,
    deadline: Date.parse('2026-12-18T10:00:00+09:00'), // 既存 deadlineFromText が読んだ値
    kind: 'task',
  };
  const ms = deadlineOfEntry(entry);
  assert.equal(ms, Date.parse('2026-12-18T10:00:00+09:00'), 'entry.deadline を優先');
});

test('deadlineOfEntry: 「本日中」は配置日の 23:59 JST', () => {
  const entry = {
    id: 'test-today',
    body: '本日中に対応してください。期限: 本日中',
    placedAt: Date.parse('2026-12-16T08:00:00+09:00'),
    deadline: null,
    kind: 'task',
  };
  const ms = deadlineOfEntry(entry);
  assert.notEqual(ms, null);
  assert.equal(ms, Date.parse('2026-12-16T23:59:00+09:00'));
});

// ========== completionOf の単体テスト ==========

test('completionOf: done を検出', () => {
  const summary = `## 指示ID 20261216-1716-011-sample-done-item サンプル作業（2026-12-17 03:38 JST・011）
- 状態: **完了（011 が実施済み。summary確認済み）**`;
  const result = completionOf('20261216-1716-011-sample-done-item', summary);
  assert.equal(result.state, 'done');
  assert.ok(result.heading.includes('sample-done-item'));
});

test('completionOf: stopped を検出（停止）', () => {
  const summary = `## 指示 20261216-1501-011-sales-hiring-posting-execution（2026-12-16 15時台 JST・011）
- 状態: **停止（ふわへ返す）**`;
  const result = completionOf('20261216-1501-011-sales-hiring-posting-execution', summary);
  assert.equal(result.state, 'stopped');
});

test('completionOf: 見出しに「完了」と「未完」が両方ある場合は stopped', () => {
  const summary = `## 指示 20261216-1501-011-test-item（テスト）
- 状態: **完了…いや未完のまま**`;
  const result = completionOf('20261216-1501-011-test-item', summary);
  assert.equal(result.state, 'stopped');
});

test('completionOf: -r1 再発行の節も拾う', () => {
  const summary = `## 再発行指示 20261216-1501-011-test-item-r1（再発行・元ID 20261216-1501-011-test-item）
- 状態: **完了（再発行版実施済み）**`;
  // Should match the base id
  const result = completionOf('20261216-1501-011-test-item', summary);
  assert.equal(result.state, 'done');
});

test('completionOf: -to011-r1 再発行の節も拾う', () => {
  const summary = `## 再発行指示 20261216-1501-011-test-item-to014-r1（振替・元ID 20261216-1501-011-test-item）
- 状態: **完了（代行実施済み）**`;
  const result = completionOf('20261216-1501-011-test-item', summary);
  assert.equal(result.state, 'done');
});

test('completionOf: 節なしは none', () => {
  assert.deepEqual(completionOf('20261216-9999-011-nonexistent', '# summary-011\n何もなし'), { state: 'none', heading: null, line: null });
});

test('completionOf: 節はあるがどちらでもない場合は recorded', () => {
  const summary = `## 指示ID 20261216-1716-011-unknown 何か（日時・011）
- メモだけ`;
  const result = completionOf('20261216-1716-011-unknown', summary);
  assert.equal(result.state, 'recorded');
});

test('completionOf: 完了が先頭5行にあり停止語が7行目にある場合は done（停止語は先頭5行まで）', () => {
  const summary = `## 指示ID 20261216-1716-011-done-with-reason 作業（日時・011）
- 状態: **完了**
- 詳細: 正常に完了
- 確認者: 011
- メモ: 特に問題なし
- 補足: なし
- 止めた理由の説明: これは完了後の理由であり停止ではない`;
  const result = completionOf('20261216-1716-011-done-with-reason', summary);
  assert.equal(result.state, 'done', '停止語が先頭5行より後ろにあるので done になる');
});

test('completionOf: 「元指示 <id>」の見出しも拾う', () => {
  const summary = `## 指示ID 20261216-1501-011-sales-hiring-posting-execution-to014-r1 代行（元指示 20261216-1501-011-sales-hiring-posting-execution）
- 状態: **完了（014が実施）**`;
  const result = completionOf('20261216-1501-011-sales-hiring-posting-execution', summary);
  assert.equal(result.state, 'done');
});

test('completionOf: 各キーワードの判定', () => {
  const keywords = {
    '完了済み': 'done',
    '完了（完了した）': 'done',
    '停止': 'stopped',
    '止め（打ち切り）': 'stopped',
    'ふわへ返す': 'stopped',
    '未実施': 'stopped',
    '未完': 'stopped',
    '未掲載': 'stopped',
    '金さん待ち': 'stopped',
  };
  for (const [word, expected] of Object.entries(keywords)) {
    const summary = `## 指示ID 20261216-0101-011-keyword-${Math.random().toString(36).slice(2)}（日時・011）
- 状態: **${word}**`;
    const id = '20261216-0101-011-keyword-test';
    // Use the word as id suffix to avoid random in match
    const summary2 = `## 指示ID test-${word}（日時・011）
- 状態: **${word}**`;
    const result = completionOf(`test-${word}`, summary2);
    assert.equal(result.state, expected, `キーワード「${word}」の期待値 ${expected} だが ${result.state}`);
  }
});

// ========== parseLedger の単体テスト ==========

test('parseLedger: 基本的なパース', () => {
  const text = `| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |
|---|---|---|---|---|---|---|---|
| P-20261216-2008-01 | 2026-12-16 20:08 | ふわ | 20261216-1501-011-sales-hiring-posting-execution | 2026-12-16 22:00 | ふわ | 掲載作業はふわが直接実行 |`;
  const rows = parseLedger(text);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].promiseId, 'P-20261216-2008-01');
  assert.equal(rows[0].deadlineRaw, '2026-12-16 22:00');
  assert.equal(rows[0].executor, 'ふわ');
});

test('parseLedger: 空行は無視', () => {
  assert.deepEqual(parseLedger(''), []);
  assert.deepEqual(parseLedger('   \n'), []);
});

test('parseLedger: 区切り行・見出し行は無視', () => {
  const text = `| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |
|---|---|---|---|---|---|---|---|
| P-001 | 2026-12-16 20:00 | ふわ | target-id | 2026-12-16 22:00 | 011 | 代行 |`;
  const rows = parseLedger(text);
  assert.equal(rows.length, 1);
});

test('parseLedger: 複数行', () => {
  const text = `| P-001 | 2026-12-16 20:00 | ふわ | id1 | 2026-12-16 22:00 | 011 | 代行1 |
| P-002 | 2026-12-16 21:00 | 011 | id2 | 2026-12-17 10:00 | ふわ | 代行2 |`;
  const rows = parseLedger(text);
  assert.equal(rows.length, 2);
});

// ========== decide の単体テスト ==========

test('decide: done 検知で notify-done', () => {
  const result = decide({ id: 'test-1', deadline: NOW + 3600000 }, {
    now: NOW,
    state: { doneNotified: false },
    completion: { state: 'done', heading: '## test', line: 'done' },
    config: {},
  });
  assert.equal(result.plan, 'notify-done');
});

test('decide: done 通知済みなら wait', () => {
  const result = decide({ id: 'test-1', deadline: NOW + 3600000 }, {
    now: NOW,
    state: { doneNotified: true },
    completion: { state: 'done', heading: '## test', line: 'done' },
    config: {},
  });
  assert.equal(result.plan, 'wait');
});

test('decide: 期限前なら wait', () => {
  const result = decide({ id: 'test-1', deadline: NOW + 3600000 }, {
    now: NOW,
    state: {},
    completion: { state: 'none', heading: null, line: null },
    config: {},
  });
  assert.equal(result.plan, 'wait');
});

test('decide: 期限到来・stage 0 → fallback', () => {
  const result = decide({ id: 'test-1', deadline: NOW - 1 }, {
    now: NOW,
    state: {},
    completion: { state: 'none', heading: null, line: null },
    config: { recheckMinutes: 60 },
  });
  assert.equal(result.plan, 'fallback');
  assert.equal(result.nextStage, 1);
  assert.ok(result.firedAt);
  assert.ok(result.nextCheckAt);
});

test('decide: stage 1 で期限後も未完了 → escalate', () => {
  const firedAt = NOW - 61 * 60_000;
  const nextCheckAt = NOW - 1000; // past
  const result = decide({ id: 'test-1', deadline: NOW - 3600000 }, {
    now: NOW,
    state: { stage: 1, firedAt: new Date(firedAt).toISOString(), nextCheckAt: new Date(nextCheckAt).toISOString() },
    completion: { state: 'none', heading: null, line: null },
    config: { recheckMinutes: 60 },
  });
  assert.equal(result.plan, 'escalate');
  assert.equal(result.nextStage, 2);
});

test('decide: stage 1 で nextCheckAt がまだ先なら wait', () => {
  const result = decide({ id: 'test-1', deadline: NOW - 3600000 }, {
    now: NOW,
    state: { stage: 1, firedAt: new Date(NOW - 30 * 60_000).toISOString(), nextCheckAt: new Date(NOW + 30 * 60_000).toISOString() },
    completion: { state: 'none', heading: null, line: null },
    config: { recheckMinutes: 60 },
  });
  assert.equal(result.plan, 'wait');
});

test('decide: stage 2 で giveUpHours 超過 → give-up', () => {
  const result = decide({ id: 'test-1', deadline: NOW - 100 * 60 * 60_000 }, {
    now: NOW,
    state: { stage: 2, firedAt: new Date(NOW - 49 * 60 * 60_000).toISOString() },
    completion: { state: 'none', heading: null, line: null },
    config: { giveUpHours: 48, recheckMinutes: 60 },
  });
  assert.equal(result.plan, 'give-up');
  assert.equal(result.nextStage, 3);
});

test('decide: stage 2 で giveUpHours 未満なら wait', () => {
  const result = decide({ id: 'test-1', deadline: NOW - 3600000 }, {
    now: NOW,
    state: { stage: 2, firedAt: new Date(NOW - 10 * 60 * 60_000).toISOString() },
    completion: { state: 'none', heading: null, line: null },
    config: { giveUpHours: 48, recheckMinutes: 60 },
  });
  assert.equal(result.plan, 'wait');
});

test('decide: stage 3 は give-up 済みで wait', () => {
  const result = decide({ id: 'test-1', deadline: NOW - 3600000 }, {
    now: NOW,
    state: { stage: 3, firedAt: new Date(NOW - 100 * 60 * 60_000).toISOString() },
    completion: { state: 'none', heading: null, line: null },
    config: { giveUpHours: 48 },
  });
  assert.equal(result.plan, 'wait');
});

test('decide: 期限前に done 検知 → notify-done', () => {
  const result = decide({ id: 'test-1', deadline: NOW + 3600000 }, {
    now: NOW,
    state: { doneNotified: false },
    completion: { state: 'done', heading: '## done', line: '完了' },
    config: {},
  });
  assert.equal(result.plan, 'notify-done');
});

// ========== 統合テスト ==========

test('1. 事故の再現: 期限到来未完了 → overdue + inbox', async t => {
  const dir = makeFixtureDir(t);
  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-16T22:05:00+09:00', '--act',
  ], { inbox: inboxMock });

  assert.equal(result.ok, true, JSON.stringify(result.problems));
  // Should have at least one action (fallback for the overdue promise)
  const overdueActions = result.actions.filter(a => a.plan === 'fallback');
  assert.equal(overdueActions.length, 1, 'should have exactly 1 fallback action');
  assert.ok(overdueActions[0].artifact.includes('promise-overdue-'), 'artifact should be overdue outbox');

  // push-outbox file should exist
  const outboxFiles = fs.readdirSync(path.join(dir, 'push-outbox')).filter(f => f.startsWith('promise-overdue-'));
  assert.equal(outboxFiles.length, 1);

  // inbox should have 1 call (dedupe-key promise-watch:<id>:fallback)
  assert.equal(inboxCalls.length, 1);
  assert.ok(inboxCalls[0].key.endsWith(':fallback'));

  // state should have stage=1
  const stateText = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state = JSON.parse(stateText);
  const key = 'P-20261216-2008-01';
  assert.ok(state.items[key]);
  assert.equal(state.items[key].stage, 1);
  assert.ok(state.items[key].firedAt);
});

test('2. 冪等: 同じ条件で再実行 → 新しいpush・inbox・追記が0件', async t => {
  const dir = makeFixtureDir(t);
  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const args = ['--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-16T22:05:00+09:00', '--act'];

  await runCli(args, { inbox: inboxMock });
  const beforePushCount = inboxCalls.length;

  // Clear inboxCalls for second run
  inboxCalls.length = 0;
  const result = await runCli(args, { inbox: inboxMock });

  // No new actions (stage is 1, nextCheckAt is still in the future relative to same now)
  assert.equal(result.actions.filter(a => a.plan !== 'wait' && !a.plan.startsWith('wait')).length, 0,
    'should have no new actions on re-run with same now');

  // Check state is unchanged
  const stateText = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state = JSON.parse(stateText);
  const key = 'P-20261216-2008-01';
  assert.equal(state.items[key].stage, 1);
});

test('3. now=+61分で再実行（まだ停止のまま）→ escalate', async t => {
  const dir = makeFixtureDir(t);
  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const args1 = ['--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-16T22:05:00+09:00', '--act'];
  await runCli(args1, { inbox: inboxMock });
  const firstInboxCount = inboxCalls.length;
  inboxCalls.length = 0;

  // Now advance 61 minutes
  const args2 = ['--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-16T23:06:00+09:00', '--act'];
  const result = await runCli(args2, { inbox: inboxMock });

  const escalateActions = result.actions.filter(a => a.plan === 'escalate');
  assert.equal(escalateActions.length, 1, 'should have 1 escalate action');

  // inbox should have the escalate call
  assert.equal(inboxCalls.length, 1);
  assert.ok(inboxCalls[0].key.endsWith(':escalate'));

  const stateText = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state = JSON.parse(stateText);
  assert.equal(state.items['P-20261216-2008-01'].stage, 2);
});

test('4. 完了の拾い: done を検知して notify-done', async t => {
  const dir = makeFixtureDir(t);
  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  // 暗黙の完了検知は、一度「期限到来・未完了」を出した件だけ。先に期限直後（19:20）の回で未完了を出す
  // （19:20 の summary には 1716 の節がまだ無いので、03:38 の節を一時的に外して実行する）
  const summaryFile = path.join(dir, 'summary-011.md');
  const fullSummary = fs.readFileSync(summaryFile, 'utf8');
  fs.writeFileSync(summaryFile, fullSummary.split(/^## 指示ID 20261216-1716/m)[0], 'utf8');
  await runCli(['--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-16T19:20:00+09:00', '--act'], { inbox: inboxMock });
  fs.writeFileSync(summaryFile, fullSummary, 'utf8');

  // now = after 1716 completion time
  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-17T03:45:00+09:00', '--act',
  ], { inbox: inboxMock });

  // 1716 is done
  // 1501 is still stopped, so fallback for the explicit promise + implicit 1501
  // And notify-done for 1716 (implicit)
  const doneActions = result.actions.filter(a => a.plan === 'notify-done');
  assert.ok(doneActions.length >= 1, 'should have at least 1 notify-done action');

  // push-outbox/promise-done-...md files should exist
  const doneFiles = fs.readdirSync(path.join(dir, 'push-outbox')).filter(f => f.startsWith('promise-done-'));
  assert.ok(doneFiles.length >= 1);

  // Re-run: no new done actions
  inboxCalls.length = 0;
  const result2 = await runCli([
    '--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-17T04:00:00+09:00', '--act',
  ], { inbox: inboxMock });
  const doneActions2 = result2.actions.filter(a => a.plan === 'notify-done');
  assert.equal(doneActions2.length, 0, 're-run should not produce notify-done again');
});

test('5. 実行者がPC: ledger行の切替の実行者 011 → order-011.md に -pw1 追記', async t => {
  const dir = makeFixtureDir(t);
  // Override ledger: executor = 011
  fs.writeFileSync(path.join(dir, 'promise-ledger.md'), `| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |
|---|---|---|---|---|---|---|---|
| P-001 | 2026-12-16 20:00 | ふわ | 20261216-1501-011-sales-hiring-posting-execution | 2026-12-16 22:00 | 011 | 代行で掲載 |`, 'utf8');

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  // Read original order content before
  const beforeText = fs.readFileSync(path.join(dir, 'order-011.md'), 'utf8');

  await runCli([
    '--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-16T22:05:00+09:00', '--act',
  ], { inbox: inboxMock });

  // Check order-011.md was appended with -pw1
  const afterText = fs.readFileSync(path.join(dir, 'order-011.md'), 'utf8');
  assert.ok(afterText.includes('-pw1'), `order-011.md should contain -pw1 but got:\n${afterText}`);

  // Original text should be preserved
  assert.ok(afterText.startsWith(beforeText.trimStart()), 'original text should be preserved at beginning');

  // headingOrderId should find the new ID
  const parsed = parseOrderEntries(afterText);
  const pwEntry = parsed.find(e => e.id.endsWith('-pw1'));
  assert.ok(pwEntry, 'should find -pw1 entry via headingOrderId');
  assert.ok(pwEntry.heading.includes('-pw1'));

  // inbox should have 1 call
  assert.equal(inboxCalls.length, 1);
  assert.ok(inboxCalls[0].key.endsWith(':fallback'));
});

test('6. completionOf 判定表: done/stopped/recorded/none', () => {
  // done: contains "完了" in first 5 lines or heading, no stop words
  assert.equal(completionOf('test-1',
    '## test-1（日時）\n- 状態: **完了**').state, 'done');
  assert.equal(completionOf('test-1',
    '## 完了 test-1').state, 'done');

  // stopped: contains stop words
  assert.equal(completionOf('test-2',
    '## test-2\n停止').state, 'stopped');
  assert.equal(completionOf('test-3',
    '## test-3\nふわへ返す').state, 'stopped');

  // "完了" and "未完" → stopped (stop word wins)
  assert.equal(completionOf('test-4',
    '## test-4\n- 状態: **完了（未完のまま）**').state, 'stopped');

  // recorded: section exists but no done/stop
  assert.equal(completionOf('test-5',
    '## test-5\nメモだけ').state, 'recorded');

  // none: no section
  assert.equal(completionOf('test-6', '').state, 'none');
});

test('7. 期限の無い指示・-inbound-の指示・lookback外の指示は対象外', async t => {
  const dir = makeFixtureDir(t);

  // Add entries with no deadline, inbound, and old
  fs.appendFileSync(path.join(dir, 'order-011.md'), `
---
## 指示 20261216-1000-011-no-deadline
- 期限なしの作業

---
## 指示 20261216-1000-011-inbound-mail
- inbound 指示。期限: 2026-12-16 22:00

---
## 指示 20261210-1000-011-old-work
- 古い指示。期限: 2026-12-10 18:00
`, 'utf8');

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-16T22:05:00+09:00', '--act',
  ], { inbox: inboxMock });

  // 仕様: 同じ指示IDが明示と暗黙の両方にあれば明示の1件にまとめる
  // 1501 は promise-ledger の明示行でカバー → implicit=0, explicit=1
  // 共通の材料にある 1716（期限付き）だけが暗黙の対象。1501 は明示の行にまとめられる
  assert.equal(result.counts.implicit, 1, 'only 1716 is implicit; 1501 is covered by the explicit ledger row');
  assert.ok(!result.actions.some(a => a.id === 'implicit:20261216-1501-011-sales-hiring-posting-execution' || (a.kind === 'implicit' && a.id === '20261216-1501-011-sales-hiring-posting-execution')), '1501 must not be tracked twice');
  assert.equal(result.counts.explicit, 1, 'only one explicit ledger row with deadline');

  const fallbackActions = result.actions.filter(a => a.plan === 'fallback');
  assert.equal(fallbackActions.length, 1, 'exactly one fallback action for 20261216-1501-011-sales-hiring-posting-execution');

  // The fallback should target the 1501 explicit item
  assert.ok(fallbackActions[0].id === 'P-20261216-2008-01', 'fallback targets the explicit promise ID');

  // no-deadline への行動は0件
  const noDeadlineActions = result.actions.filter(a => a.id.includes('no-deadline'));
  assert.equal(noDeadlineActions.length, 0, 'no actions for no-deadline entry');

  // inbound への行動は0件
  const inboundActions = result.actions.filter(a => a.id.includes('inbound'));
  assert.equal(inboundActions.length, 0, 'no actions for inbound entry');

  // old-work への行動は0件
  const oldActions = result.actions.filter(a => a.id.includes('old-work'));
  assert.equal(oldActions.length, 0, 'no actions for old entry outside lookback');

  // Check that the specific instruction with both explicit and implicit presence is handled correctly
  // 20261216-1501-011-sales-hiring-posting-execution appears in both ledger (explicit) and order (implicit)
  // It should appear exactly once in the actions as explicit
  // 明示の行の行動は約束ID（P-…）で記録される。対象指示IDの暗黙の行動と合わせて1件だけ
  const salesPostingActions = result.actions.filter(a => a.id === 'P-20261216-2008-01' || a.id.includes('sales-hiring-posting-execution'));
  assert.equal(salesPostingActions.length, 1, 'sales posting execution should have exactly one action');
  assert.equal(salesPostingActions[0].plan, 'fallback', 'sales posting execution should be fallback action');
});

test('8. --peer-check: status が46分前 → inbox 1件、10分前 → 0件', async t => {
  const dir = makeFixtureDir(t);

  // Write stale status (46 min ago)
  const staleTime = new Date(NOW - 46 * 60_000).toISOString();
  fs.writeFileSync(path.join(dir, 'promise-watch-status.md'), '# promise-watch\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'promise-watch-status.modified'), staleTime, 'utf8');

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const staleResult = await runCli([
    '--fixture-dir', dir, '--pcs', '011', '--now', NOW_STR, '--act', '--peer-check',
  ], { inbox: inboxMock });

  assert.equal(inboxCalls.length, 1, 'should send inbox for stale status');
  assert.equal(inboxCalls[0].key, 'promise-watch:stale:2026-12-16');
  assert.equal(staleResult.actions[0].plan, 'stale-alert');
  const peerFile = path.join(dir, 'promise-watch-peer-status.md');
  assert.match(fs.readFileSync(peerFile, 'utf8'), /判定: stale/);

  // Now write fresh status (10 min ago)
  inboxCalls.length = 0;
  const freshTime = new Date(NOW - 10 * 60_000).toISOString();
  fs.writeFileSync(path.join(dir, 'promise-watch-status.modified'), freshTime, 'utf8');

  const freshResult = await runCli([
    '--fixture-dir', dir, '--pcs', '011', '--now', NOW_STR, '--act', '--peer-check',
  ], { inbox: inboxMock });

  assert.equal(inboxCalls.length, 0, 'should not send inbox for fresh status');
  assert.equal(freshResult.actions[0].plan, 'healthy');
  const peerStatus = fs.readFileSync(peerFile, 'utf8');
  assert.match(peerStatus, /最終確認: 2026-12-16 22:05 JST/);
  assert.match(peerStatus, /本体状態表の更新: 2026-12-16 21:55 JST/);
  assert.match(peerStatus, /判定: healthy/);
});

test('--act --peer-check は本体の状態表と state の内容・更新時刻を変えない', async t => {
  const dir = makeFixtureDir(t);
  const status = path.join(dir, 'promise-watch-status.md');
  const state = path.join(dir, 'promise-watch-state.json');
  const modified = new Date(NOW - 46 * 60_000);
  fs.writeFileSync(path.join(dir, 'promise-watch-status.modified'), modified.toISOString());
  const files = [[status, '# 本体の状態表\n'], [state, '{"items":{}}']];
  for (const [file, content] of files) {
    fs.writeFileSync(file, content);
    fs.utimesSync(file, modified, modified);
  }

  await runCli(['--fixture-dir', dir, '--pcs', '011', '--now', NOW_STR, '--act', '--peer-check']);

  for (const [file, content] of files) {
    assert.equal(fs.readFileSync(file, 'utf8'), content);
    assert.equal(fs.statSync(file).mtimeMs, modified.getTime());
  }
});

test('9. dry-run では何も書かない', async t => {
  const dir = makeFixtureDir(t);
  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  // default is dry-run
  await runCli([
    '--fixture-dir', dir, '--pcs', '011', '--now', '2026-12-16T22:05:00+09:00',
  ], { inbox: inboxMock });

  // No inbox calls
  assert.equal(inboxCalls.length, 0);

  // No push-outbox files
  const outboxPath = path.join(dir, 'push-outbox');
  assert.ok(!fs.existsSync(outboxPath) || fs.readdirSync(outboxPath).length === 0,
    'no push-outbox files should exist after dry-run');

  // No state file
  assert.ok(!fs.existsSync(path.join(dir, 'promise-watch-state.json')),
    'state file should not exist after dry-run');

  // No status file
  assert.ok(!fs.existsSync(path.join(dir, 'promise-watch-status.md')),
    'status file should not exist after dry-run');

  // order file unchanged
  const orderText = fs.readFileSync(path.join(dir, 'order-011.md'), 'utf8');
  assert.ok(!orderText.includes('-pw1'), 'no append in dry-run');
});

// ========== CLI fixture integration test ==========

test('6. 統合: order-011.md に 1716 形式の指示だけ（promise-ledger.md なし）、summary に記録なし、now=2026-12-16T19:20+09:00 で --act → 暗黙の対象として fallback（push-outbox/promise-overdue-…md 1件・inbox 1件）', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-watch-test-'));
  if (typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }

  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');

  // order-011.md: 1716 形式の指示だけ（### 期限 見出し + 次の行に日付）
  write('order-011.md', `## 指示 20261216-1716-011-test-order-only（テスト）
- テスト作業

### 期限
- 2026-12-16 19:00

`);
  // summary-011.md: 記録なし
  write('summary-011.md', `# summary-011\n\nこの指示はまだ完了していない。`);
  // promise-ledger.md: 空（明示の約束なし）
  write('promise-ledger.md', ``);

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T19:20:00+09:00', '--act',
  ], { inbox: inboxMock });

  assert.equal(result.ok, true, JSON.stringify(result.problems));
  assert.equal(result.counts.explicit, 0, 'no explicit items (ledger empty)');
  assert.equal(result.counts.implicit, 1, '1 implicit item from order');

  // fallback action
  const fallbackActions = result.actions.filter(a => a.plan === 'fallback');
  assert.equal(fallbackActions.length, 1, 'should have 1 fallback action');

  // push-outbox file for overdue
  const outboxFiles = fs.readdirSync(path.join(dir, 'push-outbox')).filter(f => f.startsWith('promise-overdue-'));
  assert.equal(outboxFiles.length, 1, 'should create 1 overdue outbox file');

  // 暗黙の fallback は inbox に積まない
  assert.equal(inboxCalls.length, 0, 'implicit fallback must not send inbox');

  // state に stage=1
  const stateText = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state = JSON.parse(stateText);
  const itemKey = 'implicit:20261216-1716-011-test-order-only';
  assert.ok(state.items[itemKey], 'should have state for implicit item');
  assert.equal(state.items[itemKey].stage, 1);
});

test('CLI fixture はネットワークなしで結果を返す', () => {
  const dir = makeFixtureDir(t => t);
  try {
    const output = execFileSync(process.execPath, [
      path.join(HERE, 'promise-watch.mjs'),
      '--fixture-dir', dir, '--pcs', '011',
      '--now', '2026-12-16T22:05:00+09:00',
    ], { encoding: 'utf8', timeout: 10000 });

    // Should print status table (dry-run mode)
    assert.ok(output.includes('promise-watch'), 'output should include header');
    assert.ok(output.includes('P-20261216-2008-01') || output.includes('1501'), 'output should mention the promise');

    // No files created
    assert.ok(!fs.existsSync(path.join(dir, 'promise-watch-state.json')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--act で CLI が inbox モックで動作する', async t => {
  const dir = makeFixtureDir(t);
  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T22:05:00+09:00', '--act',
  ], { inbox: inboxMock });

  assert.equal(result.ok, true);

  // Result should have actions
  assert.ok(result.actions.length > 0);
  assert.equal(result.counts.explicit, 1);
  assert.ok(result.counts.actions > 0);

  // Status text in result
  assert.ok(result.status);
  assert.ok(result.status.includes('最終更新'));
});

// ========== 直し指示4 のテスト ==========

test('inboxArgs: 正しい引数配列を返す', () => {
  const args = inboxArgs('/tmp/test-body.txt', 'dedupe-key-123');
  assert.deepEqual(args, [
    '--add', 'info',
    '--body-file', '/tmp/test-body.txt',
    '--dedupe-key', 'dedupe-key-123',
    '--source', 'promise-watch',
  ]);
});

test('inbox モックが throw → stage 0 のまま・exit 1、次の実行で inbox だけ1回呼ばれ push は増えない', async t => {
  const dir = makeFixtureDir(t);
  const inboxCalls = [];
  const inboxThrow = (text, key) => {
    inboxCalls.push({ text, key });
    throw new Error('inbox simulated failure');
  };

  // 1回目: inbox が throw する
  const result1 = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T22:05:00+09:00', '--act',
  ], { inbox: inboxThrow });

  // exit 1 相当
  assert.equal(result1.ok, false, 'should report failure');
  const failedAction = result1.actions.find(a => a.actionError);
  assert.ok(failedAction, 'should have actionError on a row');
  assert.ok(failedAction.actionError.includes('inbox simulated failure'), 'actionError should mention inbox failure');
  assert.equal(process.exitCode, 1, 'exit code should be 1');
  process.exitCode = 0; // 確認した後は戻す（試験プロセス全体の失敗にしない）

  // state の stage は 0 のまま（進んでいない）
  const stateText1 = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state1 = JSON.parse(stateText1);
  const key = 'P-20261216-2008-01';
  assert.ok(state1.items[key], 'should have state for item');
  // stage が未設定 = decide 上は stage 0 扱い（進行していない）
  assert.equal(state1.items[key].stage, undefined, 'stage should be undefined (treated as 0 by decide)  because inbox failed');
  assert.equal(state1.items[key].pushed, true, 'pushed flag should be set because push-outbox was written before inbox');

  // push-outbox は作成済み
  const outboxFiles1 = fs.readdirSync(path.join(dir, 'push-outbox')).filter(f => f.startsWith('promise-overdue-'));
  assert.equal(outboxFiles1.length, 1, 'push-outbox should be created on first run');

  // inbox は1回呼ばれた
  assert.equal(inboxCalls.length, 1, 'inbox should have been called once');

  // 2回目: inbox がまだ throw する
  inboxCalls.length = 0;
  // 同じ --now なので decide は再び fallback
  const result2 = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T22:05:00+09:00', '--act',
  ], { inbox: inboxThrow });

  assert.equal(result2.ok, false);

  // push-outbox は増えていない（pushed フラグで再書き込みをスキップ）
  const outboxFiles2 = fs.readdirSync(path.join(dir, 'push-outbox')).filter(f => f.startsWith('promise-overdue-'));
  assert.equal(outboxFiles2.length, 1, 'push-outbox count should not increase');

  // inbox は再び1回呼ばれた（前回は失敗したので再試行）
  assert.equal(inboxCalls.length, 1, 'inbox should be called again on retry');

  // stage はまだ undefined（0 扱い）
  const stateText2 = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state2 = JSON.parse(stateText2);
  assert.equal(state2.items[key].stage, undefined, 'stage should still be undefined (0)');
});

test('--fixture-dir で inbox 注入なし → inbox-log.jsonl に1行', async t => {
  const dir = makeFixtureDir(t);
  // 注入なし、fixture-dir のときは自動的に inbox-log.jsonl に書かれる

  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T22:05:00+09:00', '--act',
  ]);

  assert.equal(result.ok, true, JSON.stringify(result.problems));

  // inbox-log.jsonl が存在し、1行以上ある
  const logFile = path.join(dir, 'inbox-log.jsonl');
  assert.ok(fs.existsSync(logFile), 'inbox-log.jsonl should exist');
  const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n');
  assert.ok(lines.length >= 1, 'should have at least 1 inbox log line');

  // 各行が {text, key} 形式の JSON
  for (const line of lines) {
    const entry = JSON.parse(line);
    assert.ok(typeof entry.text === 'string', 'entry should have text');
    assert.ok(typeof entry.key === 'string', 'entry should have key');
  }
});

// ========== 直し指示5 のテスト ==========

test('R1. recorded の暗黙の件は push も inbox も0件', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-watch-test-'));
  if (typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');

  // order: 暗黙の件（期限付き）
  write('order-011.md', `## 指示 20261216-1800-011-recorded-item（テスト）
- テスト作業。期限: 2026-12-16 20:00

`);
  // summary: recorded（節はあるが done/stop なし）
  write('summary-011.md', `# summary-011

## 指示 20261216-1800-011-recorded-item（日時・011）
- 状態: 作業中（メモのみ）

`);
  // 空の ledger
  write('promise-ledger.md', '');

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T21:00:00+09:00', '--act',
  ], { inbox: inboxMock });

  // recorded の暗黙の件 → 行動なし（状態表には載る）
  assert.equal(result.counts.actions, 0, 'recorded implicit should have 0 actions');
  assert.equal(inboxCalls.length, 0, 'recorded implicit should not send inbox');
  // push-outbox が存在しない
  const outboxPath = path.join(dir, 'push-outbox');
  assert.ok(!fs.existsSync(outboxPath), 'no push-outbox for recorded implicit');
  // 状態表に載っている
  assert.ok(result.status.includes('recorded-item'), 'status should include the recorded item');
  assert.ok(result.status.includes('recorded'), 'status should show recorded state');
});

test('R2. 初見で期限が7時間前の暗黙の件 → baseline、行動0件', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-watch-test-'));
  if (typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');

  // order: 期限が7時間前
  write('order-011.md', `## 指示 20261216-1000-011-old-implicit（テスト）
- テスト。期限: 2026-12-16 14:00

`);
  // summary: 節なし
  write('summary-011.md', '# summary-011\nまだ。');
  write('promise-ledger.md', '');

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  // now = 21:00、期限 14:00 → 7時間前 → baseline
  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T21:00:00+09:00', '--act',
  ], { inbox: inboxMock });

  assert.equal(result.counts.actions, 0, 'baseline should have 0 actions');
  assert.equal(inboxCalls.length, 0, 'baseline should not send inbox');
  // 状態表に載っている
  assert.ok(result.status.includes('old-implicit'), 'status should include baseline item');

  // state に stage=-2
  const stateText = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state = JSON.parse(stateText);
  const key = 'implicit:20261216-1000-011-old-implicit';
  assert.ok(state.items[key], 'state should have baseline item');
  assert.equal(state.items[key].stage, -2, 'baseline stage should be -2');
});

test('R3. 初見で期限が1時間前の暗黙の件 → fallback（push 1件・inbox 0件）', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-watch-test-'));
  if (typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');

  // order: 期限が1時間前（implicitFreshHours=6 の範囲内）
  write('order-011.md', `## 指示 20261216-2000-011-fresh-implicit（テスト）
- テスト。期限: 2026-12-16 20:00

`);
  write('summary-011.md', '# summary-011\nまだ。');
  write('promise-ledger.md', '');

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  // now = 21:00、期限 20:00 → 1時間前 → fallback（baseline にならない）
  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T21:00:00+09:00', '--act',
  ], { inbox: inboxMock });

  assert.equal(result.counts.actions, 1, 'should have 1 action');
  assert.equal(inboxCalls.length, 0, 'implicit fallback must not send inbox');

  // push-outbox が1件
  const outboxFiles = fs.readdirSync(path.join(dir, 'push-outbox')).filter(f => f.startsWith('promise-overdue-'));
  assert.equal(outboxFiles.length, 1, 'should create 1 push-outbox file');

  // state に stage=1
  const stateText = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state = JSON.parse(stateText);
  const key = 'implicit:20261216-2000-011-fresh-implicit';
  assert.ok(state.items[key], 'state should have item');
  assert.equal(state.items[key].stage, 1, 'stage should be 1 after fallback');
});

test('R4. 古い暗黙の件が10件あっても、期限が新しい暗黙の件と明示の件が先に行動される（上限 maxActionsPerRun=6）', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-watch-test-'));
  if (typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');

  // 10件の古い暗黙（それぞれ deadline が古い、baseline になる）
  let orderLines = '';
  for (let i = 0; i < 10; i++) {
    orderLines += `## 指示 20261215-${String(10 + i).padStart(4, '0')}-011-old-${i}（古い${i}）
- テスト${i}。期限: 2026-12-15 ${String(10 + i).padStart(2, '0')}:00

---
`;
  }
  // 1件の新しい暗黙（deadline 1時間前）
  orderLines += `## 指示 20261216-2000-011-new-implicit（新しい）
- テスト。期限: 2026-12-16 20:00

---
`;
  // 1件の明示（deadline 30分前）
  orderLines += `## 指示 20261216-2030-011-explicit-target（明示対象）
- テスト。期限: 2026-12-16 20:30

`;
  write('order-011.md', orderLines);

  write('summary-011.md', '# summary-011\nまだ。');

  // 明示の ledger 行
  write('promise-ledger.md', `| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |
|---|---|---|---|---|---|---|---|
| P-20261216-2100-01 | 2026-12-16 21:00 | ふわ | 20261216-2030-011-explicit-target | 2026-12-16 20:30 | ふわ | 代行 |`);

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  // config で maxActionsPerRun=6、implicitFreshHours=6
  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T21:00:00+09:00', '--act',
  ], { inbox: inboxMock, config: { maxActionsPerRun: 6, implicitFreshHours: 6 } });

  // 行動順の検証：①notify-done は無し ②明示の fallback（1件） ③新しい暗黙の fallback（1件）
  // 古い10件は baseline なので行動しない。行動は2件（明示1 + 暗黙1）
  const actionIds = result.actions.map(a => a.id);
  assert.equal(result.counts.actions, 2, 'should have 2 actions: explicit + fresh implicit');

  // 明示の fallback が最初
  const explicitIdx = actionIds.indexOf('P-20261216-2100-01');
  assert.ok(explicitIdx >= 0, 'explicit fallback should be present');
  // 明示の fallback は inbox あり
  assert.equal(inboxCalls.length, 1, 'explicit fallback should send inbox');
  assert.ok(inboxCalls[0].key.endsWith(':fallback'));

  // 新しい暗黙の fallback（push のみ）
  // 行動の記録は接頭辞なしの指示IDで残る
  const implicitIdx = actionIds.indexOf('20261216-2000-011-new-implicit');
  assert.ok(implicitIdx >= 0, 'new implicit fallback should be present');

  // 明示の行動が暗黙より先
  assert.ok(explicitIdx < implicitIdx, 'explicit should come before implicit');

  // push-outbox の数: 明示用 + 暗黙用
  const outboxFiles = fs.readdirSync(path.join(dir, 'push-outbox'));
  // 明示の overdue + 暗黙の overdue = 2件
  assert.equal(outboxFiles.length, 2, 'should have 2 push-outbox files');

  // 古い暗黙は capped ではなく baseline（行動0件として扱われる）
  const cappedProblems = result.problems.filter(p => p.problem === 'capped');
  assert.equal(cappedProblems.length, 0, 'old implicit items should be baseline, not capped');

  // 状態表に古い暗黙も載っている
  assert.ok(result.status.includes('old-0'), 'status should include old items');
});

test('R5. 前回 none だった件が今回 done → 状態表の行が done になり、notify-done が1件', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-watch-test-'));
  if (typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');

  // order: 暗黙の件
  write('order-011.md', `## 指示 20261216-1800-011-done-later（テスト）
- テスト。期限: 2026-12-16 19:00

`);
  // 1回目：summary に節なし → none
  write('summary-011.md', '# summary-011\nまだ。');
  write('promise-ledger.md', '');

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  // 1回目：none → fallback
  const result1 = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T21:00:00+09:00', '--act',
  ], { inbox: inboxMock });

  assert.equal(result1.counts.actions, 1, 'first run: 1 fallback action');
  assert.equal(inboxCalls.length, 0, 'implicit fallback: no inbox');

  // 2回目：summary を done に更新
  write('summary-011.md', `# summary-011

## 指示 20261216-1800-011-done-later（日時・011）
- 状態: **完了**
`);
  inboxCalls.length = 0;

  const result2 = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T22:00:00+09:00', '--act',
  ], { inbox: inboxMock });

  const doneActions = result2.actions.filter(a => a.plan === 'notify-done');
  assert.equal(doneActions.length, 1, 'should have 1 notify-done action');

  // push-outbox に done ファイル
  const doneFiles = fs.readdirSync(path.join(dir, 'push-outbox')).filter(f => f.startsWith('promise-done-'));
  assert.ok(doneFiles.length >= 1, 'should have done outbox file');

  // 状態表に done が載っている
  assert.ok(result2.status.includes('完了'), 'status should indicate done');
});

test('R6. 明示の期限が3日前でも fallback する（baseline にならない）', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'promise-watch-test-'));
  if (typeof t.after === 'function') {
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
  const write = (name, content) => fs.writeFileSync(path.join(dir, name), content, 'utf8');

  write('order-011.md', `## 指示 20261213-1000-011-old-explicit（テスト）
- テスト。期限: 2026-12-13 18:00

`);
  write('summary-011.md', '# summary-011\nまだ。');

  // 明示の ledger 行（期限が3日前）
  write('promise-ledger.md', `| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |
|---|---|---|---|---|---|---|---|
| P-20261213-2000-01 | 2026-12-13 20:00 | ふわ | 20261213-1000-011-old-explicit | 2026-12-13 18:00 | ふわ | 代行 |`);

  const inboxCalls = [];
  const inboxMock = (text, key) => inboxCalls.push({ text, key });

  const result = await runCli([
    '--fixture-dir', dir, '--pcs', '011',
    '--now', '2026-12-16T21:00:00+09:00', '--act',
  ], { inbox: inboxMock });

  // 明示は期限が3日前でも fallback する（baseline にならない）
  assert.equal(result.counts.actions, 1, 'explicit should fallback despite old deadline');
  assert.equal(inboxCalls.length, 1, 'explicit fallback should send inbox');

  const stateText = fs.readFileSync(path.join(dir, 'promise-watch-state.json'), 'utf8');
  const state = JSON.parse(stateText);
  assert.equal(state.items['P-20261213-2000-01'].stage, 1, 'explicit fallback sets stage 1');
});
