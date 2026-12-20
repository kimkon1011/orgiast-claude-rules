import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { dailySummary } from './cc-model-usage-daily.mjs';

function tempFile(t, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'model-usage-bom-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'model-usage.jsonl');
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

test('dailySummary counts BOM-prefixed JSONL', (t) => {
  const file = tempFile(t, '\uFEFF{"ts":"2026-12-20T00:00:00.000Z","model":"opus","reason":"long enough reason"}\n');
  const summary = dailySummary(file);
  assert.equal(summary.total, 1);
  assert.equal(summary.badLines, 0);
});

test('dailySummary reports a broken unescaped Windows path', (t) => {
  const file = tempFile(t, '{"ts":"2026-12-20T00:00:00.000Z","pc":"018","model":"opus","reason":"order-poll-018","case":"C:\\Users\\kimko\\case"}\n');
  const summary = dailySummary(file);
  assert.equal(summary.total, 0);
  assert.equal(summary.badLines, 1);
  assert.equal(summary.badSamples[0].line, 1);
  assert.match(summary.badSamples[0].error, /JSON|escape|position/i);
});

test('repair CLI fixes BOM and legacy Windows paths into valid JSONL', (t) => {
  const file = tempFile(t,
    '\uFEFF{"ts":"2026-12-20T00:00:00.000Z","pc":"018","model":"opus","reason":"order-poll-018","case":"C:\\Users\\kimko\\case"}\n' +
    '{"ts":"2026-12-20T01:00:00.000Z","pc":"018","model":"haiku","reason":"routine","case":"C:\\Users\\kimko\\other"}\n');
  const script = path.join(import.meta.dirname, 'fix-model-usage-jsonl.mjs');
  execFileSync(process.execPath, [script, '--apply', '--file', file], { encoding: 'utf8' });

  const bytes = fs.readFileSync(file);
  assert.notDeepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const rows = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].case, 'C:\\Users\\kimko\\case');
  assert.equal(dailySummary(file).total, 2);
});
