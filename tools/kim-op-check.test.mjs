import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkKimOp, formatKimOpFindings } from './lib/kim-op-check.mjs';
import { regexJudge } from './lib/ask-classifier.mjs';
import { checkTema } from './lib/tema-check.mjs';

const accident = '1. 窓口AIが直接送る。金さんの手間はゼロです。\n2. 金さんが099のセッションをスマホで開いて、そこで「送って」と返す。\n人の手間を犠牲にしていないか？\nしていません。';
const fixtures = [
  ['事故の2択', accident, ['KIM_OP_OPTION', 'KIM_OP_WITH_ZERO_ALT', 'SELFCHECK_MISMATCH']],
  ['ログイン', '管理画面にログインしてください。', ['KIM_OP_OPTION']],
  ['引き継ぎ', 'ブラウザを引き継いでカードを入力していただければ進めます。', ['KIM_OP_OPTION']],
  ['再設定', 'パスワードを再設定していただけますか。', ['KIM_OP_OPTION']],
  ['お願い', 'パスワードの入力をお願いします。', ['KIM_OP_OPTION']],
  ['タグは免除しない', '[HUMAN-ONLY: test] 金さんがセッションを開く案です。', ['KIM_OP_OPTION']],
  ['HTML', '<p>金さんが画面を開いて入力します。</p>', ['KIM_OP_OPTION']],
  ['本人認証', '決済の本人認証だけお願いします。', ['HUMAN_ONLY_DISCLOSED']],
  ['本人認証と別操作', '金さんがログインして3Dセキュアを完了する。', ['KIM_OP_OPTION']],
  ['カードタップ', '承認カードをタップしてください。', []],
  ['サインイン承認タップ', 'スマホに出ているサインイン承認をタップしてください。', []],
  ['承認タップとログイン', 'ログインして承認カードをタップしてください。', ['KIM_OP_OPTION']],
  ['項目名は引用で除外しない', '「ログイン」してください。', ['KIM_OP_OPTION']],
  ['アルファベット箇条書き', '(a) AIがログインする (b) 金さんがログインする', ['KIM_OP_OPTION']],
  ['承認押下', '金さんが画面で承認を押す。', []],
  ['判断', 'どちらで進めますか。番号を教えてください。', []],
  ['他人', '承認いただければ、山田さんがログインします（今朝、金さんが決めた方法です）。', []],
  ['他人への依頼', '山田さんにログインしてもらえれば進みます。', []],
  ['引用', '山田さんから「ログインしてください」と来ています。\n> 金さんが画面を開く。', []],
  ['HTML引用', '<blockquote>金さんがログインする。</blockquote>状況を確認済みです。', []],
  ['自問だけ', '人の手間を犠牲にしていないか？ していません。手間ゼロです。', []],
  ['過去の直接入力', '佐々木さんが直接入力されたので、私のところには来ていません。', []],
  ['否定のサインイン', '佐々木さんにサインインをお願いする話ではありません。', []],
  ['否定のパスワード', '佐々木さんにパスワードの入力をお願いすることはしません。', []],
  ['完了報告', 'サインインのパスワード入力だけは佐々木さんにお願いしましたが、それ以外は完了しました。', []],
  ['判断依頼', 'インストール自体は、その報告を見てから佐々木さんが判断してください。', []],
  ['操作してから確認', '拡張機能の設定を開いて、権限を確認してください。', ['KIM_OP_OPTION']],
  ['人名なしの操作手順', '1. Chromeで拡張機能のページを開きます\n\n2. 「Chromeに追加」を押して、「拡張機能を追加」で確定します\n\n入れたら、拡張機能の設定を開いて2点だけ確認してください。', ['KIM_OP_OPTION']],
  ['操作手順だけでも検出', '1. Chromeで拡張機能のページを開きます\n2. 「Chromeに追加」を押して、「拡張機能を追加」で確定します。', ['KIM_OP_OPTION']],
  ['承認タップの案内', '承認依頼が出ている間はそれに「許可」で答えていただくと、そのまま進みます。', []],
  ['最新コードの返信依頼', '今届いた最新の6桁コードをこのチャットに送ってください。', []],
  ['AIの作業報告は手順にしない', '設定画面を開きました。\n\n必要な項目を確認しています。', []],
  ['本人認証アプリ操作', 'PayPayアプリを開いて、ホーム画面の「取引を完了するには本人認証が必要です」のバナーをタップして本人認証を完了してください。', ['HUMAN_ONLY_DISCLOSED']],
  ['安全な入力カード', 'このチャットに出ている入力カードに、サービスのユーザー名とパスワードを入れてください。', ['CREDENTIAL_CARD']],
  ['入力カードと別操作', '安全な入力カードにパスワードを入れ、ブラウザで一度サインインしていただければ進めます。', ['KIM_OP_OPTION']],
];
for (const [name, text, codes] of fixtures) test(name, () => {
  const result = checkKimOp(text);
  assert.deepEqual([...new Set(result.findings.map(row => row.code))], codes);
  assert.equal(result.ok, !codes.some(code => !['HUMAN_ONLY_DISCLOSED', 'CREDENTIAL_CARD'].includes(code)));
});
test('hard の ASK_KIM と tema の差し戻しに接続する', () => {
  const result = regexJudge(accident);
  assert(result.items.filter(row => row.kind === 'ASK_KIM' && row.need === 'action' && row.hard).length >= 3);
  assert(checkTema(accident).findings.some(row => row.code === 'KIM_OP_OPTION'));
  assert.match(formatKimOpFindings(checkKimOp(accident).findings), /金さんの操作チェック: 差し戻し/);
});
test('CLI: 合格0・reject2・誤用1とevalの合否', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kim-op-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = (...args) => spawnSync(process.execPath, ['tools/kim-op-check.mjs', ...args], { encoding: 'utf8', windowsHide: true });
  assert.equal(cli('--text', '番号を教えてください').status, 0);
  const blocked = cli('--text', accident, '--json');
  assert.equal(blocked.status, 2); assert.equal(JSON.parse(blocked.stdout).ok, false);
  for (const args of [[], ['--text'], ['--file', 'missing'], ['--text', 'x', '--file', 'y'], ['--bad']]) assert.equal(cli(...args).status, 1);
  const file = path.join(dir, 'draft.txt'); fs.writeFileSync(file, accident);
  assert.equal(cli('--file', file).status, 2);
  const cases = fixtures.map(([id, text, codes]) => ({ id, text, expect: { block: codes.some(c => !['HUMAN_ONLY_DISCLOSED', 'CREDENTIAL_CARD'].includes(c)), codes } }));
  fs.writeFileSync(path.join(dir, 'cases.json'), JSON.stringify(cases));
  const good = cli('eval', '--dir', dir); assert.equal(good.status, 0, good.stdout); assert(good.stdout.includes(`${cases.length}/${cases.length} PASS`));
  cases[0].expect.codes.push('MISSING'); fs.writeFileSync(path.join(dir, 'cases.json'), JSON.stringify(cases));
  const bad = cli('eval', '--dir', dir); assert.equal(bad.status, 2); assert.match(bad.stdout, /FAIL/);
});
