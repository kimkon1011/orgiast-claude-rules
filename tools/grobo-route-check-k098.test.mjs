// 事故#98（給与振込当日に、AI側の到達経路を1つも試さず「今のうちに一度ログインできるか
// 試しておいてください」と人へ依頼した）の再発防止試験。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  detectPcOpAsks, parseReachRoutes, reachBlockComplete, evaluateReachCheck,
  evaluateGroboRoute, REACH_ROUTE_TEMPLATE,
} from './lib/grobo-route-check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(__dirname, 'grobo-route-check.mjs');

const INCIDENT_98 = '直ぐに振込できるよう015へ振込準備シートを指示しました（期限13:00）。\nPayPay銀行のビジネス口座へ、今のうちに一度ログインできるか試しておいてください。';
const REACH_ASK = 'PayPay銀行のビジネス口座へログインできるか確認してください。';

const ROUTES_OK = [
  '【到達経路】保存ログイン PayPay銀行ビジネス口座 結果: 成功 12:40 残高確認画面まで開けた',
  '【到達経路】ノウハウ表 PayPay銀行ビジネス口座 結果: 成功 12:42 台帳の手順どおり残高画面まで開けた',
  '【到達経路】ブラウザ実地 PayPay銀行ビジネス口座 結果: 成功 12:45 手順どおりログインできた',
].join('\n');
const HUMAN_ONLY_OTP = '【到達経路】人のみ: ワンタイムパスワードの入力画面（アプリ承認）';

function tempFile(t, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-route-k098-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'draft.md');
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

const runCli = file => spawnSync(process.execPath, [cli, '--file', file], { encoding: 'utf8' });
const codes = result => result.findings.map(f => f.code);

// --- #98 再現 ---

test('#98 再現: 振込当日の「今のうちにログインできるか試しておいて」→ reach-check 不合格（exit 2）', t => {
  const result = evaluateGroboRoute(INCIDENT_98);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('REACH_ROUTE_MISSING'), JSON.stringify(codes(result)));
  assert.ok(codes(result).includes('REACH_HUMAN_ONLY_MISSING'), JSON.stringify(codes(result)));
  assert.ok(codes(result).includes('REACH_PRECHECK_ASK'), JSON.stringify(codes(result)));

  const run = runCli(tempFile(t, INCIDENT_98));
  assert.equal(run.status, 2);
  assert.ok(run.stdout.includes('到達経路: 差し戻し'), run.stdout);
  assert.ok(run.stdout.includes(REACH_ROUTE_TEMPLATE.split('\n')[0]), 'ひな形を出すこと');
});

test('#98 再現: --json でも exit 2・ok false', t => {
  const file = tempFile(t, INCIDENT_98);
  const run = spawnSync(process.execPath, [cli, '--file', file, '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.equal(JSON.parse(run.stdout).ok, false);
});

test('到達確認の依頼文は kind=reach-check として拾う', () => {
  const asks = detectPcOpAsks('PayPay銀行のビジネス口座へ、今のうちに一度ログインできるか試しておいてください。');
  assert.equal(asks.length, 1);
  assert.equal(asks[0].kind, 'reach-check');
});

test('既存 kind に当たる文は従来どおりその kind（reach-check にしない）', () => {
  assert.equal(detectPcOpAsks('ログイン承認ボタンを押していただけますか。')[0].kind, 'login-approval');
  assert.equal(detectPcOpAsks('画面でチェックを入れて確認してください。')[0].kind, 'screen-op');
});

test('【到達経路】行は依頼文として拾わない（理由の中に依頼の語があっても記録の行）', () => {
  const asks = detectPcOpAsks('【到達経路】ブラウザ実地 X 結果: 失敗 12:30 「開いてください」と表示され進めない');
  assert.equal(asks.length, 0);
});

// --- 合格例 ---

test('合格例: 振込承認の依頼＋【到達経路】3行＋人のみ → 合格（従来の screen-op として検出）', () => {
  const text = ['PayPay銀行のアプリで振込4件の承認を1回タップしていただけますか？', ROUTES_OK, HUMAN_ONLY_OTP].join('\n');
  const result = evaluateGroboRoute(text);
  assert.equal(result.asks[0].kind, 'screen-op');
  assert.equal(result.ok, true, JSON.stringify(codes(result)));
  assert.equal(result.reach.complete, true);
});

test('合格例: CLI は exit 0 で「到達経路: 合格」を出す', t => {
  const text = ['PayPay銀行のアプリで振込4件の承認を1回タップしていただけますか？', ROUTES_OK, HUMAN_ONLY_OTP].join('\n');
  const run = runCli(tempFile(t, text));
  assert.equal(run.status, 0);
  assert.ok(run.stdout.includes('到達経路: 合格'), run.stdout);
});

// --- 不合格例 ---

test('不合格例: 【到達経路】が保存ログインだけ → 差し戻し', () => {
  const text = [REACH_ASK, '【到達経路】保存ログイン PayPay銀行ビジネス口座 結果: 成功 12:40 残高確認画面まで開けた'].join('\n');
  const result = evaluateGroboRoute(text);
  assert.equal(result.ok, false);
  const found = codes(result);
  assert.ok(found.includes('REACH_ROUTE_MISSING'));
  assert.ok(found.includes('REACH_HUMAN_ONLY_MISSING'));
  assert.ok(!found.includes('GROBO_ROUTE_MISSING'), 'reach-check は【グロボ経路】ではなく【到達経路】で判定する');
});

test('不合格例: 人のみの理由が「よく分からない」→ 差し戻し', () => {
  const text = [REACH_ASK, ROUTES_OK, '【到達経路】人のみ: よく分からない'].join('\n');
  const result = evaluateGroboRoute(text);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('REACH_HUMAN_ONLY_WEAK'), JSON.stringify(codes(result)));
});

test('不合格例: 前もっての試しの依頼で登録の語が無い → (a)(b) がそろっていても差し戻し', t => {
  const text = [INCIDENT_98.split('\n')[1], ROUTES_OK, HUMAN_ONLY_OTP].join('\n');
  const result = evaluateGroboRoute(text);
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['REACH_PRECHECK_ASK'], JSON.stringify(codes(result)));
  const run = runCli(tempFile(t, text));
  assert.equal(run.status, 2);
});

// --- 合格（対象外）例 ---

test('合格（対象外）: 「グロボに確認して」型のAI宛ては検出しない', () => {
  const text = 'グロボに、PayPay銀行のビジネス口座へログインできるか確認してください。';
  const result = evaluateGroboRoute(text);
  assert.deepEqual(result.asks, []);
  assert.equal(result.ok, true);
});

test('合格（対象外）: 報告だけの文は検出しない', () => {
  const text = 'PayPay銀行のビジネス口座へ、保存ログインでログインできることを確認しました。';
  assert.deepEqual(detectPcOpAsks(text), []);
  assert.equal(evaluateGroboRoute(text).ok, true);
});

test('合格（対象外）: 一回きりの初回登録の依頼（3経路＋人のみつき）は合格', () => {
  const text = ['保存ログインの初回登録を今のうちにしておいていただけますか？', ROUTES_OK, '【到達経路】人のみ: 金さんのスマホに届く本人確認'].join('\n');
  const result = evaluateGroboRoute(text);
  assert.equal(result.ok, true, JSON.stringify(codes(result)));
});

// --- parseReachRoutes / evaluateReachCheck の単体 ---

test('parseReachRoutes: 種類・対象・結果・時刻・理由と人のみ行を解析する', () => {
  const routes = parseReachRoutes(['【到達経路】他席 015 結果: 失敗 12:50 015のブラウザでは二段階認証で止まる', HUMAN_ONLY_OTP].join('\n'));
  assert.equal(routes.length, 2);
  assert.deepEqual(routes[0], {
    raw: '【到達経路】他席 015 結果: 失敗 12:50 015のブラウザでは二段階認証で止まる',
    humanOnly: false, type: '他席', target: '015', result: '失敗', at: '12:50',
    reason: '015のブラウザでは二段階認証で止まる',
  });
  assert.equal(routes[1].humanOnly, true);
  assert.equal(routes[1].reason, 'ワンタイムパスワードの入力画面（アプリ承認）');
});

test('reachBlockComplete: 過去記録は3種類目（ブラウザ実地・他席）の代わりにはならない', () => {
  const text = [
    '【到達経路】保存ログイン X 結果: 成功 12:40 開けた',
    '【到達経路】ノウハウ表 X 結果: 無し 12:42 該当する手順の記録が無い',
    '【到達経路】過去記録 X 結果: 成功 12:43 過去の実行記録どおり開けた',
    '【到達経路】人のみ: SMSの本人確認',
  ].join('\n');
  const routes = parseReachRoutes(text);
  assert.equal(routes[2].type, '過去記録');
  assert.equal(reachBlockComplete(routes), false, '(a) はブラウザ実地か他席の行を要求する');
});

test('reachBlockComplete: 結果の無い行は (a) の行として数えない', () => {
  const text = [
    '【到達経路】保存ログイン X 結果: 成功 12:40 開けた',
    '【到達経路】ノウハウ表 X 結果: 成功 12:42 開けた',
    '【到達経路】ブラウザ実地 X まだ試していない',
    '【到達経路】人のみ: SMSの本人確認',
  ].join('\n');
  assert.equal(reachBlockComplete(parseReachRoutes(text)), false);
});

test('evaluateReachCheck: reach-check が0件のときは問わない（従来の判定のまま）', () => {
  const result = evaluateReachCheck('ダブルクリックしてください。');
  assert.equal(result.asked, false);
  assert.equal(result.ok, true);
  assert.deepEqual(result.findings, []);
});

// -- 事故#98 誤検知対策：レビュー依頼を reach-check にしない --

test('誤検知対策: 「送ってよいか確認していただけますか？」→ reach-check にしない', () => {
  const asks = detectPcOpAsks('伊藤さんへの文面を下に貼りました。この内容で送ってよいか確認していただけますか？');
  assert.equal(asks.length, 0, JSON.stringify(asks));
});

test('誤検知対策: 「金額を確認してください」→ reach-check にしない', () => {
  const asks = detectPcOpAsks('見積の金額（税込 132,000円）を確認してください。');
  assert.equal(asks.length, 0, JSON.stringify(asks));
});

test('誤検知対策: 「間違いがないかチェックしていただけますか？」→ reach-check にしない', () => {
  const asks = detectPcOpAsks('下書きの日程に間違いがないかチェックしていただけますか？');
  assert.equal(asks.length, 0, JSON.stringify(asks));
});

// -- 事故#98 本来の差し戻し対象は引き続き reach-check --

test('差し戻し維持: 「開けるか見ておいてください」→ reach-check', () => {
  const asks = detectPcOpAsks('共有したスプレッドシートが開けるか見ておいてください。');
  assert.equal(asks.length, 1);
  assert.equal(asks[0].kind, 'reach-check');
});

test('差し戻し維持: 「サイトに入れるか確認していただけますか？」→ reach-check（入れるかは hard）', () => {
  const asks = detectPcOpAsks('楽天銀行のサイトに入れるか確認していただけますか？');
  assert.equal(asks.length, 1);
  assert.equal(asks[0].kind, 'reach-check');
});

test('差し戻し維持: 「残高が見られるか確認してください」→ reach-check（残高はアクセス語）', () => {
  const asks = detectPcOpAsks('アプリで残高が見られるか確認してください。');
  assert.equal(asks.length, 1);
  assert.equal(asks[0].kind, 'reach-check');
});

test('差し戻し維持: CLI で本来の差し戻し対象 3件が exit 2', t => {
  for (const text of [
    '共有したスプレッドシートが開けるか見ておいてください。',
    '楽天銀行のサイトに入れるか確認していただけますか？',
    'アプリで残高が見られるか確認してください。',
  ]) {
    const result = evaluateGroboRoute(text);
    assert.equal(result.ok, false);
    const run = runCli(tempFile(t, text));
    assert.equal(run.status, 2);
  }
});
