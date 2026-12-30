import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { captureFromScheduledTasks, maxSilenceGapMs, parseScheduledTasksCsv, renderReport } from './lib/no-ask-core.mjs';
import { probeDefault, runTick, shouldDeliverKimInbox } from './no-ask-watch.mjs';

const base = new Date('2026-12-11T21:15:00+09:00');
const emptyFolders = async () => [];
const emptyTasks = async () => [];
const testPc = '014';
process.env.ORGIAST_PC = testPc;

async function setup(item) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'no-ask-'));
  await fs.mkdir(path.join(root, 'promise-ledger'), { recursive: true });
  if (item) await fs.writeFile(path.join(root, 'promise-ledger', `${item.id}.json`), JSON.stringify(item));
  return root;
}

function item(overrides = {}) {
  return {
    id: 'ink', owner: testPc, title: 'インク購入', waiters: ['金さん'], urgent: false, state: 'running',
    createdAt: base.toISOString(), lastReportAt: base.toISOString(), deadline: '2026-12-12T12:00:00+09:00',
    deadlineSource: '購入依頼', primary: { kind: 'manual', ref: 'ink' }, primaryStatus: 'running', ...overrides,
  };
}

async function saved(root) {
  const names = (await fs.readdir(path.join(root, 'promise-ledger'))).filter(name => name.endsWith('.json'));
  return Promise.all(names.map(async name => JSON.parse(await fs.readFile(path.join(root, 'promise-ledger', name), 'utf8'))));
}

test('F1 本丸のエラー終了は同じtickで受け皿を1回だけ発動する', async () => {
  const root = await setup(item({ fallback: { kind: 'command', ref: 'retry' } }));
  let fires = 0; const reports = [];
  const options = { gbReports: root, pc: testPc, now: new Date('2026-12-12T00:10:00+09:00'), noCapture: true, listOrderFolders: emptyFolders, listScheduledTasks: emptyTasks, probe: async current => ({ primary: 'failed', primaryDetail: 'EXIT=1', fallback: current.fallback?.firedAt ? 'running' : 'not-fired' }), fire: async () => { fires += 1; return { pid: 123 }; }, deliver: async data => reports.push(data.action) };
  await runTick(options); await runTick({ ...options, now: new Date('2026-12-12T00:25:00+09:00') });
  assert.equal(fires, 1); assert.ok(reports.some(report => report.reason === 'state-change'));
});

test('F2 受け皿の未発動はlatestStartAtを過ぎたら発動して報告する', async () => {
  const root = await setup(item({ fallback: { kind: 'command', ref: 'retry', latestStartAt: '2026-12-11T22:00:00+09:00' } }));
  const actions = [];
  const result = await runTick({ gbReports: root, pc: testPc, now: new Date('2026-12-11T22:01:00+09:00'), noCapture: true, listScheduledTasks: emptyTasks, probe: async () => ({ primary: 'running', fallback: 'not-fired' }), fire: async (_, action) => { actions.push(action); return { pid: 1 }; }, deliver: async data => actions.push(data.action) });
  assert.equal(result.fired, 1); assert.ok(actions.some(action => action.reason === 'latest-start-passed')); assert.equal(result.reports, 1);
});

test('F3 台帳への未登録orderを自動登録しcaptured報告する', async () => {
  const root = await setup(); const reports = [];
  const result = await runTick({ gbReports: root, pc: testPc, now: base, listOrderFolders: async () => [{ name: 'order-014-ink', hasDone: false, exitCode: null, pidAlive: false, mtimeMs: base.getTime() }], listScheduledTasks: emptyTasks, probe: async () => ({ primary: 'unknown', fallback: 'not-fired' }), deliver: async data => reports.push(data.action) });
  assert.equal(result.captured, 1); assert.equal((await saved(root))[0].id, 'order:order-014-ink'); assert.equal(reports[0].reason, 'captured');
});

test('F4 台帳への未登録予約をneeds_actionで登録し、紐付きは登録しない', async () => {
  const task = { name: 'Orgiast014InkRakutenConfirm0900', scheduleType: '1 回のみ', nextRun: '2026-12-12T09:00:00+09:00', lastResult: '267011', lastRun: '' };
  assert.equal(captureFromScheduledTasks([task], [], base).length, 1);
  assert.equal(captureFromScheduledTasks([task], [task.name], base).length, 0);
  const root = await setup(); const reports = [];
  await runTick({ gbReports: root, pc: testPc, now: base, listOrderFolders: emptyFolders, listScheduledTasks: async () => [task], probe: async () => ({ primary: 'running', fallback: 'not-fired' }), deliver: async data => reports.push(data.action) });
  assert.equal(reports[0].reason, 'needs-action'); assert.equal((await saved(root))[0].state, 'needs_action');
});

test('F5 urgentの沈黙上限は61分で報告、30分では報告しない', async () => {
  const run = async minutes => {
    const root = await setup(item({ urgent: true }));
    return runTick({ gbReports: root, now: new Date(base.getTime() + minutes * 60_000), noCapture: true, listScheduledTasks: emptyTasks, probe: async () => ({ primary: 'running', fallback: 'not-fired' }), deliver: async () => {} });
  };
  assert.equal((await run(61)).reports, 1); assert.equal((await run(30)).reports, 0);
});

test('F6 DONEは完了報告1回、以後0件', async () => {
  const root = await setup(item()); let done = true;
  const options = { gbReports: root, now: base, noCapture: true, listScheduledTasks: emptyTasks, probe: async () => ({ primary: done ? 'done' : 'running', fallback: 'not-fired', evidence: 'DONE.txt' }), deliver: async () => {} };
  assert.equal((await runTick(options)).reports, 1); assert.equal((await runTick({ ...options, now: new Date(base.getTime() + 15 * 60_000) })).reports, 0);
});

test('F7 期限超過は【期限超過】で30分ごとに再報告する', async () => {
  const root = await setup(item({ deadline: '2026-12-11T20:00:00+09:00', lastReportAt: '2026-12-11T20:00:00+09:00' })); const reports = [];
  const options = { gbReports: root, now: base, noCapture: true, listScheduledTasks: emptyTasks, probe: async () => ({ primary: 'running', fallback: 'not-fired' }), deliver: async data => reports.push(data.action) };
  await runTick(options); await runTick({ ...options, now: new Date(base.getTime() + 29 * 60_000) }); await runTick({ ...options, now: new Date(base.getTime() + 30 * 60_000) });
  assert.equal(reports.length, 2); assert.ok(reports.every(report => report.text.startsWith('【期限超過】')));
});

test('F8 受け皿なしの本丸失敗はneeds-actionと要対応を報告する', async () => {
  const root = await setup(item()); const reports = [];
  await runTick({ gbReports: root, now: base, noCapture: true, listScheduledTasks: emptyTasks, probe: async () => ({ primary: 'failed', primaryDetail: 'EXIT=1', fallback: 'not-fired' }), deliver: async data => reports.push(data.action) });
  assert.equal(reports[0].reason, 'needs-action'); assert.match(reports[0].text, /次の手: 要対応/);
});

test('F9 インク事象再生は00:15以前発動し最長沈黙60分以下', async () => {
  const root = await setup(item({ urgent: true, fallback: { kind: 'command', ref: 'rakuten', latestStartAt: '2026-12-12T09:00:00+09:00' } }));
  const reportTimes = [base], fireTimes = [];
  for (let at = base.getTime(); at <= new Date('2026-12-12T08:27:00+09:00').getTime(); at += 15 * 60_000) {
    const now = new Date(at);
    await runTick({ gbReports: root, now, noCapture: true, listScheduledTasks: emptyTasks, probe: async current => ({ primary: at >= new Date('2026-12-12T00:10:00+09:00').getTime() ? 'failed' : 'running', fallback: current.fallback?.firedAt ? 'running' : 'not-fired' }), fire: async () => { fireTimes.push(now); return { pid: 9 }; }, deliver: async () => reportTimes.push(now) });
  }
  assert.ok(fireTimes[0] <= new Date('2026-12-12T00:15:00+09:00'));
  assert.ok(maxSilenceGapMs(reportTimes, base, new Date('2026-12-12T08:27:00+09:00')) <= 60 * 60_000);
});

test('F10 配送の一部失敗でも他配送と保存が続きtickは成功する', async () => {
  const root = await setup(item({ id: 'one', urgent: true, lastReportAt: new Date(base.getTime() - 61 * 60_000).toISOString() }));
  await fs.writeFile(path.join(root, 'promise-ledger', 'two.json'), JSON.stringify(item({ id: 'two', urgent: true, lastReportAt: new Date(base.getTime() - 61 * 60_000).toISOString() })));
  let deliveries = 0;
  const result = await runTick({ gbReports: root, now: base, noCapture: true, listScheduledTasks: emptyTasks, probe: async () => ({ primary: 'running', fallback: 'not-fired' }), deliver: async () => { deliveries += 1; if (deliveries === 1) throw new Error('outbox failed'); } });
  assert.equal(result.reports, 2); assert.equal(deliveries, 2); assert.ok((await saved(root)).every(savedItem => savedItem.lastReportReason === 'silence'));
});

test('parseScheduledTasksCsv 英語・日本語ヘッダ', () => {
  const english = '"TaskName","Schedule Type","Next Run Time","Last Result","Last Run Time"\r\n"OrgiastA","One Time Only","12/12/2026 09:00","267011","N/A"';
  const japanese = '"タスク名","スケジュールの種類","次回の実行時刻","前回の結果","前回の実行時刻"\r\n"OrgiastB","1 回のみ","2026/12/12 09:00","0","2026/12/11 09:00"';
  assert.deepEqual(parseScheduledTasksCsv(english)[0], { name: 'OrgiastA', scheduleType: 'One Time Only', nextRun: '12/12/2026 09:00', lastResult: '267011', lastRun: 'N/A' });
  assert.equal(parseScheduledTasksCsv(japanese)[0].name, 'OrgiastB');
});

test('R1 shared分離で走査はgbReports、台帳・outbox・statusはshared', async () => {
  const gbReports = await fs.mkdtemp(path.join(os.tmpdir(), 'no-ask-gb-'));
  const shared = await fs.mkdtemp(path.join(os.tmpdir(), 'no-ask-shared-'));
  let scanned;
  await runTick({ gbReports, shared, pc: testPc, now: base, listOrderFolders: async root => { scanned = root; return [{ name: 'order-014-r1', hasDone: false, exitCode: 1, pidAlive: false, mtimeMs: base.getTime() }]; }, listScheduledTasks: emptyTasks, probe: async () => ({ primary: 'failed', fallback: 'not-fired' }) });
  assert.equal(scanned, gbReports);
  assert.equal((await saved(shared)).length, 1);
  assert.ok((await fs.readdir(path.join(shared, 'push-outbox'))).length > 0);
  assert.ok((await fs.readFile(path.join(shared, 'no-ask-status-014.md'), 'utf8')).startsWith('# 未完の約束（014）'));
});

test('R2 他PCは無視し、owner無しinboxはhostUnowned指定時だけ取り込む', async () => {
  const root = await setup(item({ owner: '999' }));
  const inbox = path.join(root, 'promise-ledger', 'inbox'); await fs.mkdir(inbox, { recursive: true });
  await fs.writeFile(path.join(inbox, 'free.json'), JSON.stringify(item({ id: 'free', owner: undefined })));
  let probes = 0, fires = 0, deliveries = 0;
  const options = { gbReports: root, shared: root, pc: testPc, now: base, listOrderFolders: emptyFolders, listScheduledTasks: emptyTasks, probe: async () => { probes += 1; return { primary: 'failed', fallback: 'not-fired' }; }, fire: async () => { fires += 1; }, deliver: async () => { deliveries += 1; } };
  await runTick(options);
  assert.equal(probes, 0); assert.equal(fires, 0); assert.equal(deliveries, 0); assert.ok(await fs.stat(path.join(inbox, 'free.json')));
  await runTick({ ...options, hostUnowned: true });
  assert.ok((await saved(root)).some(savedItem => savedItem.id === 'free' && savedItem.owner === testPc));
});

test('R3 unlinked予約も完了ならdone報告1回で以後0件', async () => {
  const root = await setup(item({ unlinked: true, primary: { kind: 'schtask', ref: 'OrgiastOnce' } }));
  const options = { gbReports: root, pc: testPc, now: base, noCapture: true, listScheduledTasks: emptyTasks, probe: async () => ({ primary: 'done', fallback: 'not-fired', evidence: '前回の実行=12/12/2026 08:00 結果=0' }), deliver: async () => {} };
  assert.equal((await runTick(options)).reports, 1);
  assert.equal((await saved(root))[0].state, 'done');
  assert.equal((await runTick({ ...options, now: new Date(base.getTime() + 900000) })).reports, 0);
});

test('R4 schtaskの一回予約は前回成功・次回なしでdone、次回ありならrunning', async () => {
  const scheduled = { name: 'OrgiastOnce', lastRun: '12/12/2026 08:00', lastResult: '0x0', nextRun: 'N/A' };
  const target = item({ primary: { kind: 'schtask', ref: scheduled.name } });
  assert.equal((await probeDefault(target, { gbReports: '', scheduledTasks: [scheduled] })).primary, 'done');
  assert.equal((await probeDefault(target, { gbReports: '', scheduledTasks: [{ ...scheduled, nextRun: '12/13/2026 08:00' }] })).primary, 'running');
});

test('R5 報告文は日本語状態・日本時間で英語状態語を含まない', () => {
  const text = renderReport(item({ primaryStatus: 'running', fallback: { kind: 'command', ref: 'x' }, fallbackStatus: 'not-fired' }), 'state-change', base);
  assert.ok(text.startsWith('【先回り報告】')); assert.match(text, /状態: 実行中／受け皿:未発動/); assert.match(text, /12\/12 12:00/); assert.doesNotMatch(text, /running|failed|done|unknown|result_unknown|needs_action/);
});

test('R6 silenceはkim-inboxへ送らない', () => {
  assert.equal(shouldDeliverKimInbox({ kimInbox: true, action: { reason: 'silence' } }), false);
  assert.equal(shouldDeliverKimInbox({ kimInbox: true, action: { reason: 'state-change' } }), true);
});

test('R8 実機形式CSVはルート直下の一度だけ予約を正規化・重複排除して取り込む', () => {
  const header = '"ホスト名","タスク名","次回の実行時刻","状態","ログオン モード","前回の実行時刻","前回の結果","スケジュールの種類"';
  const task = '"014DELL","\\Orgiast014CheapAiAfter24h","2026/12/12 14:01:00","準備完了","対話型のみ","1999/11/30 0:00:00","267011","一度だけ"';
  const nested = '"014DELL","\\Microsoft\\Windows\\X","2026/12/12 15:00:00","準備完了","対話型のみ","1999/11/30 0:00:00","267011","一度だけ"';
  const parsed = parseScheduledTasksCsv([header, task, task, header, nested].join('\r\n'));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Orgiast014CheapAiAfter24h');
  assert.equal(parsed[0].scheduleType, '一度だけ');
  const captured = captureFromScheduledTasks(parsed, [], base);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].primary.ref, 'Orgiast014CheapAiAfter24h');
  assert.equal(captureFromScheduledTasks([{ ...parsed[0], nextRun: 'N/A' }], [], base)[0].deadline, null);
});

test('R9 dry-runは自動取り込み候補があってもsharedを作成・変更しない', async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'no-ask-r9-'));
  const shared = path.join(parent, 'missing-shared');
  const result = await runTick({
    gbReports: parent, shared, pc: testPc, now: base, dryRun: true,
    listOrderFolders: async () => [{ name: 'order-014-r9', hasDone: false, exitCode: 1, pidAlive: false, mtimeMs: base.getTime() }],
    listScheduledTasks: emptyTasks,
    probe: async () => ({ primary: 'failed', fallback: 'not-fired' }),
  });
  assert.equal(result.captured, 1);
  await assert.rejects(fs.stat(shared), { code: 'ENOENT' });
});
