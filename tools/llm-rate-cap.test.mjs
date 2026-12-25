import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { capFor, dailyCapFor, takeDailySlot, takeSlot, takeRunSlot, runCapFor, runKeyFrom } from './lib/llm-rate-cap.mjs';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rate-cap-')), 'cap.json');

test('classification の既定上限は 150/h、他 category は無制限', () => {
  assert.equal(capFor('classification', {}), 150);
  assert.equal(capFor('extraction', {}), 0);
});

test('env で上限を変更でき、0 で無効化できる', () => {
  assert.equal(capFor('classification', { ORGIAST_LLM_CAP_CLASSIFICATION_PER_HOUR: '5' }), 5);
  assert.equal(capFor('classification', { ORGIAST_LLM_CAP_CLASSIFICATION_PER_HOUR: '0' }), 0);
});

test('上限到達で拒否し、1時間経過後は再び許可する', () => {
  const file = tmp(), env = { ORGIAST_LLM_CAP_CLASSIFICATION_PER_HOUR: '2' }, t0 = 1_000_000;
  assert.equal(takeSlot({ category: 'classification', file, now: t0, env }).ok, true);
  assert.equal(takeSlot({ category: 'classification', file, now: t0 + 1, env }).ok, true);
  const r = takeSlot({ category: 'classification', file, now: t0 + 2, env });
  assert.equal(r.ok, false); assert.equal(r.used, 2);
  assert.equal(takeSlot({ category: 'classification', file, now: t0 + 3_600_001, env }).ok, true);
});

test('category 未指定・上限なしは state を書かず許可', () => {
  const file = tmp();
  assert.equal(takeSlot({ category: '', file, env: {} }).ok, true);
  assert.equal(takeSlot({ category: 'extraction', file, env: {} }).ok, true);
  assert.equal(fs.existsSync(file), false);
});

test('classification の1日上限は既定800件で、env変更と0による無効化ができる', () => {
  assert.equal(dailyCapFor('classification', {}), 800);
  assert.equal(dailyCapFor('extraction', {}), 0);
  assert.equal(dailyCapFor('classification', { ORGIAST_LLM_CAP_CLASSIFICATION_PER_DAY: '5' }), 5);
  assert.equal(dailyCapFor('classification', { ORGIAST_LLM_CAP_CLASSIFICATION_PER_DAY: '0' }), 0);
});

test('1日上限は到達時に拒否し、exempt は上限を越えて記録し、24時間後に回復する', () => {
  const file = tmp(), env = { ORGIAST_LLM_CAP_CLASSIFICATION_PER_DAY: '2' }, t0 = 1_000_000;
  assert.equal(takeDailySlot({ category: 'classification', file, now: t0, env }).used, 1);
  assert.equal(takeDailySlot({ category: 'classification', file, now: t0 + 1, env }).used, 2);
  assert.deepEqual(takeDailySlot({ category: 'classification', file, now: t0 + 2, env }), { ok: false, cap: 2, used: 2 });
  assert.equal(takeDailySlot({ category: 'classification', file, now: t0 + 3, env, exempt: true }).used, 3);
  assert.equal(takeDailySlot({ category: 'classification', file, now: t0 + 24 * 3_600_000 + 1, env }).ok, true);
});

test('1日上限0は state を書かず許可する', () => {
  const file = tmp();
  assert.equal(takeDailySlot({ category: 'classification', file, env: { ORGIAST_LLM_CAP_CLASSIFICATION_PER_DAY: '0' } }).ok, true);
  assert.equal(fs.existsSync(file), false);
});

test('1実行あたりの上限: 既定20回、nightly-batch は200回、env で変更・0で無効', () => {
  assert.equal(runCapFor('fleet-mail', {}), 20);
  assert.equal(runCapFor('nightly-batch', {}), 200);
  assert.equal(runCapFor('nightly-batch:extra', {}), 200);
  assert.equal(runCapFor('fleet-mail', { ORGIAST_LLM_RUN_CAP: '5' }), 5);
  assert.equal(runCapFor('fleet-mail', { ORGIAST_LLM_RUN_CAP: '0' }), 0);
});

test('実行の識別子: ORGIAST_JOB_RUN 優先、ORGIAST_JOB は親プロセス単位、どちらも無い対話は対象外', () => {
  assert.equal(runKeyFrom({ ORGIAST_JOB_RUN: 'fleet-mail:1:2', ORGIAST_JOB: 'fleet-mail' }, 9), 'fleet-mail:1:2');
  assert.equal(runKeyFrom({ ORGIAST_JOB: 'fleet-mail' }, 9), 'fleet-mail:ppid:9');
  assert.equal(runKeyFrom({}, 9), '');
});

test('1実行の上限到達で拒否し、到達の記録は1回だけ、別の実行は数え直す、古い実行は捨てる', () => {
  const file = tmp(), env = { ORGIAST_LLM_RUN_CAP: '2' }, t0 = 1_000_000;
  assert.equal(takeRunSlot({ run: 'r1', job: 'x', file, now: t0, env }).ok, true);
  assert.equal(takeRunSlot({ run: 'r1', job: 'x', file, now: t0, env }).ok, true);
  const capped = takeRunSlot({ run: 'r1', job: 'x', file, now: t0, env });
  assert.equal(capped.ok, false); assert.equal(capped.first, true);
  assert.equal(takeRunSlot({ run: 'r1', job: 'x', file, now: t0, env }).first, false);
  assert.equal(takeRunSlot({ run: 'r2', job: 'x', file, now: t0, env }).ok, true);
  takeRunSlot({ run: 'r3', job: 'x', file, now: t0 + 7 * 3_600_000, env });
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))), ['r3']);
  assert.equal(takeRunSlot({ run: '', job: 'x', file, env }).ok, true);
});
