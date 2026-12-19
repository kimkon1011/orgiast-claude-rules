import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { dailySummary } from './cc-model-usage-daily.mjs';

function fixture(t, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'model-usage-bom-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'model-usage.jsonl');
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

test('dailySummary counts BOM-prefixed JSONL', (t) => {
  const file = fixture(t, `\uFEFF${JSON.stringify({ ts: '2026-12-20T00:00:00Z', model: 'opus', reason: 'long enough reason' })}\n`);
  const result = dailySummary(file);
  assert.equal(result.total, 1);
  assert.deepEqual(result.byModel, { opus: 1 });
  assert.equal(result.badLines, 0);
});

test('dailySummary reports malformed backslash lines', (t) => {
  const file = fixture(t, '{"ts":"2026-12-20T00:00:00Z","pc":"018","model":"sonnet","reason":"default-cheap","case":"C:\\Users\\kimko\\case"}\n');
  const result = dailySummary(file);
  assert.equal(result.total, 0);
  assert.equal(result.badLines, 1);
  assert.equal(result.badSamples[0].line, 1);
  assert.match(result.badSamples[0].error, /JSON|escape|position/i);
});

test('fix CLI repairs BOM and legacy Windows path lines', (t) => {
  const file = fixture(t, '\uFEFF{"ts":"2026-12-20T00:00:00Z","pc":"018","model":"sonnet","reason":"日本語 reason","case":"C:\\Users\\kimko\\案件"}\n');
  const cli = path.join(import.meta.dirname, 'fix-model-usage-jsonl.mjs');
  const dryRun = JSON.parse(execFileSync(process.execPath, [cli, '--file', file], { encoding: 'utf8' }));
  assert.equal(dryRun.mode, 'dry-run');
  assert.equal(dryRun.repaired, 1);
  execFileSync(process.execPath, [cli, '--apply', '--file', file]);
  const bytes = fs.readFileSync(file);
  assert.notDeepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const rows = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(rows[0].case, 'C:\\Users\\kimko\\案件');
});
