import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findGbReportsDesktopDir, parseUsageMd, valueAgeMinutes, isUsageNewer, ensureUsageBeatInstalled, writeInPlace, mergeUsageIntoMd, buildUsageMdContent } from './lib/usage-beat-core.mjs';
import { heartbeatLine, publishFleetHeartbeatRows } from './lib/stalled-session-hourly.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-beat-core-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('writeInPlace preserves file ID and truncates after short multibyte writes', t => {
  const file = path.join(fixture(t), 'usage.md');
  fs.writeFileSync(file, 'old content'.repeat(10));
  const ino = fs.statSync(file, { bigint: true }).ino;
  const content = '使用量 12% ✅';
  writeInPlace(file, content, { fsImpl: {
    ...fs,
    writeSync: (fd, data, offset, length, position) =>
      fs.writeSync(fd, data, offset, Math.min(length, 2), position),
  } });
  assert.equal(fs.statSync(file, { bigint: true }).ino, ino);
  assert.equal(fs.readFileSync(file, 'utf8'), content);
});

test('writeInPlace creates missing files but never parent directories', t => {
  const dir = fixture(t);
  const file = path.join(dir, 'heartbeat.json');
  writeInPlace(file, '{}');
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  assert.throws(() => writeInPlace(path.join(dir, 'missing', 'usage.md'), 'x'), { code: 'ENOENT' });
  assert.deepEqual(fs.readdirSync(dir), ['heartbeat.json']);
});

for (const [method, code] of [['openSync', 'UNKNOWN'], ['writeSync', 'EINVAL']]) {
  test(`writeInPlace propagates ${code} without truncating or leaving files`, t => {
    const dir = fixture(t);
    const file = path.join(dir, 'usage.md');
    fs.writeFileSync(file, 'previous');
    const flags = [];
    const fail = () => { throw Object.assign(new Error(code), { code }); };
    const fsImpl = {
      ...fs,
      openSync(pathname, mode) {
        flags.push(mode);
        if (method === 'openSync') fail();
        return fs.openSync(pathname, mode);
      },
      writeSync: fail,
    };
    assert.throws(() => writeInPlace(file, 'new', { fsImpl }), { code });
    assert.deepEqual(flags, ['r+']);
    assert.deepEqual(fs.readdirSync(dir), ['usage.md']);
    assert.equal(fs.readFileSync(file, 'utf8'), 'previous');
  });
}

test('usage md parser supports v1, old three lines, delegated timestamps and failed rounds', t => {
  const dir = fixture(t), file = path.join(dir, 'usage.md');
  fs.writeFileSync(file, `- 取得時刻: 2026-12-18 22:40:11 JST\n- 取得結果: 失敗（HTTP 429）\n- 値の取得時刻: 2026-12-18 22:34:08 JST（018 の心拍から 000 が代行記録）\n- 5時間枠: 77%（リセット 2026-12-18 23:59:59 JST）\n- 週間全体: 69%（リセット 2026-12-25 10:00:00 JST）\n- 次に取得できる時刻: 2026-12-18 22:50:11 JST\n- 週間使用率: 69%\n- リセット日時: 2026-12-25 10:00:00 JST\n`);
  const parsed = parseUsageMd(file);
  assert.deepEqual({ week: parsed.weekPct, five: parsed.fiveHourPct, result: parsed.result }, { week: 69, five: 77, result: 'failed' });
  assert.equal(parsed.valueTakenAt, '2026-12-18 22:34:08 JST');
  assert.equal(parsed.weekResetAt, '2026-12-25 10:00:00 JST');
  assert.equal(parsed.fiveHourResetAt, '2026-12-18 23:59:59 JST');
  assert.equal(valueAgeMinutes(parsed.valueTakenAt, Date.UTC(2026, 11, 18, 13, 44, 8)), 10);
  fs.writeFileSync(file, '週間使用率: 12%\nリセット日時: 2026-12-20T00:00:00.000Z\n取得時刻: 2026-12-19T00:00:00.000Z\n');
  assert.equal(parseUsageMd(file).weekPct, 12);
});

test('hourly heartbeat adds normalized usage without changing existing fields', () => {
  const beat = JSON.parse(heartbeatLine({ now: 0, label: '011', account: 'seat@example.com', seatGuard: 'allowed', usage: {
    available: true, takenAt: '2026-12-19T00:00:00.000Z', fiveHour: { utilization: 12, resetsAt: 'five' }, sevenDay: { utilization: 9, resetsAt: 'week' },
  } }));
  assert.deepEqual(beat.usage, { fiveHour: 12, fiveHourResetsAt: 'five', sevenDay: 9, sevenDayResetsAt: 'week', takenAt: '2026-12-19T00:00:00.000Z', result: 'ok', reason: '' });
  assert.equal(beat.seatGuard, 'allowed');
  const failed = JSON.parse(heartbeatLine({ now: 0, label: '011', account: '', usage: { available: false, reason: 'HTTP 429 secret=abc' } }));
  assert.equal(failed.usage.result, 'failed');
  assert.match(failed.usage.reason, /HTTP 429/);
});

test('Drive desktop env path wins and usage freshness compares value timestamps', t => {
  const dir = fixture(t), previous = process.env.GBREPORTS_DESKTOP_DIR;
  process.env.GBREPORTS_DESKTOP_DIR = dir;
  t.after(() => previous == null ? delete process.env.GBREPORTS_DESKTOP_DIR : process.env.GBREPORTS_DESKTOP_DIR = previous);
  assert.equal(findGbReportsDesktopDir(), path.resolve(dir));
  assert.equal(isUsageNewer({ valueTakenAt: '2026-12-19 01:00:00 JST' }, { valueTakenAt: '2026-12-19 00:59:59 JST' }), true);
});

test('publishFleetHeartbeatRows accepts injected exec and keeps requested row count', t => {
  const home = fixture(t), dir = path.join(home, '.claude', 'fleet-heartbeat-repo');
  fs.mkdirSync(path.join(dir, '.git', 'refs', 'heads'), { recursive: true });
  const calls = [];
  const result = publishFleetHeartbeatRows({ home, repo: home, relative: 'usage-beats/011.jsonl', rows: ['{"v":1,"at":"a"}', '{"v":1,"at":"b"}'], keep: 1,
    exec: (_cmd, args) => {
      calls.push(args);
      if (args.includes('branch')) return 'fleet-heartbeat';
      if (args.includes('diff') && args.includes('--quiet')) throw Object.assign(new Error('changed'), { status: 1 });
      return '';
    },
  });
  assert.equal(result.pushed, true);
  assert.equal(fs.readFileSync(path.join(dir, 'usage-beats', '011.jsonl'), 'utf8').trim(), '{"v":1,"at":"b"}');
  assert.ok(calls.some(args => args.includes('push')));
});

test('24 hour self-install is idempotent and failed registration does not write state', t => {
  const home = fixture(t), calls = [], now = Date.UTC(2026, 11, 19);
  assert.equal(ensureUsageBeatInstalled({ home, platform: 'win32', now, run: (...args) => calls.push(args) }).status, 'ok');
  assert.equal(ensureUsageBeatInstalled({ home, platform: 'win32', now: now + 1_000, run: () => assert.fail() }).status, 'skip');
  assert.equal(calls.length, 1);
  const other = fixture(t);
  assert.equal(ensureUsageBeatInstalled({ home: other, platform: 'win32', now, run: () => { throw new Error('denied'); } }).status, 'error');
  assert.equal(fs.existsSync(path.join(other, '.claude', 'usage-beat-self-install.json')), false);
});

test('旧形式の018・000は直近成功時刻、008は箇条書きなしの実測値を読む', t => {
  const file = path.join(fixture(t), 'usage.md');
  function parse(markdown) {
    fs.writeFileSync(file, markdown);
    return parseUsageMd(file);
  }
  const failed = '- 取得時刻: 2026/12/23 06:29\n';
  const cached = failed + '- 週間使用率: 63%（直近成功値）\n';
  const reason = '- 理由: 最新の取得に失敗（取得できない）。直近成功値を表示（取得 2026-12-22 13:12:23 JST）';
  const pc018 = parse(cached + reason);
  assert.equal(pc018.weekPct, 63);
  assert.equal(pc018.valueTakenAt, '2026-12-22 13:12:23 JST');
  assert.equal(parse(cached + '- 理由: 不明\n' + reason).valueTakenAt, null);

  const pc000 = parse(failed + '- 週間使用率: 79%（直近成功値・2026-12-22 23:05:04 JST 取得）\n' + reason);
  assert.equal(pc000.weekPct, 79);
  assert.equal(pc000.valueTakenAt, '2026-12-22 23:05:04 JST');

  const pc008 = parse('取得時刻: 2026/12/23 06:29\n週間使用率: 52%\nリセット日時: 2026/12/25 10:00\n理由: なし');
  assert.equal(pc008.weekPct, 52);
  assert.equal(pc008.valueTakenAt, '2026/12/23 06:29');
  assert.equal(pc008.weekResetAt, '2026/12/25 10:00');

  const section = parse(failed + '## 使用量\n取得時刻: 2026/12/22 12:00\n週間使用率: 52%\n'
    + '## 履歴\n取得時刻: 2026/12/21 10:00\n文中の - 週間使用率: 90%\n| - 週間使用率: 91% |');
  assert.equal(section.weekPct, 52);
  assert.equal(section.valueTakenAt, '2026/12/22 12:00');
});

// ── mergeUsageIntoMd tests ──────────────────────────────────────────────

const value69 = { weekPct: 69, weekResetAt: '2026-12-25 10:00:00 JST', fiveHourPct: 12, fiveHourResetAt: '2026-12-24 23:59:59 JST', valueTakenAt: '2026-12-25 21:19 JST' };
const value55 = { weekPct: 55, weekResetAt: '2026-12-26 10:00:00 JST', fiveHourPct: 30, fiveHourResetAt: '2026-12-25 11:00:00 JST', valueTakenAt: '2026-12-25 22:00 JST' };

test('mergeUsageIntoMd: collector + Drive with sections preserves sections byte-exact', t => {
  const dir = fixture(t);
  const driveContent = [
    '- 取得時刻: 2026-12-25 21:19 JST',
    '- 取得結果: 成功',
    '- 値の取得時刻: 2026-12-25 21:19:08 JST（018 の心拍から 000 が代行記録）',
    '- 5時間枠: 77%（リセット 2026-12-18 23:59:59 JST）',
    '- 週間全体: 69%（リセット 2026-12-25 10:00:00 JST）',
    '- 週間使用率: 69%',
    '- リセット日時: 2026-12-25 10:00:00 JST',
    '## 実行ごとの使用モデルと振り分け',
    '| 取得時刻 | 使用モデル | 使用率 | 振り分け先 |',
    '| --- | --- | --- | --- |',
    '| 2026-12-25 21:19 | claude-sonnet-4-20260513 | 12% | cheap-ai |',
    '| 2026-12-25 20:19 | claude-sonnet-4-20260513 | 8% | cheap-ai |',
    '## 過去の記録',
    '旧データは消さない。',
  ].join('\n');

  const merged = mergeUsageIntoMd(driveContent, value55);
  // Sections preserved verbatim
  assert.ok(merged.includes('## 実行ごとの使用モデルと振り分け'));
  assert.ok(merged.includes('| 2026-12-25 21:19 | claude-sonnet-4-20260513 | 12% | cheap-ai |'));
  assert.ok(merged.includes('## 過去の記録'));
  assert.ok(merged.includes('旧データは消さない。'));
  // Header values updated
  const mergedFile = path.join(dir, 'merged.md');
  fs.writeFileSync(mergedFile, merged);
  const reparsed = parseUsageMd(mergedFile);
  assert.equal(reparsed.weekPct, 55);
  assert.equal(reparsed.fiveHourPct, 30);
  assert.equal(reparsed.valueTakenAt, '2026-12-25 22:00 JST');
  // 取得結果 and 値の取得時刻 comment preserved
  assert.ok(merged.includes('取得結果: 成功'));
});

test('mergeUsageIntoMd: local missing + Drive has sections — sections survive', t => {
  const dir = fixture(t);
  const driveContent = [
    '- 週間使用率: 69%',
    '- リセット日時: 2026-12-25 10:00:00 JST',
    '## 実行履歴',
    '| 時刻 | model | % |',
    '| 2026-12-25 21:19 | sonnet | 12 |',
  ].join('\n');

  const merged = mergeUsageIntoMd(driveContent, value55);
  assert.ok(merged.includes('## 実行履歴'));
  assert.ok(merged.includes('| 2026-12-25 21:19 | sonnet | 12 |'));
  const mergedFile = path.join(dir, 'merged.md');
  fs.writeFileSync(mergedFile, merged);
  const reparsed = parseUsageMd(mergedFile);
  assert.equal(reparsed.weekPct, 55);
  assert.equal(reparsed.valueTakenAt, '2026-12-25 22:00 JST');
});

test('mergeUsageIntoMd: neither side has sections — returns short content', t => {
  const short = '週間使用率: 69%\nリセット日時: 2026-12-25 10:00:00 JST\n取得時刻: 2026-12-25 21:19 JST\n';
  const merged = mergeUsageIntoMd(short, value55);
  // No sections to preserve, falls back to buildUsageMdContent
  assert.ok(!merged.includes('## '));
  assert.ok(merged.includes('週間使用率: 55%'));
  assert.equal(merged, buildUsageMdContent(value55));
});

test('mergeUsageIntoMd: empty existing — returns short content', t => {
  const merged = mergeUsageIntoMd(null, value55);
  assert.equal(merged, buildUsageMdContent(value55));
});

test('mergeUsageIntoMd: undefined existing — returns short content', t => {
  const merged = mergeUsageIntoMd(undefined, value55);
  assert.equal(merged, buildUsageMdContent(value55));
});

test('mergeUsageIntoMd: 014 format with BOM and CRLF preserves sections', t => {
  const bom = '\uFEFF';
  const driveContent = [
    '# usage-014',
    '- 週間使用率: 69%',
    '- リセット日時: 2026-12-25 10:00:00 JST',
    '## 実行ごとの使用モデルと振り分け',
    '| 時刻 | 利用モデル | 使用率 |',
    '| --- | --- | --- |',
    '| 2026-12-25 21:19 | claude-sonnet-4-20260513 | 12% |',
  ].join('\r\n');

  const merged = mergeUsageIntoMd(bom + driveContent, value55);
  // BOM preserved
  assert.ok(merged.startsWith('\uFEFF'));
  // Sections preserved (CRLF inside tail is untouched)
  assert.ok(merged.includes('## 実行ごとの使用モデルと振り分け'));
  assert.ok(merged.includes('\r\n| 2026-12-25 21:19 | claude-sonnet-4-20260513 | 12% |'));
  // Header updated
  assert.ok(merged.includes('週間使用率: 55%'));
});

test('mergeUsageIntoMd: 018 format without heading preserves sections', t => {
  const dir = fixture(t);
  const driveContent = [
    '取得時刻: 2026-12-25 21:19 JST',
    '週間使用率: 69%',
    'リセット日時: 2026-12-25 10:00:00 JST',
    '## 使用モデル',
    'sonnet 12%',
  ].join('\n');

  const merged = mergeUsageIntoMd(driveContent, value55);
  assert.ok(merged.includes('## 使用モデル'));
  assert.ok(merged.includes('sonnet 12%'));
  const mergedFile = path.join(dir, 'merged.md');
  fs.writeFileSync(mergedFile, merged);
  const reparsed = parseUsageMd(mergedFile);
  assert.equal(reparsed.weekPct, 55);
});

test('mergeUsageIntoMd: non-usage lines (理由, 取得結果, 次に取得できる時刻) are preserved', t => {
  const driveContent = [
    '- 取得時刻: 2026-12-25 21:19 JST',
    '- 取得結果: 失敗（HTTP 429）',
    '- 値の取得時刻: 2026-12-25 21:19:08 JST（018 の心拍から 000 が代行記録）',
    '- 5時間枠: 77%（リセット 2026-12-18 23:59:59 JST）',
    '- 週間使用率: 69%',
    '- リセット日時: 2026-12-25 10:00:00 JST',
    '- 理由: 最新の取得に失敗',
    '- 次に取得できる時刻: 2026-12-25 21:30 JST',
    '## セクション',
    '内容',
  ].join('\n');

  const merged = mergeUsageIntoMd(driveContent, value55);
  assert.ok(merged.includes('取得結果: 失敗（HTTP 429）'));
  assert.ok(merged.includes('理由: なし'));
  assert.ok(merged.includes('次に取得できる時刻: 2026-12-25 21:30 JST'));
  assert.ok(merged.includes('## セクション'));
  // Value fields updated
  assert.ok(merged.includes('週間使用率: 55%'));
  assert.ok(merged.includes('5時間枠: 30%（リセット 2026-12-25 11:00:00 JST）'));
});

test('mergeUsageIntoMd: header LF + section CRLF preserves section byte-exact', t => {
  const header = '- 週間使用率: 69%\n- リセット日時: 2026-12-25 10:00:00 JST\n';
  const section = '## セクション\r\n内容\r\n';
  const input = header + section;
  const merged = mergeUsageIntoMd(input, value55);
  assert.equal(merged.slice(merged.search(/^## /m)), section);
});

test('mergeUsageIntoMd: header CRLF + section LF preserves section byte-exact', t => {
  const header = '- 週間使用率: 69%\r\n- リセット日時: 2026-12-25 10:00:00 JST\r\n';
  const section = '## セクション\n内容\n';
  const input = header + section;
  const merged = mergeUsageIntoMd(input, value55);
  assert.equal(merged.slice(merged.search(/^## /m)), section);
});
