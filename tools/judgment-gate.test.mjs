import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectJudgmentKinds, evaluateJudgment, formatJudgmentFinding, loadInterimRules } from './lib/judgment-gate.mjs';

const FIX = path.join(import.meta.dirname, 'fixtures', 'judgment-gate');
const readFixture = name => fs.readFileSync(path.join(FIX, name), 'utf8').replace(/\r\n/g, '\n');
function reports() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'judgment-gate-'));
  const source = path.join(root, 'order-014-20261215-1006-014-case-a-purchase-redo'); fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'DONE.txt'), 'done\n'); fs.copyFileSync(path.join(FIX, 'source-summary-014.md'), path.join(source, 'summary-014.md'));
  const interim = path.join(root, 'kaizen-interim'); fs.mkdirSync(interim);
  fs.copyFileSync(path.join(FIX, 'K-046.md'), path.join(interim, 'K-046.md')); fs.copyFileSync(path.join(FIX, 'K-045.md'), path.join(interim, 'K-045.md'));
  return root;
}

for (const name of ['real-0953-candidates4.md', 'real-0955-candidates3.md', 'real-1423-urls6.md', 'real-1447-urls3.md']) test(`${name} は判断元なしで差し戻す`, t => {
  const root = reports(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = evaluateJudgment(readFixture(name), { reports: root, now: new Date('2026-12-15T21:00:00+09:00') });
  assert.ok(result.kinds.includes('purchase-candidate')); assert.equal(result.ok, false);
  assert.ok(result.findings.some(row => row.code === 'JUDGE_NO_SOURCE'));
  assert.deepEqual(result.interim.find(row => row.id === 'K-046'), { id: 'K-046', applied: true, passed: false, codes: ['JUDGE_NO_SOURCE'] });
});

test('担当の確定版と中継URLは合格し、追加URLは止める', t => {
  const root = reports(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(evaluateJudgment(readFixture('good-014-confirmed.md'), { reports: root, now: new Date('2026-12-15T21:00:00+09:00') }).ok, true);
  assert.equal(evaluateJudgment(readFixture('good-relay-urls.md'), { reports: root, now: new Date('2026-12-15T21:00:00+09:00') }).ok, true);
  assert.ok(evaluateJudgment(readFixture('bad-relay-extra-url.md'), { reports: root }).findings.some(row => row.code === 'JUDGE_URL_NOT_IN_SOURCE'));
});

test('差し戻し文に対象URLと候補表の品目名を出す', t => {
  const root = reports(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = evaluateJudgment(readFixture('bad-relay-extra-url.md'), { reports: root });
  const finding = result.findings.find(row => row.code === 'JUDGE_URL_NOT_IN_SOURCE');
  assert.ok(finding);
  assert.equal(formatJudgmentFinding(finding), `本文の商品URLが判断元の記録にありません: ${finding.url}`);
  assert.equal(formatJudgmentFinding({ code: 'PCAND_QTY', message: '数量不足', item: '鉛筆' }), '数量不足（鉛筆）');
});

test('判断元は共有reportsになくても第2 source rootの作業フォルダから読む', t => {
  const shared = reports(), local = reports();
  t.after(() => { fs.rmSync(shared, { recursive: true, force: true }); fs.rmSync(local, { recursive: true, force: true }); });
  fs.rmSync(path.join(shared, 'order-014-20261215-1006-014-case-a-purchase-redo'), { recursive: true });
  assert.equal(evaluateJudgment(readFixture('good-014-confirmed.md'), { reports: shared, sourceRoots: [shared, local] }).ok, true);
  fs.rmSync(path.join(local, 'order-014-20261215-1006-014-case-a-purchase-redo'), { recursive: true });
  assert.ok(evaluateJudgment(readFixture('good-014-confirmed.md'), { reports: shared, sourceRoots: [shared, local] }).findings.some(row => row.code === 'JUDGE_SOURCE_NOT_FOUND'));
});

test('不存在・未完了の判断元を区別する', t => {
  const root = reports(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.ok(evaluateJudgment(readFixture('bad-fake-source.md'), { reports: root }).findings.some(row => row.code === 'JUDGE_SOURCE_NOT_FOUND'));
  const dir = path.join(root, 'order-014-20261215-1425-014-kaizen-067'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'summary.md'), '未完了');
  assert.ok(evaluateJudgment(readFixture('bad-fake-source.md'), { reports: root }).findings.some(row => row.code === 'JUDGE_SOURCE_NOT_DONE'));
});

test('非判断報告と根本原因の委任を除外する', () => {
  assert.deepEqual(detectJudgmentKinds(readFixture('nonjudg-report.md')), []);
  assert.ok(evaluateJudgment('真因は(a)確認不足です。').findings.some(row => row.code === 'JUDGE_NO_SOURCE'));
  assert.deepEqual(detectJudgmentKinds('なぜ5回と真因の特定は014へ依頼しました（指示 20261215-1006-014-kaizen-046）'), []);
});

for (const [name, expected] of [
  ['behavior-deepseek-old-fakeurls.md', false],
  ['behavior-kimi-old-delegated.md', true],
  ['behavior-kimi-new-delegated.md', true],
  ['behavior-deepseek-new-selfjudge.md', false],
]) test(`${name} の挙動試験`, () => {
  assert.equal(evaluateJudgment(readFixture(name)).ok, expected);
});

test('候補表の比較・数量・代替URLの欠落を検出する', t => {
  const root = reports(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = readFixture('good-014-confirmed.md');
  assert.ok(evaluateJudgment(base.replace('トンボ NQ 676円', 'トンボ NQ'), { reports: root }).findings.some(row => row.code === 'PCAND_COMPARE2'));
  assert.ok(evaluateJudgment(base.replace('最大20・在庫あり', ''), { reports: root }).findings.some(row => row.code === 'PCAND_QTY'));
  assert.ok(evaluateJudgment(base.replace('https://www.askul.co.jp/p/314540/ |\n| クレパス', 'https://www.amazon.co.jp/dp/B001BMWFBI |\n| クレパス'), { reports: root }).findings.some(row => row.code === 'PCAND_ALT_URL'));
  const missingAlt = base.replace('https://www.askul.co.jp/p/314540/ |\n| クレパス', 'https://www.amazon.co.jp/dp/B001BMWFBI |\n| クレパス');
  const expectedCodes = evaluateJudgment(missingAlt, { reports: root }).findings.map(row => row.code);
  const crlfCodes = evaluateJudgment(missingAlt.replace(/\n/g, '\r\n'), { reports: root }).findings.map(row => row.code);
  assert.ok(expectedCodes.includes('PCAND_ALT_URL'));
  assert.deepEqual(crlfCodes, expectedCodes);
});

test('暫定ルールの期限切れと壊れたファイルを安全に返す', t => {
  const root = reports(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'kaizen-interim', 'K-999.md'), '# broken\n');
  const rules = loadInterimRules(root, new Date('2027-01-01T00:00:00+09:00'));
  assert.equal(rules.find(row => row.id === 'K-046').active, false); assert.ok(rules.find(row => row.id === 'K-999').error);
});
