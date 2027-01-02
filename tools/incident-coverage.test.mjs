import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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

test('実物の対応表は別案件29〜31と未登録34/37〜39/41/46〜49/51〜104を除いて連番で、fixture/test/RT参照がすべて解決する', () => {
  const keys = Object.keys(realCoverage.entries).map(Number);
  // 46〜49 は K-050 の対象外で未登録。参照の解決は全登録番号を検査する。
  // 51〜104 は未登録のまま105を登録した（2026-12-27）。登録したらここから外す。
  // 106 は再発防止（014）の実物を確かめられないまま109を登録した（2027-01-02）。登録したらここから外す。
  const excluded = new Set([29, 30, 31, 34, 37, 38, 39, 41, 46, 47, 48, 49, ...Array.from({ length: 54 }, (_, i) => i + 51), 106]);
  assert.deepEqual(keys.filter(no => !excluded.has(no)), Array.from({ length: Math.max(...keys) }, (_, i) => i + 1).filter(no => !excluded.has(no)));
  assert.deepEqual(realCoverage.entries['32'].covers, [
    { type: 'test', path: 'tools/confidential-attachment.test.mjs' },
    { type: 'test', path: 'tools/confidential-attachment-watch.test.mjs' },
    { type: 'test', path: 'tools/gmail-draft.test.mjs' },
  ]);
  const list = parseIncidentList(keys.map(no => `${no}. 2026-12-12、架空${no}：本文`).join('\n'));
  const result = checkCoverage({ list, coverage: realCoverage, repoRoot: ROOT, now: '2026-12-12T22:00:00+09:00', listModifiedTime: '2026-12-12T21:00:00+09:00' });
  assert.equal(result.counts.broken, 0);
  assert.equal(result.counts.orphan, 0);
  assert.ok(realCoverage.entries['50'].covers.some(row => row.type === 'test' && row.path === 'tools/original-text-check.test.mjs'));
  assert.ok(realCoverage.entries['50'].covers.some(row => row.type === 'rt' && row.id === 'RT-36'));
});

test('事故23は実装待ちではなくI23全7文・実テスト・RT-26でcoveredになる', () => {
  const covers = realCoverage.entries['23'].covers;
  assert.ok(!covers.some(item => item.type === 'order'));
  assert.deepEqual(covers.find(item => item.type === 'fixture').ids, ['I23', 'I23b', 'I23c', 'I23n', 'I23n2', 'I23n3', 'I23n4']);
  for (const file of ['tools/ai-ask-interceptor.test.mjs', 'tools/human-ask-ticket.test.mjs', 'tools/incident-coverage.test.mjs']) {
    assert.ok(covers.some(item => item.type === 'test' && item.path === file));
  }
  assert.ok(covers.some(item => item.type === 'rt' && item.id === 'RT-26'));
  const list = parseIncidentList('23. 2026-12-12、人への委任の再発：本文');
  const result = checkCoverage({ list, coverage: { ...realCoverage, entries: { 23: realCoverage.entries['23'] } }, repoRoot: ROOT, now: '2026-12-14T00:00:00Z' });
  assert.equal(result.counts.covered, 1);
  assert.equal(result.counts.pending, 0);
  assert.equal(result.counts.broken, 0);
});

test('CLI --list は別cwdからstatusを書ける', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'list.md');
  const status = path.join(dir, 'status.md');
  const last = Math.max(...Object.keys(realCoverage.entries).map(Number));
  fs.writeFileSync(input, Array.from({ length: last - 1 }, (_, i) => `${i + 1}. 2026-12-12、架空：本文`).join('\n'));
  const child = spawnSync(process.execPath, [CLI, '--list', input, '--status-out', status], { cwd: os.tmpdir(), stdio: 'pipe' });
  assert.equal(child.status, 1, child.error?.message || child.stderr.toString());
  assert.match(fs.readFileSync(status, 'utf8'), new RegExp(`^\\| ${last} \\| .* \\| orphan \\|`, 'm'));
});

test('--status-out 無しでは既定パスへ書き、cwdにフラグ名のファイルを作らない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-default-status-'));
  const cwd = path.join(dir, 'cwd');
  const home = path.join(dir, 'home');
  fs.mkdirSync(cwd, { recursive: true });
  const previous = process.cwd();
  process.chdir(cwd);
  t.after(() => {
    process.chdir(previous);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const coverage = { source: { name: '架空' }, entries: { 1: { label: '接続済み', covers: [{ type: 'test', path: 'exists.test.mjs' }] } } };
  fs.writeFileSync(path.join(cwd, 'exists.test.mjs'), '');
  const listPath = path.join(dir, 'list.md');
  fs.writeFileSync(listPath, '1. 2026-12-12、架空：本文');
  const code = await main(['--list', listPath], { coverage, home, hostname: 'test-host', repoRoot: cwd, now: '2026-12-12T00:00:00Z' });
  assert.equal(code, 0);
  assert.ok(fs.existsSync(path.join(home, 'gb-reports', 'incident-coverage', 'status-test-host.md')));
  assert.equal(fs.existsSync(path.join(cwd, '--list')), false);
  assert.equal(fs.existsSync(path.join(cwd, '--drive')), false);
});

test('値が必要なフラグの直後が別フラグなら未計測にする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-missing-value-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const code = await main(['--drive', '--status-out', '--inbox'], { home: dir, hostname: 'test-host' });
  assert.equal(code, 2);
  assert.match(fs.readFileSync(path.join(dir, 'gb-reports', 'incident-coverage', 'status-test-host.md'), 'utf8'), /未計測（--status-out に値を指定してください）/);
});

test('Drive取得失敗は未計測を書いてexit 2', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-fail-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const status = path.join(dir, 'status.md');
  const code = await main(['--drive', '--status-out', status], { readDrive: async () => { throw new Error('架空の取得失敗'); } });
  assert.equal(code, 2);
  assert.match(fs.readFileSync(status, 'utf8'), /未計測（架空の取得失敗）/);
});

test('番号付きの行が無い本文は未計測を書いてexit 2', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-unreadable-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const status = path.join(dir, 'status.md');
  const code = await main(['--drive', '--status-out', status], {
    coverage: { source: { name: '架空' }, entries: {} },
    readDrive: async () => ({ text: '<html>形式が違います</html>', modifiedTime: '2026-12-12T00:00:00Z' }),
  });
  assert.equal(code, 2);
  assert.match(fs.readFileSync(status, 'utf8'), /未計測（事故リストから番号付きの行を読めません）/);
});

test('リストの最大番号が対応表より小さいとexit 1', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'incident-truncated-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const status = path.join(dir, 'status.md');
  const coverage = { source: { name: '架空' }, entries: {
    1: { label: '接続済み1', covers: [{ type: 'test', path: 'exists.test.mjs' }] },
    2: { label: '接続済み2', covers: [{ type: 'test', path: 'exists.test.mjs' }] },
  } };
  fs.writeFileSync(path.join(dir, 'exists.test.mjs'), '');
  const code = await main(['--drive', '--status-out', status], {
    coverage, repoRoot: dir,
    readDrive: async () => ({ text: '1. 2026-12-12、架空：本文', modifiedTime: '2026-12-12T00:00:00Z' }),
  });
  assert.equal(code, 1);
  assert.match(fs.readFileSync(status, 'utf8'), /\| 2 \| 接続済み2 \| orphan \|/);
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
  assert.equal(added[0].options.text, '事故リスト 1 番の再発防止が期限（2026-12-12 09:00）を過ぎても未接続です（ORDER-1）。担当席が指示の結果を確認し、未了なら担当が再開します。');
});

test('事故106は実テストでcovered、未登録番号は欠番と同じく猶予後に警告する', () => {
  const list = parseIncidentList('51. 未登録：本文\n106. 会議：本文');
  const input = { list, repoRoot: ROOT, now: '2026-12-26T12:00:00Z', listModifiedTime: '2026-12-20T00:00:00Z' };
  const coverage = { ...realCoverage, entries: { 51: null, 52: null, 106: realCoverage.entries['106'] } };
  const result = checkCoverage({ ...input, coverage });
  assert.deepEqual(result.rows.map(row => [row.no, row.status]), [[51, 'overdue'], [106, 'covered']]);
  assert.equal(result.ok, false);
  assert.equal(checkCoverage({ ...input, coverage, listModifiedTime: input.now }).counts.uncovered, 1);
});
