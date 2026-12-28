import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { enforceDailyCap, takeDailySlot } from './lib/llm-daily-cap.mjs';

const start = Date.parse('2026-12-24T23:59:59+09:00');
const day = 86400000;
const category = 'classification';
const key = job => JSON.stringify([category, job]);

function fixture(t, limit) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-cap-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'llm-daily-cap.json');
  const ledger = path.join(dir, 'ledger');
  const config = value => fs.writeFileSync(path.join(dir, 'llm-cap.local.json'), value);
  if (limit) config(JSON.stringify({ classification: limit }));
  const notices = [];
  const call = (job, now = start) => enforceDailyCap({
    home, category, meta: { job }, now, ledger, notify: (_, item) => notices.push(item),
  });
  return {
    call, config, notices, file,
    state: () => JSON.parse(fs.readFileSync(file, 'utf8')),
    rows: () => fs.readFileSync(ledger, 'utf8').trim().split('\n').map(line => JSON.parse(line)),
    slot: (job, cap = 1) => takeDailySlot({ home, category, job, cap, now: start }),
  };
}

test('未設定・対象外・無効な上限では従来のジョブ別枠だけを使う', async t => {
  const f = fixture(t);
  assert.deepEqual(f.slot('a'), { ok: true, used: 1, cap: 1 });
  assert.equal(f.slot('a').ok, false);
  for (const value of [{}, { perDay: 0 }, { perDay: -1 }, { perDay: '1' }]) {
    f.config(JSON.stringify({ classification: value }));
    await f.call('b');
  }
  assert.equal(f.state().rolling, undefined);
  assert.equal(f.state().counts[key('b')].used, 4);
});

test('ジョブをまたいで止め、日付変更後も拒否をまとめ、24時間で回復する', async t => {
  const f = fixture(t, { perDay: 2 });
  fs.writeFileSync(f.file, JSON.stringify({ classification: [start] }));
  await f.call('a');
  await f.call('b');
  for (const offset of [0, 1000, day - 1]) {
    await assert.rejects(f.call('a', start + offset), { exitCode: 75 });
  }
  assert.equal(f.rows().length, 1);
  assert.equal(f.notices.length, 1);
  const { status, capScope, cap, used } = f.rows()[0];
  assert.deepEqual([status, capScope, cap, used], ['daily_cap', 'total', 2, 2]);
  assert.deepEqual(f.state().blocked[key('a')], { since: start, count: 3 });
  assert.deepEqual(f.state().rolling.classification, [[start, 'a'], [start, 'b']]);
  await assert.rejects(f.call('b', start + 1000), { exitCode: 75 });
  assert.equal(f.notices.length, 2);
  await f.call('a', start + day);
  assert.deepEqual(f.state().rolling.classification, [[start + day, 'a']]);
  assert.deepEqual(f.state().classification, [start]);
});

test('予約外だけを先に止め、予約分も合計には含める', async t => {
  const f = fixture(t, { perDay: 3, reserved: { calls: 2, jobs: ['audit'] } });
  await f.call('audit');
  await f.call('bulk');
  await assert.rejects(f.call('bulk'), { exitCode: 75 });
  assert.equal(f.state().counts[key('bulk')].used, 1);
  assert.equal(f.rows()[0].cap, 1);
  await f.call('audit');
  await assert.rejects(f.call('audit'), { exitCode: 75 });
  assert.equal(f.state().rolling.classification.length, 3);
});

test('ジョブ別拒否は毎回記録し合計枠を消費しない', async t => {
  const f = fixture(t, { perDay: 201 });
  for (let i = 0; i < 200; i++) assert.ok(f.slot('a', 200).ok);
  for (let i = 0; i < 2; i++) await assert.rejects(f.call('a'), { exitCode: 75 });
  assert.deepEqual(f.rows().map(r => r.capScope), ['job', 'job']);
  assert.equal(f.notices.length, 1);
  await f.call('b');
  assert.equal(f.state().rolling.classification.length, 201);
});

test('壊れた設定は一行報告して従来どおり通す', t => {
  const f = fixture(t);
  f.config('{\n bad');
  const log = t.mock.method(console, 'error', () => {});
  assert.ok(f.slot('a').ok);
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(log.mock.calls[0].arguments.join(' '), /[\r\n]/);
});
