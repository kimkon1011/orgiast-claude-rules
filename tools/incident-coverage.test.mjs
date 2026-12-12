import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseIncidentList, checkCoverage } from './lib/incident-coverage.mjs';
import { main } from './incident-coverage.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = fileURLToPath(new URL('./incident-coverage.mjs', import.meta.url));
const realCoverage = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'incident-coverage.json'), 'utf8'));

test('N. と N\\. を読み、重複と欠番を警告する', () => {
  const list = parseIncidentList('1. 2026-12-01、架空A：本文\n3\\. 2026-12-03、架空C: 本文\n3. 2026-12-03、架空C再掲：本文');
  assert.deepEqual(list, [
    { no: 1, date: '2026-12-01', title: '架空A' },
    { no: 3, date: '2026-12-03', title: '架空C' },
    { no: 3, date: '2026-12-03', title: '架空C再掲' },
  ]);
  assert.deepEqual(list.warnings, ['番号 3 が重複しています', '番号 2 が欠番です']);
});

test('covered/pending/overdue/uncovered/broken/orphan を判定する', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-coverage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'tools', 'fixtures', 'human-ask-incidents'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'recurrence-prevention'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tools', 'fixtures', 'human-ask-incidents', 'incidents.json'), JSON.stringify({ incidents: [{ id: 'F1' }] }));
  fs.writeFileSync(path.join(dir, 'recurrence-prevention', 'regression-test-list.md'), '## RT-1 架空\n');
  fs.writeFileSync(path.join(dir, 'exists.test.mjs'), '');
  const coverage = { graceHours: 24, entries: {
    1: { label: 'fixture', covers: [{ type: 'fixture', ids: ['F1'] }] },
    2: { label: 'pending', covers: [{ type: 'order', id: 'O2', due: '2026-12-14T00:00:00Z' }] },
    3: { label: 'overdue', covers: [{ type: 'order', id: 'O3', due: '2026-12-12T00:00:00Z' }] },
    6: { label: 'bad fixture', covers: [{ type: 'fixture', ids: ['missing'] }] },
    7: { label: 'bad test', covers: [{ type: 'test', path: 'missing.test.mjs' }] },
    8: { label: 'bad rt', covers: [{ type: 'rt', id: 'RT-404' }] },
    9: { label: 'orphan', covers: [{ type: 'test', path: 'exists.test.mjs' }] },
  } };
  const list = parseIncidentList([1, 2, 3, 4, 5, 6, 7, 8].map(n => `${n}. 2026-12-12、架空${n}：本文`).join('\n'));
  const result = checkCoverage({ list, coverage, repoRoot: dir, now: '2026-12-13T00:00:00Z', listModifiedTime: '2026-12-11T12:00:00Z' });
  assert.deepEqual(result.counts, { covered: 1, pending: 1, overdue: 3, uncovered: 0, broken: 3, orphan: 1 });
  assert.equal(result.ok, false);
  const fresh = checkCoverage({ list, coverage, repoRoot: dir, now: '2026-12-13T00:00:00Z', listModifiedTime: '2026-12-12T23:00:00Z' });
  assert.equal(fresh.counts.uncovered, 2);
});

test('実物の対応表は1..N連番で、fixture/test/RT参照がすべて解決する', () => {
  const keys = Object.keys(realCoverage.entries).map(Number);
  assert.deepEqual(keys, Array.from({ length: Math.max(...keys) }, (_, i) => i + 1));
  const list = parseIncidentList(keys.map(no => `${no}. 2026-12-12、架空${no}：本文`).join('\n'));
  const result = checkCoverage({ list, coverage: realCoverage, repoRoot: ROOT, now: '2026-12-12T22:00:00+09:00', listModifiedTime: '2026-12-12T21:00:00+09:00' });
  assert.equal(result.counts.broken, 0);
  assert.equal(result.counts.orphan, 0);
});

test('CLI --list は別cwdからstatusを書ける', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'list.md');
  const status = path.join(dir, 'status.md');
  fs.writeFileSync(input, Array.from({ length: 28 }, (_, i) => `${i + 1}. 2026-12-12、架空：本文`).join('\n'));
  execFileSync(process.execPath, [CLI, '--list', input, '--status-out', status], { cwd: os.tmpdir(), stdio: 'pipe' });
  assert.match(fs.readFileSync(status, 'utf8'), /\| 28 \|/);
});

test('Drive取得失敗は未計測を書いてexit 2', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-fail-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const status = path.join(dir, 'status.md');
  const code = await main(['--drive', '--status-out', status], { readDrive: async () => { throw new Error('架空の取得失敗'); } });
  assert.equal(code, 2);
  assert.match(fs.readFileSync(status, 'utf8'), /未計測（架空の取得失敗）/);
});

test('--inbox はoverdueだけを番号別dedupeキーで積む', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-inbox-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const status = path.join(dir, 'status.md');
  const added = [];
  const coverage = { source: { name: '架空' }, graceHours: 24, entries: {
    1: { label: '期限切れ', covers: [{ type: 'order', id: 'ORDER-1', due: '2026-12-12T00:00:00Z' }] },
    2: { label: '期限内', covers: [{ type: 'order', id: 'ORDER-2', due: '2026-12-14T00:00:00Z' }] },
  } };
  const code = await main(['--drive', '--inbox', '--status-out', status], {
    coverage, now: '2026-12-13T00:00:00Z', repoRoot: ROOT,
    readDrive: async () => ({ text: '1. 2026-12-12、架空1：本文\n2. 2026-12-12、架空2：本文\n3. 2026-12-12、架空3：本文', modifiedTime: '2026-12-13T00:00:00Z' }),
    addInbox: async (row, options) => added.push({ row, options }),
  });
  assert.equal(code, 1);
  assert.deepEqual(added.map(x => x.options.dedupeKey), ['incident-coverage:1']);
});
