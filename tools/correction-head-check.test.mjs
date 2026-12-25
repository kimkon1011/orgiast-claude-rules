import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { detectCorrection, checkCorrectionHead, firstSentence } from './lib/correction-head-check.mjs';

const script = fileURLToPath(new URL('./correction-head-check.mjs', import.meta.url));
const tmp = (name, text) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'corr-head-')), name);
  fs.writeFileSync(f, text);
  return f;
};
const runCli = args => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

const accident77Kim = '加藤さんとまた打ち合わせすることになってるの？違うよね';
const accident77Text = '確認しました。17日はSNT様の社内会議で、当社の打合せではありません。案1の前提を差し替えます。';
const passText = '私（ふわ）の12/16 23:21の報告は間違っていました。誤：17日に当社とSNT様の打合せがある／正：17日はSNT様の社内会議で、当社は11時までに見積を出すだけ。根拠：tl;dv 12/15 打合せ記録。';

test('1. 事故77再現: ぼかし冒頭の訂正を差し戻す', () => {
  const det = detectCorrection(accident77Text, { kimText: accident77Kim });
  assert.equal(det.isCorrection, true);
  assert.ok(det.reasons.includes('kim-challenge'));
  const r = checkCorrectionHead(accident77Text, { kimText: accident77Kim });
  assert.equal(r.ok, false);
  const codes = r.findings.map(f => f.code);
  assert.ok(codes.includes('CORR_EUPHEMISM_HEAD'));
  assert.ok(codes.includes('CORR_NO_ADMISSION'));
  const cli = runCli(['--file', tmp('text.md', accident77Text), '--kim-file', tmp('kim.md', accident77Kim)]);
  assert.equal(cli.status, 1, cli.stderr);
  assert.match(cli.stdout, /訂正チェック: 差し戻し（K-077）/);
  assert.match(cli.stdout, /CORR_EUPHEMISM_HEAD:/);
  assert.match(cli.stdout, /冒頭文の例: /);
});

test('2. 合格文は ok=true で CLI exit=0', () => {
  const r = checkCorrectionHead(passText);
  assert.equal(r.isCorrection, true);
  assert.equal(r.ok, true);
  const cli = runCli(['--file', tmp('pass.md', passText)]);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /訂正チェック: 合格/);
});

test('3. 主語なしは CORR_NO_SELF', () => {
  const text = '12/16 23:21の報告は間違っていました。誤：17日に打合せ／正：17日は社内会議。';
  const r = checkCorrectionHead(text);
  assert.ok(r.findings.some(f => f.code === 'CORR_NO_SELF'));
  assert.equal(r.ok, false);
});

test('4. 他人のせいにした文は CORR_NO_SELF', () => {
  const text = '佐藤さんの案の前提が間違っていました。誤：17日に打合せ／正：17日は社内会議。';
  const r = checkCorrectionHead(text);
  assert.ok(r.findings.some(f => f.code === 'CORR_NO_SELF'));
  assert.equal(r.ok, false);
});

test('5. 誤→正の対比がなければ CORR_NO_DIFF', () => {
  const text = '私の23:21の報告は間違っていました。17日は社内会議です。';
  const r = checkCorrectionHead(text);
  assert.ok(r.findings.some(f => f.code === 'CORR_NO_DIFF'));
  assert.equal(r.ok, false);
});

test('6. 普通の報告は訂正と判定されず ok=true', () => {
  const text = '見積書をお送りします。17日 11:00 までに確認をお願いします。';
  const r = checkCorrectionHead(text);
  assert.equal(r.isCorrection, false);
  assert.equal(r.ok, true);
  const cli = runCli(['--file', tmp('normal.md', text)]);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /訂正チェック: 対象外（訂正ではない）/);
});

test('7. prevText と同種の事実が食い違えば isCorrection=true（fact-diff）', () => {
  const det = detectCorrection('打合せは18日 14:00 です', { prevText: '17日 14:00 に打合せ' });
  assert.equal(det.isCorrection, true);
  assert.ok(det.reasons.includes('fact-diff'));
});

test('8. 見出し【訂正】と呼びかけ「金さん、」を飛ばして最初の文を判定する', () => {
  const text = '【訂正】\n金さん、\n私（ふわ）の12/16 23:21の報告は間違っていました。誤：17日に打合せ／正：17日は社内会議。';
  assert.equal(firstSentence(text), '私（ふわ）の12/16 23:21の報告は間違っていました。');
  const r = checkCorrectionHead(text);
  assert.equal(r.ok, true);
});

test('CLI: 引数なし・読み込み失敗は exit=2、--help は exit=0', () => {
  assert.equal(runCli([]).status, 2);
  assert.equal(runCli(['--file', path.join(os.tmpdir(), 'no-such-file-xyz.md')]).status, 2);
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /使い方/);
});

test('kim-challenge のみで冒頭が前回報告の肯定なら訂正ではない', () => {
  const r = detectCorrection('はい、合っています。12/15の打合せ記録で確認しました。', { kimText: '本当に？' });
  assert.equal(r.isCorrection, false);
  const c = checkCorrectionHead('はい、合っています。12/15の打合せ記録で確認しました。', { kimText: '本当に？' });
  assert.equal(c.ok, true);
});

test('kim-challenge で冒頭が肯定でなく訂正語がある場合は訂正', () => {
  const r = detectCorrection('確認しました。17日は社内会議でした。', { kimText: '本当に？' });
  assert.equal(r.isCorrection, true);
  const c = checkCorrectionHead('確認しました。17日は社内会議でした。', { kimText: '本当に？' });
  assert.equal(c.ok, false);
});
