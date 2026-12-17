import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPremiseSources, parsePremises, extractPremiseCandidates, detectTarget } from './lib/premise-source-check.mjs';
import { main } from './premise-source-check.mjs';

const fixturePath = fileURLToPath(new URL('../tests/fixtures/premise-source-check/snt-20261215-notes.md', import.meta.url));
const fixture = fs.readFileSync(fixturePath, 'utf8');
const TLDV_REF = { kind: 'tldv', id: '6b20f3514809060013b87236', user: null, raw: 'tldv:6b20f3514809060013b87236' };
const fixtureResolver = async ref => {
  assert.equal(ref.kind, 'tldv');
  return { text: fixture, source: ref.raw };
};
const judgeAll = verdict => async () => verdict;

test('事故77再現: 前提ブロックなしの推奨は差し戻し', async () => {
  const text = 'SNT様見積の確認依頼です。佐藤優奈さんの案1：表彰映像は外し、表彰式は17日の打合せで相談する。推奨：案1';
  const result = await checkPremiseSources(text, { resolveSource: fixtureResolver, judge: null });
  assert.equal(result.ok, false);
  const codes = result.findings.map(f => f.code);
  assert.ok(codes.includes('PREM_NO_BLOCK') || codes.includes('PREM_UNLISTED'), `codes: ${codes}`);
});

test('引用が記録に無い → PREM_QUOTE_NOT_FOUND', async () => {
  const text = [
    '佐藤優奈さんの案1です。推奨：案1',
    '【前提】表彰式は17日の打合せで相談する',
    '【根拠】tldv:6b20f3514809060013b87236 「17日の打合せで表彰式を相談」',
  ].join('\n');
  const result = await checkPremiseSources(text, { resolveSource: fixtureResolver, judge: null });
  assert.equal(result.ok, false);
  assert.ok(result.findings.some(f => f.code === 'PREM_QUOTE_NOT_FOUND'));
});

test('判定役が全員 CONTRADICTED → PREM_CONTRADICTED', async () => {
  const text = [
    '佐藤優奈さんの案1です。推奨：案1',
    '【前提】見積は20日までに提出する',
    '【根拠】tldv:6b20f3514809060013b87236 「見積もりは17日のミーティングに向けて、17日の11時までに提出される予定である。」',
  ].join('\n');
  const result = await checkPremiseSources(text, { resolveSource: fixtureResolver, judge: judgeAll('CONTRADICTED') });
  assert.equal(result.ok, false);
  assert.ok(result.findings.some(f => f.code === 'PREM_CONTRADICTED'));
});

test('判定役が全員 SUPPORTED → 合格', async () => {
  const text = [
    '佐藤優奈さんの案1です。推奨：案1',
    '【前提】見積は17日11時までに提出する',
    '【根拠】tldv:6b20f3514809060013b87236 「見積もりは17日のミーティングに向けて、17日の11時までに提出される予定である。」',
  ].join('\n');
  const result = await checkPremiseSources(text, { resolveSource: fixtureResolver, judge: judgeAll('SUPPORTED') });
  assert.equal(result.ok, true, JSON.stringify(result.findings));
});

test('判定役の片方が UNKNOWN ＋推奨 → PREM_UNVERIFIED_RECOMMENDED', async () => {
  const text = [
    '佐藤優奈さんの案1です。推奨：案1',
    '【前提】見積は17日11時までに提出する',
    '【根拠】tldv:6b20f3514809060013b87236 「見積もりは17日のミーティングに向けて、17日の11時までに提出される予定である。」',
  ].join('\n');
  let calls = 0;
  const judge = async () => (++calls === 1 ? 'SUPPORTED' : 'UNKNOWN');
  const result = await checkPremiseSources(text, { resolveSource: fixtureResolver, judge });
  assert.equal(result.ok, false);
  assert.ok(result.findings.some(f => f.code === 'PREM_UNVERIFIED_RECOMMENDED'));
  assert.ok(!result.findings.some(f => f.code === 'PREM_CONTRADICTED'));
});

test('未確認の前提: 推奨あり → PREM_UNVERIFIED_RECOMMENDED、推奨なし → 合格（対象外）', async () => {
  const withRec = [
    '佐藤優奈さんの案1です。推奨：案1',
    '【前提】見積は17日に提出する（未確認：記録を開けず）',
  ].join('\n');
  const r1 = await checkPremiseSources(withRec, { resolveSource: fixtureResolver, judge: null });
  assert.equal(r1.ok, false);
  assert.ok(r1.findings.some(f => f.code === 'PREM_UNVERIFIED_RECOMMENDED' && f.severity === 'reject'));

  const noRec = [
    '佐藤優奈さんの案1の共有です。',
    '【前提】見積は17日に提出する（未確認：記録を開けず）',
  ].join('\n');
  const r2 = await checkPremiseSources(noRec, { resolveSource: fixtureResolver, judge: null });
  assert.equal(r2.ok, true);
  assert.equal(r2.target, false);
});

test('他者の案の目印が無い本文 → target=false, ok=true', async () => {
  const result = await checkPremiseSources('来週の会議の議題を整理しました。推奨はありません。', { resolveSource: fixtureResolver, judge: null });
  assert.equal(result.target, false);
  assert.equal(result.ok, true);
});

test('resolver が失敗 → PREM_SOURCE_UNREADABLE', async () => {
  const text = [
    '佐藤優奈さんの案1です。推奨：案1',
    '【前提】見積は17日11時までに提出する',
    '【根拠】tldv:6b20f3514809060013b87236 「見積もりは17日のミーティングに向けて、17日の11時までに提出される予定である。」',
  ].join('\n');
  const failing = async () => { throw Object.assign(new Error('tl;dv の記録を取得できません'), { safeReason: 'tl;dv の記録を取得できません' }); };
  const result = await checkPremiseSources(text, { resolveSource: failing, judge: null });
  assert.equal(result.ok, false);
  assert.ok(result.findings.some(f => f.code === 'PREM_SOURCE_UNREADABLE'));
});

test('parsePremises が tldv 参照と引用・未確認を拾う', () => {
  const premises = parsePremises('【前提】見積は17日に提出する（未確認：記録を開けず）\n【根拠】tldv:6b20f3514809060013b87236 「17日の11時までに提出」');
  assert.equal(premises.length, 1);
  assert.equal(premises[0].ref.kind, 'tldv');
  assert.equal(premises[0].ref.id, '6b20f3514809060013b87236');
  assert.equal(premises[0].quote, '17日の11時までに提出');
  assert.equal(premises[0].unverified, true);
});

test('extractPremiseCandidates: 日付＋予定の語の文を拾い、【前提】行は除外', () => {
  const candidates = extractPremiseCandidates('表彰式は17日の打合せで相談する。\n【前提】見積は17日に提出する');
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].type, 'date');
});

test('detectTarget: 目印と推奨の組合せ', () => {
  assert.deepEqual(detectTarget('佐藤さんの案です。推奨：案1'), { target: true, recommended: true, marker: true });
  assert.equal(detectTarget('佐藤さんの案です。').target, false);
  assert.equal(detectTarget('佐藤さんの案です。').recommended, false);
  assert.equal(detectTarget('通常の連絡です。推奨します。').target, false);
});

function captureConsole(fn) {
  const logs = [];
  const original = console.log;
  console.log = (...parts) => logs.push(parts.join(' '));
  return Promise.resolve()
    .then(fn)
    .finally(() => { console.log = original; })
    .then(code => ({ code, output: logs.join('\n') }));
}

test('CLI: 前提ブロックなしの推奨は exit=1', async () => {
  const { writeFileSync } = fs;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-source-check-'));
  const file = path.join(dir, 'case.md');
  writeFileSync(file, 'SNT様見積の確認依頼です。佐藤優奈さんの案1：表彰映像は外し、表彰式は17日の打合せで相談する。推奨：案1');
  const { code, output } = await captureConsole(() => main(['--file', file, '--no-judge'], { judge: null }));
  assert.equal(code, 1);
  assert.match(output, /前提照合: 差し戻し（K-077）/u);
  assert.match(output, /書き方の例:/u);
});

test('CLI: --source で差し替え --no-judge で exit=1（裏づけ不十分＋推奨）', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-source-check-'));
  const file = path.join(dir, 'case.md');
  fs.writeFileSync(file, [
    '佐藤優奈さんの案1です。推奨：案1',
    '【前提】見積は17日11時までに提出する',
    '【根拠】tldv:6b20f3514809060013b87236 「見積もりは17日のミーティングに向けて、17日の11時までに提出される予定である。」',
  ].join('\n'));
  const args = ['--file', file, '--no-judge', '--source', `tldv:6b20f3514809060013b87236=${fixturePath}`];
  const rejected = await captureConsole(() => main(args, { judge: null }));
  assert.equal(rejected.code, 1);
  assert.match(rejected.output, /PREM_UNVERIFIED_RECOMMENDED/u);
});

test('CLI: 対象外は exit=0、--help は 0、引数不足は 2', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-source-check-'));
  const file = path.join(dir, 'plain.md');
  fs.writeFileSync(file, '通常の連絡です。');
  const offTarget = await captureConsole(() => main(['--file', file, '--no-judge'], {}));
  assert.equal(offTarget.code, 0);
  assert.match(offTarget.output, /前提照合: 対象外/u);
  const help = await captureConsole(() => main(['--help'], {}));
  assert.equal(help.code, 0);
  const missing = await main([], {});
  assert.equal(missing, 2);
});

test('他者の案の目印があるが「推奨」がない文は対象外で resolveSource も呼ばれない', async () => {
  const text = '見回り報告：12/18 に確認予定です。佐藤さんの案は明日まとめます。';
  assert.equal(detectTarget(text).target, false);
  const result = await checkPremiseSources(text, {
    resolveSource: async () => { throw new Error('呼ばれない'); },
    judge: null
  });
  assert.equal(result.ok, true);
});
