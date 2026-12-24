import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, syncCalendar, runInboxBatch, watchRuntime } from '../tools/deadline-watch.mjs';
import { DEFAULT_CONFIG, HEADERS, serializeRow, createLedger } from '../tools/deadline-ledger.mjs';
import { batchDeadlineOps, listItems } from '../tools/kim-inbox.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const config = { ...DEFAULT_CONFIG, sheetId: 'mock', vehicleSheetId: '', calendar: { enabled: false } };
const row = id => ({ id, title: 'test', kind: 'その他', assignee: 'kim', status: '未完了', due: '2026-11-27' });
const homeFor = t => { const home = fs.mkdtempSync(path.join(os.tmpdir(), 'deadline-batch-test-')); t.after(() => fs.rmSync(home, { recursive: true, force: true })); return home; };
test('production path: one Sheets read/write and one inbox batch; failed delivery remains retryable', async t => {
  const reads = [], writes = [], batches = [];
  const code = await main(['--now', '2026-11-27'], {
    home: homeFor(t), config, skipSeatCheck: true, stdout: () => {}, stderr: () => {}, heartbeat: async () => {},
    request: async () => assert.fail('unexpected HTTP'), readInbox: async () => [],
    ledger: createLedger({ config, sheets: { get: async (...args) => { reads.push(args); return [HEADERS, ...['D-1','D-2'].map(id => serializeRow(row(id)))]; },
      batchUpdate: async (...args) => writes.push(args) } }),
    inboxBatch: async actions => { batches.push(actions); return [{ ...actions[0], ok: true }, { ...actions[1], ok: false, error: '台帳が使用中です' }]; },
  });
  assert.equal(code, 1);
  assert.equal(reads.length, 1); assert.equal(writes.length, 1); assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2);
  const cells = writes[0][1];
  assert.equal(cells.length, 4);
  assert.ok(cells.some(x => x.range.endsWith('N2')));
  assert.ok(!cells.some(x => x.range.endsWith('N3')));
});
test('batch retries a busy lock with backoff and reports exhausted waits per item', t => {
  const home = homeFor(t);
  const lock = path.join(home, '.claude', 'kim-inbox', 'info-aggregation.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, String(process.pid));
  const ops = [{ type: 'add', key: 'D-1', text: 'first', markNotified: true }];
  const [failed] = batchDeadlineOps(home, ops, { waitMs: 0 });
  assert.equal(failed.ok, false);
  assert.equal(failed.markNotified, false);
  assert.match(failed.error, /使用中/);
  const waits = [];
  t.mock.method(Atomics, 'wait', (_view, _index, _value, ms) => {
    waits.push(ms);
    if (waits.length === 3) fs.unlinkSync(lock);
    if (waits.length > 3) throw Error('unexpected retry');
  });
  assert.equal(batchDeadlineOps(home, ops, { waitMs: 1000 })[0].ok, true);
  assert.deepEqual(waits, [10, 20, 40]);
  assert.equal(batchDeadlineOps(home, [{ key: 'invalid key' }])[0].ok, false);
  assert.equal(waits.length, 3);
});
test('local batch adds, updates and closes without duplicate records', t => {
  const home = homeFor(t);
  const results = batchDeadlineOps(home, [{key:'D-1',text:'first'}, {key:'D-1',text:'second'}, {key:'D-2',text:'other'}, {key:'D-2',close:true}]);
  assert.ok(results.every(r => r.ok));
  const items = listItems(home);
  assert.equal(items.length, 2);
  assert.equal(items.find(i => i.key === 'D-1').text, 'second');
  assert.equal(items.find(i => i.key === 'D-2').status, 'seen');
});
test('watchdog flushes queued cells with independent bounded signal', async t => {
  const writes = [];
  const code = await main(['--now','2026-11-27'], {
    home: homeFor(t), config, skipSeatCheck: true, stdout: () => {}, stderr: () => {}, heartbeat: async () => {},
    timeouts: { totalMs: 150, httpMs: 1000, inboxMs: 1000 },
    request: async () => assert.fail('unexpected HTTP'), readInbox: async () => [],
    sheets: { get: async () => [HEADERS, serializeRow(row('D-1'))], batchUpdate: async (...args) => writes.push(args) },
    inboxBatch: async () => new Promise(() => {}),
  });
  assert.equal(code, 2); assert.equal(writes.length, 1);
  assert.deepEqual(writes[0][1].map(x => x.range), ["'期限台帳'!F2"]);
});
test('unchanged calendar event uses a single GET after reconciliation', async () => {
  const cfg = { ...config, calendar: { enabled: true } }, state = {};
  const r = { ...row('D-1'), company: 'テスト会社', assignee: 'Claude' };
  let event, calls = [];
  const request = async (url, options) => {
    calls.push([url, options.method]);
    if (options.method === 'POST') { event = options.body; return event; }
    if (url.includes('?')) return { items: event ? [event] : [] };
    return event;
  };
  await syncCalendar(r, { config: cfg, state, request });
  assert.ok(event); calls = [];
  await syncCalendar({ ...r, remainingDays: 0 }, { config: cfg, state, request });
  assert.equal(calls.length, 1); assert.equal(calls[0][1], undefined);
});

test('worker receives all actions in one child invocation', async t => {
  const home = homeFor(t);
  let calls = 0;
  const result = await runInboxBatch([
    { type: 'add', key: 'D-1', text: 'first', due: '2026-11-27', remainingDays: 0 },
    { type: 'close', key: 'D-2' },
  ], { home, execImpl: (...args) => { calls++; return promisify(execFile)(...args); } });
  assert.equal(calls, 1);
  assert.deepEqual(result.map(({ key, ok }) => [key, ok]), [['D-1', true], ['D-2', true]]);
  assert.equal(listItems(home).filter(i => i.kind === 'deadline').length, 1);
});

test('a stalled final write is cancelled within the HTTP budget', { timeout: 3000 }, async t => {
  const runtime = watchRuntime(homeFor(t), { totalMs: 10, httpMs: 50, logging: false, stderr: () => {} });
  t.after(runtime.finish);
  await new Promise(resolve => runtime.signal.addEventListener('abort', resolve, { once: true }));
  let writeSignal;
  await assert.rejects(runtime.finalFlush(() => {
    writeSignal = runtime.currentSignal();
    assert.equal(writeSignal.aborted, false);
    return new Promise(() => {});
  }), { code: 'DEADLINE_TIMEOUT' });
  assert.equal(writeSignal.aborted, true);
  assert.equal(runtime.currentSignal(), runtime.signal);
});
