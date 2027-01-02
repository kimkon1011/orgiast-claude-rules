import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkAskSearchCoverage, formatAskSearchCoverageFindings, isAskDraft, isAbsenceClaim } from './lib/ask-search-coverage.mjs';
import { STANDARD_SEARCH_PLACES } from './lib/search-widen-terms.mjs';

const dir = fileURLToPath(new URL('./fixtures/ask-search-coverage/', import.meta.url));
const cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
for (const { name, text, expect } of cases) test(name, () => {
  const result = checkAskSearchCoverage(text);
  assert.equal(result.ok, !expect.block);
  assert.deepEqual([...new Set(result.findings.map(row => row.code))], expect.codes);
  for (const row of result.findings) {
    assert.equal(row.severity, row.code === 'COVERAGE_COUNT_MISSING' ? 'warn' : 'reject');
    assert.match(row.message, /ください。$/u);
  }
});

const check = checkAskSearchCoverage;
const complete = ['確認させてください。', '【探した範囲】',
  ...STANDARD_SEARCH_PLACES.map(name => '- ' + name + ': 0件'), '【未確認の範囲】なし'].join('\n');

test('標準リストと各行を照合し、欠けた場所名を一度に示す', () => {
  assert.equal(STANDARD_SEARCH_PLACES.length, 11);
  assert.deepEqual(check(complete), { ok: true, findings: [] });
  for (const name of STANDARD_SEARCH_PLACES) {
    const result = check(complete.replace('- ' + name + ': 0件', ''));
    assert.equal(result.findings[0].code, 'COVERAGE_PLACE_MISSING');
    assert.ok(result.findings[0].message.includes(name.split('（')[0]));
  }
  const text = complete.replace('- 会議記録: 0件', '').replace('- マッチングサイト: 0件', '')
    .replace('Google Drive: 0件', 'Google Drive: 議事録・アイミツ / 0件');
  assert.match(check(text).findings[0].message, /会議記録・マッチングサイト/u);
});

test('空行1つは同じ範囲、2つで終了し、CRLFとHTMLも読める', () => {
  const separated = complete.replace('- freee', '\n- freee');
  assert.equal(check(separated.replaceAll('\n', '\r\n')).ok, true);
  assert.equal(check(complete.replaceAll('\n', '<br>')).ok, true);
  assert.equal(check(separated.replace('- freee', '\n- freee')).findings[0].code, 'COVERAGE_PLACE_MISSING');
});

test('質問と断定の表現、完了報告と通常の承認の区別', () => {
  for (const text of ['ご確認をお願いします', '届いていますか？', '状況を教えていただけますか', '確認させてください',
    '金さん、書類は届きましたか？', '社内への状況確認の文案を送ってよいか', '契約番号を教えてください',
    '佐藤さん、請求書はありますか？', '発注状況を共有してください。']) {
    assert.equal(isAskDraft(text), true, text);
  }
  for (const text of ['見つからない', '見つかりませんでした', '記録なし', '記録は無い', '営業の下書きと共有通知のみ',
    '議事録だけでした', '契約書がありませんでした']) assert.equal(isAbsenceClaim(text), true, text);
  for (const text of ['納品が完了しました。', '承認カードをタップしてください。', 'どちらで進めるか番号を教えてください。',
    '状況確認の文案を送信済みです。', '契約書が見つからない場合は再検索します。', 'この案はいかがでしょうか。',
    '発注してよいでしょうか。', '確認をお願いしました。', '質問メールが届きました。', '添付の画像を見てください。']) {
    assert.deepEqual(check(text), { ok: true, findings: [], skipped: true }, text);
  }
});

test('調査を先に記載しても末尾の質問に対して判定する', () => {
  const result = check('【探した範囲】メール: 3件中3件\n【未確認の範囲】なし\n状況を教えてください。');
  assert.deepEqual(result.findings.map(row => row.code), ['COVERAGE_PLACE_MISSING']);
});

test('案件番号をヒット件数にせず、開いた件数だけの行は警告にする', () => {
  const result = check(complete.replace('freee: 0件', 'freee: 270201FIN / 開いた 5件'));
  assert.equal(result.ok, true);
  assert.deepEqual(result.findings.map(row => row.code), ['COVERAGE_COUNT_MISSING']);
  const sampled = check(complete.replace('freee: 0件', 'freee: 270201FIN / ２０１件中５件'));
  assert.match(sampled.findings[0].message, /201件中5件/u);
});

test('開いた件数が明記されていれば、題名の全件確認や部分的な未確認で読み残しを隠せない', () => {
  for (const note of ['全件の題名を確認', '未確認（残りは添付）']) {
    const result = check(complete.replace('freee: 0件', 'freee: ヒット 1,201件 / 開いた 5件 / ' + note));
    assert.match(formatAskSearchCoverageFindings(result), /COVERAGE_SAMPLED: freee：1201件中5件しか開いていない。全件の題名/u);
  }
});

const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./ask-search-coverage-check.mjs', import.meta.url)), ...args], { encoding: 'utf8' });
test('CLI --text / --file / --json と合格・対象外・差し戻し・引数エラーの終了コード', () => {
  const blocked = cli('--text', '記録なし', '--json');
  assert.equal(blocked.status, 2);
  assert.deepEqual(JSON.parse(blocked.stdout), check('記録なし'));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-coverage-')), '文案.md');
  fs.writeFileSync(file, '\uFEFF' + complete);
  assert.equal(cli('--file', file).status, 0);
  const skipped = cli('--text', '完了しました。', '--json');
  assert.equal(skipped.status, 0);
  assert.equal(JSON.parse(skipped.stdout).skipped, true);
  const warn = cli('--text', complete.replace('freee: 0件', 'freee: 確認済み'));
  assert.equal(warn.status, 0);
  assert.match(warn.stdout, /COVERAGE_COUNT_MISSING/u);
  assert.equal(cli('--text', '文案', '--file', file).status, 1);
});

test('CLI eval は全件一致で0、余分なコードでも2', () => {
  const result = cli('eval', '--dir', dir);
  assert.equal(result.status, 0, result.stdout);
  assert.ok(result.stdout.includes(cases.length + '/' + cases.length + ' PASS'));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-coverage-eval-'));
  fs.writeFileSync(path.join(temp, 'cases.json'), JSON.stringify([{ name: '不一致', text: '記録なし', expect: { block: true, codes: ['COVERAGE_MISSING'] } }]));
  assert.equal(cli('eval', '--dir', temp).status, 2);
});
