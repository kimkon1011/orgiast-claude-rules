import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectUserOperation, evaluateUserBurden, parsePreflight } from './user-burden-preflight.mjs';
import { evaluateClaim, buildClaimNotice } from './claim-gate.mjs';
import { loadRoutes, formatRoutes } from './ai-success-routes.mjs';

const routes = loadRoutes();
const request = 'カシカシにログインしてください。';
const retry = 'SR-002 を 12/27 06:43 に再試行 → パスワード欄で停止';
const start = request + '\n【頼む前の洗い出し】\n対象: カシカシ\n成功経路の記録: ';
const complete = start + retry + `
マニュアル：ログイン情報を確認済み
保管庫: 検索結果0件
別ブラウザ・別アカウント: 認証で拒否
別のAI・別PC: グロボでも同じ画面で停止`;

test('実文と類似依頼は操作依頼として検出し、該当経路だけを案内', () => {
  const cases = JSON.parse(fs.readFileSync(new URL('../fixtures/claim-gate/cases.json', import.meta.url)));
  const ids = ['SR-002', 'SR-002', 'SR-002', 'SR-002', null, 'SR-003', 'SR-004', null];
  for (const [i, id] of ids.entries()) {
    const result = evaluateClaim(cases.find(c => c.id === 'burden-' + (i + 1)).text);
    assert.ok(result.claims.some(c => c.kind === 'USER_OPERATION'));
    assert.equal(result.missing.length, 5);
    assert.equal(result.nextRoutes[0]?.split(' ')[0] ?? null, id);
    assert.match(buildClaimNotice(result), /【頼む前の洗い出し】/);
  }
  assert.match(buildClaimNotice(evaluateClaim(request)), /SR-002.*グロボ/);
  const { claims, ...saved } = evaluateClaim(request);
  assert.match(buildClaimNotice(saved), /【頼む前の洗い出し】/);
  assert.match(formatRoutes(routes), /本人の操作は不要/);
});

test('操作依頼の言い換えと正当な承認、案内、引用を区別', () => {
  for (const s of ['一点だけお願い。アプリを開く', 'カードが使えます', 'パスワードを入力すれば続けられます',
    'こちらで止まっています。スマホのブラウザでリンクを開いてください', '承認をタップしてください', '認証コードを読み取ってください', 'アカウントを追加していただけますか']) {
    assert.equal(detectUserOperation(s).length, 1, s);
  }
  for (const s of ['送ってよいですか', '支払いを承認しますか', '契約・削除・権限変更を進めてよいですか',
    'https://example.org を kim@orgiast.jp で開いてください', 'グロボがログインし、送信済みです',
    'スマホのブラウザでこのURLを開いてください', 'ログインしてくださいというルールです', 'ログインは不要です', 'ログインは頼みません', '手順書ではログインしてくださいと説明しています',
    '「ログインしてください」', '> ' + request, '```text\n' + request + '\n```']) {
    assert.equal(evaluateClaim(s).decision, 'PASS', s);
  }
});

test('成功経路の再試行と5項目の結果は独立して検査する', () => {
  assert.equal(evaluateClaim(complete).decision, 'PASS');
  for (const value of ['記録なし', '記録なし（引いた場所: 台帳）', 'SR-003 06:43 失敗', 'SR-002 再試行で拒否', 'SR-002 06:43 再試行']) {
    assert.ok(evaluateClaim(complete.replace(retry, value)).reasons.includes('成功経路があるのに頼んでいる'), value);
  }
  for (const value of ['', '未確認', '未試行', '不明', 'なし', 'これから確認', '試行が残っている', 'グロボ']) {
    const text = complete.replace('グロボでも同じ画面で停止', value);
    assert.deepEqual(parsePreflight(text).missing, ['別のAI・別PC']);
    assert.equal(evaluateClaim(text).decision, 'BLOCK');
  }
  const other = complete.replaceAll('カシカシ', 'サンプル予約').replace(retry, '記録なし（引いた場所: 台帳）').replace('検索結果0件', '対象外（公開情報）');
  assert.equal(evaluateClaim(other).decision, 'PASS');
  assert.equal(evaluateUserBurden('別名にログインしてください', { routes: [{ ...routes[1], aliases: ['別名'] }] }).nextRoutes.length, 2);
  assert.equal(evaluateClaim('原因は障害です。' + request).missing.length, 8);
});

function temp(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'burden-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

test('台帳の欠損・破損時も5項目は検査', t => {
  const file = path.join(temp(t), 'routes.json');
  for (const data of [null, '{', '{"routes":{}}', '[null]']) {
    if (data) fs.writeFileSync(file, data);
    const result = evaluateClaim(request, { routes: loadRoutes(file) });
    assert.equal(result.missing.length, 5);
    assert.deepEqual(result.nextRoutes, []);
  }
});

test('受信箱CLIは既知の経路の再試行がないaskだけを未保存にする', t => {
  const home = temp(t);
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'cost-reporter.env'), 'REPORTER_LABEL=kim-PC');
  fs.writeFileSync(path.join(dir, 'fleet-pc-map.json'), JSON.stringify({ 'kim-PC': { account: 'kim@orgiast.jp' } }));
  const file = path.join(home, 'body');
  const cli = fileURLToPath(new URL('../kim-inbox.mjs', import.meta.url));
  function run(text, kind = 'ask') {
    fs.writeFileSync(file, text);
    return spawnSync(process.execPath, [cli, '--add', '--kind', kind, '--body-file', file],
      { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_HOME: home } });
  }
  const blocked = run(request);
  assert.equal(blocked.status, 2, blocked.stderr);
  assert.match(blocked.stderr, /成功経路があるのに頼んでいる.*\nSR-002/);
  assert.equal(fs.existsSync(path.join(dir, 'kim-inbox')), false);
  for (const result of [run('送ってよいですか？'), run('サンプル予約にログインしてください。'), run(start + retry), run(request, 'info')]) {
    assert.equal(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(path.join(dir, 'kim-inbox', JSON.parse(result.stdout).id + '.json')));
  }
});
