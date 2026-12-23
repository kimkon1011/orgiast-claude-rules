import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { modelLaneBlock, modelLaneState, noteModelOutcome } from './llm-model-health.mjs';

const now = Date.parse('2026-12-17T10:32:00Z');
const model = { provider: 'glm', model: 'glm-5.3' };
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'model-health-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('429 連続5回で z.ai の UTC+8 の解除時刻まで停止し、1行だけ記録する', t => {
  const dir = fixture(t);
  const reason = 'Weekly/Monthly Limit Exhausted. Your limit will reset at 2026-12-17 19:53:29' + ' '.repeat(200);
  const fail = time => noteModelOutcome(dir, model, { status: 'http_429', category: 'classification', reason, now: time });
  for (let i = 0; i < 4; i++) fail(now);
  assert.equal(modelLaneBlock(dir, model, now), '');
  fail(now);
  const until = Date.parse('2026-12-17T11:53:29Z');
  assert.equal(modelLaneBlock(dir, model, until - 1), 'quota_wait');
  assert.equal(modelLaneState(dir, model).reason, 'auto_stop_consecutive_failures');
  assert.equal(modelLaneBlock(dir, model, until), '');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'lane-auto-stop.jsonl'), 'utf8')), {
    t: new Date(now).toISOString(), key: 'glm/glm-5.3', category: 'classification',
    streak: 5, lastStatus: 'http_429', lastReason: reason.slice(0, 200), until,
  });
  fail(until);
  assert.equal(modelLaneState(dir, model).streak, 1);
});

test('ok でリセットし、混在する失敗も数える', t => {
  const dir = fixture(t);
  const note = status => noteModelOutcome(dir, model, { status, now });
  note('http_429');
  note('ok');
  assert.equal(modelLaneState(dir, model).streak, 0);
  for (const status of ['http_400', 'timeout', 'http_429', 'unusable', 'http_503']) note(status);
  assert.equal(modelLaneState(dir, model).until, now + 6 * 3600000);
});

test('network を10回記録しても quota_wait にならず、従来の failures は加算する', t => {
  const dir = fixture(t);
  for (let i = 0; i < 10; i++) {
    noteModelOutcome(dir, model, { status: 'network', now });
    assert.notEqual(modelLaneBlock(dir, model, now), 'quota_wait');
  }
  const state = modelLaneState(dir, model);
  assert.equal(state.streak, 0);
  assert.equal(state.failures, 10);
  assert.equal(state.hardFailures, 0);
  assert.equal(state.status, 'suspended');
});

test('429 が4回続いた後の network では停止せず、次の429で停止する', t => {
  const dir = fixture(t);
  const note = status => noteModelOutcome(dir, model, { status, now });
  for (let i = 0; i < 4; i++) note('http_429');
  note('network');
  assert.equal(modelLaneBlock(dir, model, now), '');
  assert.equal(modelLaneState(dir, model).streak, 4);
  note('http_429');
  assert.equal(modelLaneBlock(dir, model, now), 'quota_wait');
  assert.equal(modelLaneState(dir, model).streak, 5);
});

test('個別閾値・既定時間、過去のreset、Groqの待機時間を反映する', t => {
  for (const [reason, hours] of [['unknown', 3], ['reset at 2026-12-16 12:00:00', 1], ['try again in 2h30m', 2.5]]) {
    const dir = fixture(t);
    noteModelOutcome(dir, model, { status: 'http_429', now, reason, stopAfter: 1, defaultHours: 3 });
    assert.equal(modelLaneState(dir, model).until, now + hours * 3600000);
  }
});
