import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { lintRulesMaster, normalizeHeading, buildBaseline, compareBaseline } from './rules-master-lint.mjs';
import { repoRoot } from './rules-index.mjs';

const cli = path.join(repoRoot, 'tools/rules-master-lint.mjs');
const repeated = '## 題\n同じ本文\n\n## 題\n同じ本文\n';

test('見出しは括弧・日付・節番号・記号・大小文字を正規化', () => {
  assert.equal(normalizeHeading('## §1.17 TEST（補足（内側）） 2026-12-13!'), 'test');
  assert.equal(normalizeHeading('Test (note) 2026年12月13日'), 'test');
  const result = lintRulesMaster('# TEST (旧)\nA\n## test（新）\nB');
  assert.equal(result.duplicateHeadings.length, 1);
  assert.equal(result.duplicateHeadings[0].count, 2);
  assert.deepEqual(result.duplicateHeadings[0].occurrences.map(o => o.line), [1, 3]);
});

test('同じ題の本文違いを候補として検出、同じ本文は除外', () => {
  const same = lintRulesMaster(repeated);
  assert.equal(same.duplicateHeadings.length, 1);
  assert.equal(same.divergentSections.length, 0);
  const different = lintRulesMaster(repeated.replace('同じ本文', '異なる本文'));
  assert.equal(different.divergentSections.length, 1);
  assert.equal(different.divergentSections[0].count, 2);
  assert.equal(lintRulesMaster('## 題\nA B\n## 題\nＡ\nＢ').divergentSections.length, 0);
});

test('階層の本文範囲に子節を含む', () => {
  const result = lintRulesMaster('## 親\n### 子\nA\n## 親\n### 子\nB');
  assert.equal(result.divergentSections.length, 2);
});

test('コード内の偽見出し・段落を除外、CRLFでも決定的', () => {
  const text = '## 真\n```md\n## 真\n\n' + '文'.repeat(120) + '\n\n' + '文'.repeat(120) + '\n```\n';
  const result = lintRulesMaster(text);
  assert.equal(result.duplicateHeadings.length, 0);
  assert.equal(result.duplicateParagraphs.length, 0);
  assert.deepEqual(result, lintRulesMaster(text.replaceAll('\n', '\r\n')));
  assert.deepEqual(result, lintRulesMaster(text));
});

test('正規化後120文字の段落のみ対象、箇所の行・題名を保持', () => {
  const short = '短'.repeat(119);
  const long = '長'.repeat(120);
  const text = `## 題\n${short}\n\n${short}\n\n${long}\n\n${long.split('').join(' ')}\n`;
  const groups = lintRulesMaster(text).duplicateParagraphs;
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 2);
  assert.deepEqual(groups[0].occurrences, [{ line: 6, title: '題' }, { line: 8, title: '題' }]);
  assert.ok(!JSON.stringify(buildBaseline(lintRulesMaster(text))).includes(long));
});

test('baselineは行の移動・減少を許可し件数増加と新しいキーだけ止める', () => {
  const result = lintRulesMaster(repeated);
  const baseline = buildBaseline(result);
  assert.deepEqual(compareBaseline(lintRulesMaster('\n\n' + repeated), baseline), []);
  assert.deepEqual(compareBaseline(lintRulesMaster('## 題\n同じ本文'), baseline), []);
  assert.equal(compareBaseline(lintRulesMaster(repeated + '## 題\n同じ本文'), baseline)[0].kind, 'duplicateHeadings');
  assert.ok(compareBaseline(lintRulesMaster(repeated + '## 新\nA\n## 新\nB'), baseline).length > 0);
  assert.equal(compareBaseline(lintRulesMaster(repeated.replace('同じ本文', '違う本文')), baseline)[0].kind, 'divergentSections');
});

test('本文の種類の増加もbaselineを超過する', () => {
  const original = '## 題\nA\n## 題\nB\n## 題\nB';
  const baseline = buildBaseline(lintRulesMaster(original));
  const changes = compareBaseline(lintRulesMaster(original + 'C'), baseline);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'divergentSections');
});

test('300KB超は段落ハッシュを12桁へ短縮、読み戻し・衝突も検証', () => {
  const result = { duplicateHeadings: [], divergentSections: [], duplicateParagraphs: Array.from({ length: 4500 }, (_, i) => ({ key: i.toString(16).padStart(12, '0') + 'a'.repeat(52), count: 2, occurrences: [] })) };
  const baseline = buildBaseline(result);
  assert.equal(baseline.paragraphHashLength, 12);
  assert.ok(Buffer.byteLength(JSON.stringify(baseline, null, 2)) < 300 * 1024);
  assert.deepEqual(compareBaseline(result, JSON.parse(JSON.stringify(baseline))), []);
  const collision = { ...result, duplicateParagraphs: [...result.duplicateParagraphs, { ...result.duplicateParagraphs[0], key: '0'.repeat(12) + 'b'.repeat(52) }] };
  assert.throws(() => buildBaseline(collision), /衝突/);
});

test('不正なbaselineは許可として扱わない', () => {
  assert.throws(() => compareBaseline(lintRulesMaster(repeated), {}), /形式/);
});

test('CLI: baseline作成・内部なら0・増加なら1・減少なら0・report', { timeout: 10000 }, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-lint-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const master = path.join(dir, 'master.md');
  const baseline = path.join(dir, 'baseline.json');
  const run = mode => spawnSync(process.execPath, [cli, mode, '--master', master, '--baseline', baseline], { encoding: 'utf8', timeout: 2000 });
  fs.writeFileSync(master, repeated);
  assert.equal(run('--check').status, 1);
  assert.equal(run('--update-baseline').status, 0);
  assert.equal(run('--check').status, 0);
  fs.writeFileSync(master, '\n' + repeated);
  assert.equal(run('--check').status, 0);
  fs.writeFileSync(master, repeated + '## 題\n違う本文');
  const increased = run('--check');
  assert.equal(increased.status, 1);
  assert.match(increased.stderr, /L\d+ 題/);
  assert.equal(run('--report').status, 0);
  fs.writeFileSync(master, '## 題\n本文');
  assert.equal(run('--check').status, 0);
  fs.writeFileSync(baseline, '{broken');
  assert.equal(run('--check').status, 1);
});

test('実ファイル: baseline一致とCLIを10秒以内で検査', { timeout: 10000 }, () => {
  const started = performance.now();
  const text = fs.readFileSync(path.join(repoRoot, 'RULES-MASTER.md'), 'utf8');
  const baseline = JSON.parse(fs.readFileSync(path.join(repoRoot, 'tools/rules-master-lint-baseline.json'), 'utf8'));
  assert.deepEqual(compareBaseline(lintRulesMaster(text), baseline), []);
  const result = spawnSync(process.execPath, [cli, '--check'], { encoding: 'utf8', timeout: 9000 });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(performance.now() - started < 10000);
});
