import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkFuwa, enqueueFuwa, waitForFuwa } from './fuwa-lane.mjs';

test('checkFuwa reuses the request and reads one result without waiting', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fuwa-check-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'queue');
  const options = { home, dir, category: 'jp_reply_draft', job: 'test', prompt: '返信', now: 1000 };
  assert.equal(checkFuwa(options), null);
  const request = enqueueFuwa(options);
  assert.equal(checkFuwa(options), null);
  assert.equal(fs.readFileSync(path.join(dir, 'requests-000.jsonl'), 'utf8').trim().split('\n').length, 1);
  fs.writeFileSync(request.results, 'broken\n' + JSON.stringify({ id: 'other', result: '違う' }) + '\n' +
    JSON.stringify({ id: request.id, error: 'failed', result: '無効' }) + '\n');
  assert.equal(checkFuwa(options), null);
  fs.appendFileSync(request.results, JSON.stringify({ id: request.id, result: { reply: '回答' } }) + '\n');
  assert.equal(checkFuwa(options), '{"reply":"回答"}');
});

test('waitForFuwa still polls and enforces its deadline', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fuwa-wait-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const options = { home, dir: path.join(home, 'queue'), category: 'extraction', job: 'test', prompt: 'read', deadlineMs: 30 };
  let now = 1000, sleeps = 0;
  const request = enqueueFuwa({ ...options, now });
  assert.equal(await waitForFuwa({ ...options, now: () => now, sleepImpl: async ms => {
    now += ms; sleeps++;
    fs.writeFileSync(request.results, JSON.stringify({ id: request.id, t: new Date(now).toISOString(), result: '抽出' }));
  } }), '抽出');
  assert.equal(sleeps, 1);
  assert.equal(await waitForFuwa({ ...options, prompt: 'timeout', now: () => now,
    sleepImpl: async ms => { now += ms; } }), null);
});
