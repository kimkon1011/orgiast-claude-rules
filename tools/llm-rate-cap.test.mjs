import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { capFor, takeSlot } from './lib/llm-rate-cap.mjs';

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
