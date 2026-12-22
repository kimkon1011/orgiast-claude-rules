import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseUsageMd, judge, invariantCheck, deduplicateAction, discoverDriveDesktopDir } from './lib/usage-board-core.mjs';

const now = Date.parse('2026-12-18T15:30:00Z');
const paths = { A: { ok: true, byPc: {} }, B: { ok: true, byPc: {} }, C: { ok: true, byPc: {} } };

test('v1を解析する', () => {
  const r = parseUsageMd('# cc-usage-standard v1\n- 週間全体: 9%（リセット 2026-12-25 10:00:00 JST）\n- 5時間枠: 12%（リセット 2026-12-19 01:40:00 JST）\n- 値の取得時刻: 2026-12-19 00:20:00 JST');
  assert.equal(r.weekPct, 9); assert.equal(r.fiveHourPct, 12); assert.equal(r.format, 'v1');
});

test('旧3行を解析する', () => {
  const r = parseUsageMd('- 週間使用率: 21%\n- リセット日時: 2026-12-25 10:00 JST\n- 取得時刻: 2026-12-19 00:20 JST');
  assert.equal(r.weekPct, 21); assert.equal(r.format, 'old');
});

test('代行記録を解析する', () => {
  const r = parseUsageMd('- 週間使用率: 7%\n- リセット日時: 2026-12-25 10:00 JST\n- 取得時刻: 2026/12/19 00:20（018 の心拍から 000 が代行記録）');
  assert.equal(r.result, 'proxy'); assert.equal(r.proxyFrom, '018'); assert.equal(r.proxyBy, '000');
});

test('失敗回を解析する', () => assert.equal(parseUsageMd('garbage').result, 'failed'));

test('当日値判定', () => assert.equal(judge('011', { weekPct: 4, weekResetAt: 'x', takenAt: '2026-12-19 00:20 JST' }, null, paths, { now }).status, '当日値'));
test('API失敗判定', () => {
  const r = judge('011', { lastBeatAt: '2026-12-18T15:20:00Z', usageApiFailed: '429', retryAfterUntil: '2026-12-18T15:40:00Z' }, null, paths, { now });
  assert.match(r.cause, /429/); assert.match(r.action, /Retry-After/); assert.equal(r.estimate, '2026-12-19 00:50 JST');
});
test('稼働中・未導入判定', () => assert.match(judge('011', { lastHeartbeatAt: '2026-12-18T15:20:00Z' }, null, paths, { now }).cause, /未導入/));
test('稼働中・値が古い判定', () => assert.match(judge('011', { lastBeatAt: '2026-12-18T15:20:00Z' }, null, paths, { now }).cause, /当日でない/));
test('毎時心拍は90分まで稼働中とみなし、見込みは次の:20の30分後', () => {
  const r = judge('011', { lastHeartbeatAt: '2026-12-18T14:20:00Z' }, null, paths, { now });
  assert.match(r.cause, /未導入/); assert.equal(r.estimate, '2026-12-19 01:50 JST');
});
test('停止疑い判定', () => {
  const r = judge('011', { lastHeartbeatAt: '2026-12-18T13:00:00Z' }, null, paths, { now });
  assert.match(r.cause, /停止疑い/); assert.equal(r.status, '復旧中'); assert.equal(r.estimate, '2026-12-19 01:00 JST');
});
test('報告経路故障判定', () => {
  const broken = { A: { ok: false, byPc: { a:{usageMd:null},b:{usageMd:null},c:{usageMd:null} } }, B: { byPc:{a:{usageMd:'x'},b:{usageMd:'x'},c:{usageMd:'x'}} }, C:{byPc:{}} };
  assert.match(judge('011', {}, null, broken, { now }).cause, /keyserve/);
});
test('相方の当日値を採用する', () => {
  const r = judge('018', { account: 'cr@orgiast.jp', lastKnownResetAt: '2026-12-25 10:00 JST（算出値）' }, { pc:'011', account: 'cr@orgiast.jp', weekPct:8, weekResetAt:'2026-12-25 10:00:00 JST', takenAt:'2026-12-19 00:20 JST' }, paths, { now });
  assert.equal(r.status, '当日値（相方 011）'); assert.match(r.source, /011/);
});
test('リセット時刻が違う相方は採らない（別の枠）', () => {
  const r = judge('004', { account: 'nishi@orgiast.jp', lastKnownResetAt: '2026-12-22 18:00:00 JST' }, { pc:'015', account: 'nishi@orgiast.jp', weekPct:24, weekResetAt:'2026-12-24 02:00:00 JST', takenAt:'2026-12-19 00:18 JST' }, paths, { now });
  assert.equal(r.status, '復旧中');
});
test('アカウントが違う相方は採らない', () => {
  const r = judge('018', { account: 'cr@orgiast.jp' }, { pc:'015', account: '未確認（015）', weekPct:24, weekResetAt:'2026-12-24 02:00:00 JST', takenAt:'2026-12-19 00:18 JST' }, paths, { now });
  assert.equal(r.status, '復旧中');
});
test('不変条件が空の原因行を拒否する', () => assert.throws(() => invariantCheck([{pc:'011',status:'復旧中'}]), /不変条件/));
test('不変条件は実時刻でない見込みを拒否する', () => assert.throws(() => invariantCheck([{pc:'011',status:'復旧中',cause:'x',action:'y',estimate:'依頼時刻＋30分'}]), /不変条件/));
test('不変条件は相方の当日値を通す', () => assert.equal(invariantCheck([{pc:'018',status:'当日値（相方 011）',weekPct:9,weekResetAt:'r',takenAt:'t'}]), true));
test('60分の重複抑止', () => {
  const state={actions:[]}; assert.equal(deduplicateAction('011','mail',state,{now}),true); assert.equal(deduplicateAction('011','mail',state,{now:now+59*60000}),false); assert.equal(deduplicateAction('011','mail',state,{now:now+61*60000}),true);
});
test('道Bを環境変数から一時ディレクトリで探索する', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'usage-board-')); const old=process.env.GBREPORTS_DESKTOP_DIR;
  try { process.env.GBREPORTS_DESKTOP_DIR=dir; assert.equal(discoverDriveDesktopDir(),dir); } finally { if(old===undefined) delete process.env.GBREPORTS_DESKTOP_DIR; else process.env.GBREPORTS_DESKTOP_DIR=old; }
});
test('ISO のリセット時刻（UTC）も JST に直して相方を判定する', () => {
  const r = judge('004', { account: 'nishi@orgiast.jp', lastKnownResetAt: '2026-12-22 18:00:00 JST' }, { pc:'019', account: 'nishi@orgiast.jp', weekPct:19, weekResetAt:'2026-12-22T09:00:00+00:00', takenAt:'2026-12-19 00:20 JST' }, paths, { now });
  assert.equal(r.status, '当日値（相方 019）');
});

test('あり得ない100%は「未確認」になり invariantCheck を通る', () => {
  const n = Date.parse('2026-12-22T10:10:00Z'); // 2026-12-22 19:10 JST
  const r = judge('011', { weekPct: 100, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST' }, null, paths, { now: n });
  assert.equal(r.status, '未確認');
  assert.equal(r.weekPct, 100); // 値は残す
  assert.ok(r.cause.includes('急増'));
  assert.equal(r.action, '値を人に伝えない・期限の根拠にしない。次回の取得で再判定');
  assert.equal(r.estimate, '2026-12-22 19:40 JST');
  assert.equal(r.source, '手元');
  assert.equal(r.takenAt, '2026-12-22 19:05:00 JST');
  assert.equal(r.weekResetAt, '2026-12-29 18:00:00 JST');
  invariantCheck([r]); // 不変条件を通す
});

test('旧形式の018・000は直近成功時刻、008は箇条書きなしの実測値を読む', t => {
  const parse = parseUsageMd;
  const failed = '- 取得時刻: 2026/12/23 06:29\n';
  const cached = failed + '- 週間使用率: 63%（直近成功値）\n';
  const reason = '- 理由: 最新の取得に失敗（取得できない）。直近成功値を表示（取得 2026-12-22 13:12:23 JST）';
  const pc018 = parse(cached + reason);
  assert.equal(pc018.weekPct, 63);
  assert.equal(pc018.takenAt, '2026-12-22 13:12:23 JST');
  assert.equal(parse(cached + '- 理由: 不明\n' + reason).takenAt, undefined);

  const pc000 = parse(failed + '- 週間使用率: 79%（直近成功値・2026-12-22 23:05:04 JST 取得）\n' + reason);
  assert.equal(pc000.weekPct, 79);
  assert.equal(pc000.takenAt, '2026-12-22 23:05:04 JST');

  const pc008 = parse('取得時刻: 2026/12/23 06:29\n週間使用率: 52%\nリセット日時: 2026/12/25 10:00\n理由: なし');
  assert.equal(pc008.weekPct, 52);
  assert.equal(pc008.takenAt, '2026/12/23 06:29');
  assert.equal(pc008.weekResetAt, '2026/12/25 10:00');

  const section = parse(failed + '## 使用量\n取得時刻: 2026/12/22 12:00\n週間使用率: 52%\n'
    + '## 履歴\n取得時刻: 2026/12/21 10:00\n文中の - 週間使用率: 90%\n| - 週間使用率: 91% |');
  assert.equal(section.weekPct, 52);
  assert.equal(section.takenAt, '2026/12/22 12:00');
});
