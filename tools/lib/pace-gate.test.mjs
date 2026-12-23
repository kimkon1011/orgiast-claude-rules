import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readPaceHold, shouldSkipForPace } from './pace-gate.mjs';

const HOLD_FILE = 'claude-pace-hold.json';

function makeHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pace-gate-'));
}

function writeHold(home, data) {
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, HOLD_FILE), JSON.stringify(data));
}

test('hold ファイルが無い → hold:false, reason:no-hold-file', () => {
  const home = makeHome();
  const r = readPaceHold({ home });
  assert.equal(r.hold, false);
  assert.equal(r.reason, 'no-hold-file');
});

test('hold が true で until が未来 → hold:true', () => {
  const home = makeHome();
  const future = new Date(Date.now() + 3600_000).toISOString();
  writeHold(home, { hold: true, until: future, status: 'ahead', reason: '超出' });
  const r = readPaceHold({ home });
  assert.equal(r.hold, true);
  assert.equal(r.until, future);
  assert.equal(r.status, 'ahead');
  assert.equal(r.reason, '超出');
});

test('hold が true だが until が過去 → hold:false, reason:expired', () => {
  const home = makeHome();
  writeHold(home, { hold: true, until: new Date(Date.now() - 3600_000).toISOString(), status: 'stopped' });
  const r = readPaceHold({ home });
  assert.equal(r.hold, false);
  assert.equal(r.reason, 'expired');
});

test('hold が false と書かれている → hold:false, reason:not-held', () => {
  const home = makeHome();
  writeHold(home, { hold: false });
  const r = readPaceHold({ home });
  assert.equal(r.hold, false);
  assert.equal(r.reason, 'not-held');
});

test('壊れた JSON → hold:false（fail-open）', () => {
  const home = makeHome();
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, HOLD_FILE), 'not-json{broken');
  const r = readPaceHold({ home });
  assert.equal(r.hold, false);
  assert.equal(r.reason, 'no-hold-file');
});

test('until が空文字 → hold:false', () => {
  const home = makeHome();
  writeHold(home, { hold: true, until: '' });
  const r = readPaceHold({ home });
  assert.equal(r.hold, false);
});

test('shouldSkipForPace: ファイル無し → skip:false', () => {
  const home = makeHome();
  const r = shouldSkipForPace({ home, job: 'test-job' });
  assert.equal(r.skip, false);
});

test('shouldSkipForPace: hold 中 → skip:true + JSONL に記録', () => {
  const home = makeHome();
  const future = new Date(Date.now() + 3600_000).toISOString();
  writeHold(home, { hold: true, until: future, status: 'ahead', reason: '超出' });
  const r = shouldSkipForPace({ home, job: 'test-job', detail: 'test-detail' });
  assert.equal(r.skip, true);
  assert.equal(r.why, 'pace-hold');
  assert.equal(r.until, future);
  assert.equal(r.status, 'ahead');

  // JSONL に1行書かれている
  const skipLog = path.join(home, '.claude', 'pace-gate-skips.jsonl');
  assert.equal(fs.existsSync(skipLog), true);
  const lines = fs.readFileSync(skipLog, 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.job, 'test-job');
  assert.equal(entry.detail, 'test-detail');
  assert.equal(entry.status, 'ahead');
  assert.equal(entry.until, future);
});

test('shouldSkipForPace: hold 中でも urgent → skip:false', () => {
  const home = makeHome();
  const future = new Date(Date.now() + 3600_000).toISOString();
  writeHold(home, { hold: true, until: future, status: 'stopped' });
  const r = shouldSkipForPace({ home, job: 'urgent-job', urgent: true });
  assert.equal(r.skip, false);
  assert.equal(r.why, 'urgent-bypass');
});

test('shouldSkipForPace: hold 期限切れ → skip:false', () => {
  const home = makeHome();
  writeHold(home, { hold: true, until: new Date(Date.now() - 3600_000).toISOString() });
  const r = shouldSkipForPace({ home, job: 'expired-job' });
  assert.equal(r.skip, false);
});
