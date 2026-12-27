import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeFileDurableSync, writeJsonDurableSync } from './durable-write.mjs';
import { readJson } from './stuck-dialog-state.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durable-write-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'state.json');
}

test('JSON replacement preserves UTF-8, indentation and final newline without tmp files', t => {
  const file = fixture(t);
  writeFileDurableSync(file, 'old');
  writeJsonDurableSync(file, { text: '停電' }, { space: 2, mode: 0o600 });
  assert.equal(fs.readFileSync(file, 'utf8'), '{\n  "text": "停電"\n}\n');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['state.json']);
});

test('fsync failure preserves original and removes tmp', t => {
  const file = fixture(t);
  fs.writeFileSync(file, 'old');
  t.mock.method(fs, 'fsyncSync', () => { throw new Error('flush failed'); });
  assert.throws(() => writeFileDurableSync(file, 'new'), /flush failed/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['state.json']);
});

test('Windows does not retry EACCES (permission errors are persistent)', t => {
  const file = fixture(t);
  let calls = 0;
  t.mock.method(fs, 'renameSync', () => { calls++; throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); });
  assert.throws(() => writeFileDurableSync(file, 'ok', { platform: 'win32' }), { code: 'EACCES' });
  assert.equal(calls, 1);
});

for (const code of ['EPERM', 'EBUSY']) {
  test(`Windows retries two transient ${code} rename failures`, t => {
    const file = fixture(t);
    const rename = fs.renameSync;
    let calls = 0;
    t.mock.method(fs, 'renameSync', (from, to) => {
      if (++calls <= 2) throw Object.assign(new Error(code), { code });
      rename(from, to);
    });
    writeFileDurableSync(file, 'ok', { platform: 'win32' });
    assert.equal(calls, 3);
    assert.equal(fs.readFileSync(file, 'utf8'), 'ok');
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['state.json']);
  });
}

test('stuck-dialog preserves NUL and whitespace bytes in a backup and returns fallback', t => {
  const file = fixture(t);
  const text = '\0 \r\n\0\t';
  fs.writeFileSync(file, text);
  const log = t.mock.method(console, 'error', () => {});
  const fallback = {};
  assert.equal(readJson(file, fallback), fallback);
  const files = fs.readdirSync(path.dirname(file));
  assert.equal(files.length, 1);
  assert.match(files[0], /^state\.json\.corrupt-\d{8}T\d{9}Z$/);
  assert.equal(fs.readFileSync(path.join(path.dirname(file), files[0]), 'utf8'), text);
  assert.equal(log.mock.callCount(), 1);
});

test('stuck-dialog still throws on malformed JSON', t => {
  const file = fixture(t);
  fs.writeFileSync(file, '{\0');
  assert.throws(() => readJson(file), SyntaxError);
  assert.equal(fs.readFileSync(file, 'utf8'), '{\0');
});
