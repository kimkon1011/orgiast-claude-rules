import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));

// ── Setup: tmp dir that tests can write to ──
let tmpDir;
let mailWatchDir;

function setup() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-watch-test-'));
  mailWatchDir = path.join(tmpDir, 'mail-watch');
  fs.mkdirSync(mailWatchDir, { recursive: true });
}

function cleanup() {
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
}

// ── Full module path (import dynamic after setup) ──
const MODULE_PATH = path.join(toolsDir, 'mail-watch-dwd.mjs');
const MODULE_URL = pathToFileURL(MODULE_PATH).href;

// Helper: create a fake message stub
function fakeMsg(id, overrides = {}) {
  const internalDate = overrides.internalDate ?? String(Date.parse('2026-12-13T10:00:00+09:00'));
  return {
    id,
    internalDate,
    threadId: overrides.threadId || `thread-${id}`,
    from: overrides.from || 'sender@example.com',
    to: overrides.to || 'seisaku-team@orgiast.jp',
    subject: overrides.subject || 'テスト件名',
    snippet: overrides.snippet || 'テスト抜粋',
    labels: overrides.labels || [],
  };
}

// ── 1. Redaction ──
test('redactText: codes and URLs are redacted', async () => {
  const { redactText } = await import(MODULE_URL);

  // Sensitive keyword + 6-digit code + URL
  assert.equal(
    redactText('認証コード 482913 です https://accounts.google.com/x'),
    '認証コード [コード伏せ] です [URL伏せ]',
  );

  // 11-digit order number → unchanged
  assert.equal(redactText('ご注文 00001043607'), 'ご注文 00001043607');

  // Phone number with hyphen → unchanged
  assert.equal(redactText('050-7132-2525'), '050-7132-2525');

  // Price with comma → unchanged
  assert.equal(redactText('7,469円'), '7,469円');

  // English keyword + short code
  assert.equal(redactText('Your code is 1234'), 'Your code is [コード伏せ]');

  // PIN keyword + 4-digit code
  assert.equal(redactText('PIN 9876'), 'PIN [コード伏せ]');

  // Year (4 digits, no keyword, not 6 digits) → unchanged
  assert.equal(redactText('2026年'), '2026年');

  // 6 digits, no keyword → still redacted (unconditional)
  assert.equal(redactText('abcdef 123456 end'), 'abcdef [コード伏せ] end');

  // 8 digits, no keyword → NOT redacted (4-8 rule is keyword-gated)
  assert.equal(redactText('12345678'), '12345678');

  // 4 digits, no keyword → NOT redacted
  assert.equal(redactText('hello 1234 world'), 'hello 1234 world');

  // Mixed: 6-digit in phone context passes through even with keyword
  assert.equal(redactText('code in 050-7132-2525'), 'code in 050-7132-2525');

  // Case ID pattern: 6 digits followed by 2-5 uppercase letters → NOT redacted
  assert.equal(redactText('【要返信】12/17 イルミネーション（261217IRY／株式会社）'), '【要返信】12/17 イルミネーション（261217IRY／株式会社）');
  
  // Case ID with sensitive keyword → NOT redacted
  assert.equal(redactText('コード 261217IRY'), 'コード 261217IRY');
  
  // Regular 6-digit code with keyword → redacted
  assert.equal(redactText('認証コード 482913 です'), '認証コード [コード伏せ] です');
  
  // Case ID at word boundary → NOT redacted
  assert.equal(redactText('案件ID：261217IRY'), '案件ID：261217IRY');
  
  // Case ID with more than 5 letters → redacted (pattern only matches 2-5 letters)
  assert.equal(redactText('コード 261217IRYYYY'), 'コード [コード伏せ]IRYYYY');
  
  // Case ID with lowercase letters → redacted (doesn't match pattern)
  assert.equal(redactText('コード 261217iry'), 'コード [コード伏せ]iry');
  
  // Case ID with mixed case letters → redacted (doesn't match pattern)
  assert.equal(redactText('コード 261217IrY'), 'コード [コード伏せ]IrY');
  
  // Case ID with 1 letter → redacted (doesn't match pattern - minimum 2 letters)
  assert.equal(redactText('コード 261217I'), 'コード [コード伏せ]I');
});

test('redactText: case ID boundaries apply to both redaction rules', async () => {
  const { redactText } = await import(MODULE_URL);

  for (const prefix of ['', 'コード ']) {
    for (const id of ['261217AB', '261217ABCDE', '261219KNM', '270201FIN']) {
      assert.equal(redactText(`${prefix}${id}`), `${prefix}${id}`);
    }
    for (const suffix of ['A', 'ABCDEF', 'ABc', 'ABCDEf', 'ab']) {
      assert.equal(redactText(`${prefix}261217${suffix}`), `${prefix}[コード伏せ]${suffix}`);
    }
  }
  assert.equal(redactText('コード 26121AB 2612170AB'), 'コード [コード伏せ]AB [コード伏せ]AB');
  assert.equal(redactText('コード 261217IRY 認証コード 482913 です'), 'コード 261217IRY 認証コード [コード伏せ] です');
});

test('runWatch: preserves case IDs in Markdown and JSON', async () => {
  setup();
  try {
    const { runWatch } = await import(MODULE_URL);
    const subject = '【要返信】12/17 イルミネーション（261217IRY／株式会社）';
    const snippet = 'コード 261217IRY 認証コード 482913 です';
    const expectedSnippet = 'コード 261217IRY 認証コード [コード伏せ] です';
    const result = await runWatch({
      outDir: mailWatchDir,
      search: async () => ({ messages: [fakeMsg('case-id', { subject, snippet })] }),
    });
    assert.equal(result.ok, true);
    const md = fs.readFileSync(result.mdFile, 'utf8');
    const json = JSON.parse(fs.readFileSync(result.jsonFile, 'utf8'));
    assert.ok(md.includes(subject));
    assert.ok(md.includes(expectedSnippet));
    assert.ok(!md.includes('482913'));
    assert.equal(json.items[0].subject, subject);
    assert.equal(json.items[0].snippet, expectedSnippet);
  } finally {
    cleanup();
  }
});

test('redactFrom: display name is redacted', async () => {
  const { redactFrom } = await import(MODULE_URL);

  // Display name with code
  assert.equal(
    redactFrom('"Login code 1234" <auth@example.com>'),
    'Login code [コード伏せ] <auth@example.com>',
  );

  // Plain email without display name → unchanged
  assert.equal(redactFrom('noreply@example.com'), 'noreply@example.com');

  // Display name without sensitive content → unchanged
  assert.equal(redactFrom('田中太郎 <tanaka@example.com>'), '田中太郎 <tanaka@example.com>');
});

// ── 2. Success ──
test('runWatch success: writes md and json with 3 messages', async () => {
  setup();
  const { runWatch } = await import(MODULE_URL);
  const t1 = '2026-12-13T11:00:00+09:00';
  const t2 = '2026-12-13T10:30:00+09:00';
  const t3 = '2026-12-13T10:00:00+09:00';
  const fakeSearch = async () => ({
    messages: [
      fakeMsg('msg1', { subject: '会議の案内', internalDate: String(Date.parse(t1)), labels: ['UNREAD'], from: 'sato@example.com', snippet: '来週の打ち合わせについて' }),
      fakeMsg('msg2', { subject: '請求書 | 7,469円', internalDate: String(Date.parse(t2)), from: 'billing@example.com', snippet: '添付の請求書を\nご確認ください' }),
      fakeMsg('msg3', { subject: '認証コード 482913', internalDate: String(Date.parse(t3)), labels: ['UNREAD'], from: 'Login code 1234 <auth@service.com>', snippet: `認証コードは 482913 です https://auth.example.com ${'長'.repeat(140)}` }),
    ],
  });

  const result = await runWatch({
    user: 'seisaku-team@orgiast.jp',
    query: 'in:inbox newer_than:2d',
    max: 60,
    outDir: mailWatchDir,
    search: fakeSearch,
  });

  assert.equal(result.ok, true, 'success');
  const stem = 'seisaku-team';
  const mdFile = path.join(mailWatchDir, `latest-${stem}.md`);
  const jsonFile = path.join(mailWatchDir, `latest-${stem}.json`);
  assert.equal(result.mdFile, mdFile);
  assert.equal(result.jsonFile, jsonFile);
  assert.ok(fs.existsSync(mdFile), 'md written');
  assert.ok(fs.existsSync(jsonFile), 'json written');

  // Check md content
  const md = fs.readFileSync(mdFile, 'utf8');
  assert.ok(md.includes('seisaku-team@orgiast.jp'), 'user in heading');
  assert.ok(md.includes('（成功）'), 'success marker');
  assert.ok(md.includes('| 受信(JST) |'), 'table header');
  assert.equal(md.split('\n').filter((line) => /^\|[^-]/.test(line)).length - 1, 3, 'three data rows');
  assert.ok(md.includes('msg1'), 'threadId in table');
  assert.ok(md.includes('msg3'), 'threadId in table');
  assert.ok(md.includes('未読'), 'unread marker appears');
  assert.ok(md.includes('7,469円'), 'price preserved');
  assert.ok(md.includes('[コード伏せ]'), 'code redacted');
  assert.ok(md.includes('[URL伏せ]'), 'url redacted');
  // No raw code visible
  assert.ok(!md.includes('482913'), 'raw code not visible');
  // Check pipe escaping
  assert.ok(md.includes('請求書 ／ 7,469円'), 'pipe in cell is escaped');
  assert.ok(!md.includes('請求書 | 7,469円'), 'raw pipe is absent from cell');
  assert.ok(!md.includes('添付の請求書を\nご確認ください'), 'newlines are escaped');
  assert.equal(md.match(/\|未読\|/g).length, 2, 'two unread labels');

  // Check json content
  const json = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  assert.equal(json.ok, true);
  assert.equal(json.count, 3);
  assert.equal(json.items.length, 3);
  // Sorted by date descending (newest first)
  assert.equal(json.items[0].id, 'msg1', 'newest first');
  assert.equal(json.items[2].id, 'msg3', 'oldest last');
  assert.equal(json.items[2].snippet.length, 120, 'snippet limited to 120 characters');

  // From redaction in JSON
  assert.ok(json.items[2].from.includes('[コード伏せ]'), 'from redacted in json');

  cleanup();
});

// ── 3. Failure with previous ──
test('runWatch failure with previous: writes error marker and reuses old items', async () => {
  setup();
  const { runWatch } = await import(MODULE_URL);
  const stem = 'seisaku-team';
  const jsonFile = path.join(mailWatchDir, `latest-${stem}.json`);
  // Write a previous successful json
  const prevItems = [
    { id: 'prev1', date: '2026/12/13 09:00:00', from: 'old@example.com', subject: '旧メール', snippet: '以前の内容', labels: [], threadId: 't-prev1' },
  ];
  const prevJson = { ok: true, fetchedAt: '2026/12/13 09:00:00', user: 'seisaku-team@orgiast.jp', query: 'in:inbox', count: 1, items: prevItems };
  fs.writeFileSync(jsonFile, JSON.stringify(prevJson), 'utf8');

  const failingSearch = async () => { throw new Error('Gmail API 503: Service Unavailable'); };

  const result = await runWatch({
    user: 'seisaku-team@orgiast.jp',
    query: 'in:inbox newer_than:2d',
    max: 60,
    outDir: mailWatchDir,
    search: failingSearch,
  });

  assert.equal(result.ok, false, 'failure');

  const mdFile = path.join(mailWatchDir, `latest-${stem}.md`);
  const md = fs.readFileSync(mdFile, 'utf8');
  assert.ok(md.includes('**失敗**'), 'failure marker');
  assert.ok(md.includes('Service Unavailable'), 'error detail');
  assert.ok(md.includes('前回成功 2026/12/13 09:00:00'), 'previous success time');
  assert.ok(md.includes('旧メール'), 'old items in table');
  assert.ok(md.includes('t-prev1'), 'old threadId in table');

  const json = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  assert.equal(json.ok, false);
  assert.equal(json.error, 'Gmail API 503: Service Unavailable');
  assert.equal(json.lastSuccessAt, '2026/12/13 09:00:00');
  assert.equal(json.items.length, 1);
  assert.equal(json.items[0].id, 'prev1');

  cleanup();
});

// ── 4. Failure without previous ──
test('runWatch failure without previous: writes fallback message', async () => {
  setup();
  const { runWatch } = await import(MODULE_URL);
  const stem = 'seisaku-team';

  const failingSearch = async () => { throw new Error('Network timeout'); };

  const result = await runWatch({
    user: 'seisaku-team@orgiast.jp',
    query: 'in:inbox',
    max: 10,
    outDir: mailWatchDir,
    search: failingSearch,
  });

  assert.equal(result.ok, false);

  const mdFile = path.join(mailWatchDir, `latest-${stem}.md`);
  const md = fs.readFileSync(mdFile, 'utf8');
  assert.ok(md.includes('**失敗**'), 'failure marker');
  assert.ok(md.includes('まだ一度も取得できていない'), 'no previous data');

  const json = JSON.parse(fs.readFileSync(path.join(mailWatchDir, `latest-${stem}.json`), 'utf8'));
  assert.equal(json.ok, false);
  assert.equal(json.error, 'Network timeout');
  assert.equal(json.lastSuccessAt, null);
  assert.equal(json.items.length, 0);

  cleanup();
});

// ── 5. Stem extraction ──
test('email stem is used for filenames', async () => {
  setup();
  const { runWatch } = await import(MODULE_URL);

  const fakeSearch = async () => ({ messages: [fakeMsg('x1')] });

  await runWatch({
    user: 'seisaku-team@orgiast.jp',
    query: 'in:inbox',
    max: 1,
    outDir: mailWatchDir,
    search: fakeSearch,
  });

  assert.ok(fs.existsSync(path.join(mailWatchDir, 'latest-seisaku-team.md')), 'stem md');
  assert.ok(fs.existsSync(path.join(mailWatchDir, 'latest-seisaku-team.json')), 'stem json');

  cleanup();
});

// ── 6. --help ──
// Run the help subcommand via child_process
import { spawnSync } from 'node:child_process';

test('--help flag via CLI', () => {
  const proc = spawnSync(process.execPath, [MODULE_PATH, '--help'], { encoding: 'utf8' });
  assert.equal(proc.status, 0, `exit code 0, got ${proc.status}: ${proc.stderr}`);
  assert.ok(proc.stdout.includes('mail-watch-dwd.mjs'), 'help text visible');
});

test('help subcommand via CLI', () => {
  const proc = spawnSync(process.execPath, [MODULE_PATH, 'help'], { encoding: 'utf8' });
  assert.equal(proc.status, 0, `exit code 0, got ${proc.status}: ${proc.stderr}`);
  assert.ok(proc.stdout.includes('mail-watch-dwd.mjs'), 'help text visible');
});

// ── 7. 追跡項目 ──

function writeFollowupConfig(items, instructionId = 'instruction-014') {
  const configPath = path.join(tmpDir, 'followups.json');
  fs.writeFileSync(configPath, JSON.stringify({ instructionId, items }), 'utf8');
  return configPath;
}

function followupItem(overrides = {}) {
  return {
    id: 'hdflower-reply',
    label: '先方からの返信',
    query: 'from:example.com',
    since: '2026-12-09T00:00:00+09:00',
    enabled: true,
    ...overrides,
  };
}

test('runFollowups: hits 0 stays unresolved and does not append summary', async () => {
  setup();
  try {
    const { runFollowups } = await import(MODULE_URL);
    const configPath = writeFollowupConfig([followupItem()]);
    const summaryFile = path.join(tmpDir, 'summary.md');
    const result = await runFollowups({
      user: 'seisaku-team@orgiast.jp', configPath, outDir: mailWatchDir, summaryFile,
      search: async () => ({ messages: [] }),
      now: new Date('2026-12-14T12:34:00+09:00'),
    });
    assert.equal(result.ok, true);
    assert.equal(result.items[0].status, '未解消');
    assert.equal(result.items[0].count, 0);
    assert.equal(fs.existsSync(summaryFile), false);
  } finally {
    cleanup();
  }
});

test('runFollowups: excludes messages before since and with excluded labels', async () => {
  setup();
  try {
    const { runFollowups } = await import(MODULE_URL);
    const configPath = writeFollowupConfig([followupItem({ match: { excludeLabels: ['DRAFT'] } })]);
    const result = await runFollowups({
      configPath, outDir: mailWatchDir,
      search: async () => ({ messages: [
        fakeMsg('old', { internalDate: String(Date.parse('2026-12-08T23:59:59+09:00')) }),
        fakeMsg('draft', { internalDate: String(Date.parse('2026-12-10T10:00:00+09:00')), labels: ['DRAFT'] }),
      ] }),
    });
    assert.equal(result.items[0].status, '未解消');
    assert.equal(result.items[0].count, 0);
  } finally {
    cleanup();
  }
});

test('runFollowups: newly resolved appends exactly once and preserves existing summary', async () => {
  setup();
  try {
    const { runFollowups } = await import(MODULE_URL);
    const configPath = writeFollowupConfig([followupItem({
      match: { text: '返信', subject: 'ご回答', from: '花屋', to: 'seisaku', labels: ['SENT'], excludeLabels: ['DRAFT'] },
    })], '20261214-014');
    const summaryFile = path.join(tmpDir, 'summary.md');
    fs.writeFileSync(summaryFile, '既存内容', 'utf8');
    const hit = fakeMsg('reply-1', {
      internalDate: String(Date.parse('2026-12-10T09:15:00+09:00')),
      subject: 'ご回答：返信します', snippet: '返信内容です',
      from: '花屋 <flower@example.com>', to: 'seisaku-team@orgiast.jp', labels: ['SENT'],
    });
    const args = {
      configPath, outDir: mailWatchDir, summaryFile,
      search: async () => ({ messages: [hit] }),
      now: new Date('2026-12-14T12:34:00+09:00'),
    };
    const first = await runFollowups(args);
    assert.equal(first.items[0].status, '解消');
    assert.equal(first.items[0].resolvedAt, '2026/12/14 12:34:00');
    const expected = '- [2026-12-14 12:34 JST] mail-watch-dwd 追跡項目が解消: 先方からの返信（id=hdflower-reply）— 証跡: 件名「ご回答：返信します」／日時 2026/12/10 09:15:00／差出人 花屋 <flower@example.com> → 宛先 seisaku-team@orgiast.jp／ラベル SENT（該当 1 件・指示ID 20261214-014）';
    assert.equal(fs.readFileSync(summaryFile, 'utf8'), `既存内容\n${expected}\n`);

    await runFollowups(args);
    assert.equal(fs.readFileSync(summaryFile, 'utf8'), `既存内容\n${expected}\n`);
  } finally {
    cleanup();
  }
});

test('runFollowups: resolved state is sticky while a new search failure makes ok false', async () => {
  setup();
  try {
    const { runFollowups } = await import(MODULE_URL);
    const configPath = writeFollowupConfig([followupItem()]);
    const hit = fakeMsg('reply-1');
    await runFollowups({ configPath, outDir: mailWatchDir, search: async () => ({ messages: [hit] }) });

    const secondConfig = writeFollowupConfig([
      followupItem(),
      followupItem({ id: 'new-item', label: '新規項目', query: 'subject:new' }),
    ]);
    const result = await runFollowups({
      configPath: secondConfig, outDir: mailWatchDir,
      search: async () => { throw new Error('API failure\nretry later'); },
    });
    assert.equal(result.ok, false);
    assert.equal(result.items[0].status, '解消');
    assert.equal(result.items[0].evidence.id, 'reply-1');
    assert.equal(result.items[1].status, '取得失敗');
    assert.equal(result.items[1].error, 'API failure retry later');
  } finally {
    cleanup();
  }
});

test('runFollowups: broken config returns ok false and writes both outputs', async () => {
  setup();
  try {
    const { runFollowups } = await import(MODULE_URL);
    const configPath = path.join(tmpDir, 'broken.json');
    fs.writeFileSync(configPath, '{broken', 'utf8');
    const result = await runFollowups({ configPath, outDir: mailWatchDir, search: async () => { throw new Error('must not run'); } });
    assert.equal(result.ok, false);
    assert.ok(fs.existsSync(result.mdFile));
    assert.ok(fs.existsSync(result.jsonFile));
    const json = JSON.parse(fs.readFileSync(result.jsonFile, 'utf8'));
    assert.equal(json.ok, false);
    assert.match(json.error, /JSON/);
  } finally {
    cleanup();
  }
});

test('main without --followups keeps legacy path and creates no followup files', async () => {
  setup();
  try {
    const { main } = await import(MODULE_URL);
    let followupsCalled = false;
    const code = await main(['run', '--out-dir', mailWatchDir], {
      runWatch: async () => ({ ok: true }),
      runFollowups: async () => { followupsCalled = true; return { ok: true }; },
    });
    assert.equal(code, 0);
    assert.equal(followupsCalled, false);
    assert.equal(fs.existsSync(path.join(mailWatchDir, 'latest-seisaku-team-followups.json')), false);
    assert.equal(fs.existsSync(path.join(mailWatchDir, 'latest-seisaku-team-followups.md')), false);
  } finally {
    cleanup();
  }
});
