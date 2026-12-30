// FILE: tools/retry-gate.test.mjs
// K-062・事故86 retry-gate のテスト。ネットワークなし。台帳は一時ディレクトリの --log。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'retry-gate.mjs');

function tmpLog() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retry-gate-test-'));
  return path.join(dir, 'attempts.jsonl');
}

function run(log, ...args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, '--log', log, '--json'], {
    encoding: 'utf8',
  });
  return r;
}

function parseJson(r) {
  const line = (r.stdout || '').trim().split('\n').filter(Boolean).pop() || '';
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function readLog(log) {
  try {
    return fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

const Y = 'yodobashi.com';
const LOGIN = 'login-post';
const WALL = 'Akamai Access Denied';
const COND = ['--browser', 'chrome', '--network', 'office', '--input', 'keyboard'];

// 1. 初回の try（失敗記録なし・--changed なし）→ exit 0
test('1: 初回の try は --changed なしで通る', () => {
  const log = tmpLog();
  const r = run(log, 'try', '--service', Y, '--route', LOGIN, ...COND);
  assert.equal(r.status, 0, r.stderr);
  const j = parseJson(r);
  assert.equal(j.ok, true);
});

// 2. fail のあと同じ3条件・--changed なし → exit 2、reject 記録
test('2: 失敗後に --changed なしは差し戻し（reject が残る）', () => {
  const log = tmpLog();
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN, ...COND).status, 0);
  assert.equal(run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  const r = run(log, 'try', '--service', Y, '--route', LOGIN, ...COND);
  assert.equal(r.status, 2);
  const j = parseJson(r);
  assert.match(j.reason, /前回と何を変えたか/);
  const events = readLog(log);
  assert.equal(events.filter((e) => e.event === 'reject').length, 1);
});

// 3. 同じ3条件で --changed を付けても exit 2、reason に「条件」
test('3: 3条件が同じなら --changed があっても差し戻し', () => {
  const log = tmpLog();
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN, ...COND).status, 0);
  assert.equal(run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  const r = run(log, 'try', '--service', Y, '--route', LOGIN, ...COND, '--changed', 'もう一度');
  assert.equal(r.status, 2);
  const j = parseJson(r);
  assert.match(j.reason, /条件/);
});

// 4. network だけ変えて --changed 付き → exit 0
test('4: 条件を変えて --changed 付きなら通る', () => {
  const log = tmpLog();
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN, ...COND).status, 0);
  assert.equal(run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  const r = run(log, 'try', '--service', Y, '--route', LOGIN,
    '--browser', 'chrome', '--network', 'tethering', '--input', 'keyboard',
    '--changed', 'ネットワークを社内回線→テザリングに変更');
  assert.equal(r.status, 0, r.stderr);
});

// 5. 同じ壁2回 → result closed:true。続く try は exit 2（reason に「switch」）
test('5: 同じ壁2回で終了、switch 記録まで try は差し戻し', () => {
  const log = tmpLog();
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN, ...COND).status, 0);
  assert.equal(run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN,
    '--browser', 'chrome', '--network', 'tethering', '--input', 'keyboard',
    '--changed', 'ネットワークを変更').status, 0);
  const r2 = run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL);
  assert.equal(r2.status, 0);
  const j2 = parseJson(r2);
  assert.equal(j2.closed, true);
  const r3 = run(log, 'try', '--service', Y, '--route', LOGIN,
    '--browser', 'firefox', '--network', 'tethering', '--input', 'paste',
    '--changed', 'ブラウザと入力方法を変更');
  assert.equal(r3.status, 2);
  assert.match(parseJson(r3).reason, /switch/);
});

// 6. switch → exit 0、to が残る。以後 try は exit 2（reason に切替先）
test('6: switch 記録後は try が切替先つきで差し戻される', () => {
  const log = tmpLog();
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN, ...COND).status, 0);
  assert.equal(run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN,
    '--browser', 'chrome', '--network', 'tethering', '--input', 'keyboard',
    '--changed', 'ネットワーク変更').status, 0);
  assert.equal(run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  const to = '金さんが見ている間に端末で直接ログインしてもらい同じセッションで続ける';
  const rs = run(log, 'switch', '--service', Y, '--route', LOGIN, '--to', to, '--reason', '同じ壁2回');
  assert.equal(rs.status, 0, rs.stderr);
  const events = readLog(log);
  const sw = events.find((e) => e.event === 'switch');
  assert.ok(sw);
  assert.equal(sw.to, to);
  const r = run(log, 'try', '--service', Y, '--route', LOGIN,
    '--browser', 'firefox', '--network', 'tethering', '--input', 'paste', '--changed', '全部変更');
  assert.equal(r.status, 2);
  assert.match(parseJson(r).reason, /金さんが見ている間に端末で直接ログイン/);
});

// 7. 壁の表記ゆれ（"akamai  access denied"）も同じ壁
test('7: 壁の表記ゆれを同じ壁として数える', () => {
  const log = tmpLog();
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN, ...COND).status, 0);
  assert.equal(run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN,
    '--browser', 'chrome', '--network', 'tethering', '--input', 'keyboard',
    '--changed', 'ネットワーク変更').status, 0);
  const r2 = run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', 'akamai  access denied');
  assert.equal(r2.status, 0);
  assert.equal(parseJson(r2).closed, true);
});

// 8. report: 到達点なし → exit 2。reach 後 → exit 0、1行の出力
test('8: report は到達点（引数または reach 記録）が必須', () => {
  const log = tmpLog();
  const r1 = run(log, 'report', '--task', 'yodobashi-payment', '--progress', 'カートから決済確認画面まで到達', '--remaining', 'CVV入力のみ');
  assert.equal(r1.status, 2);
  assert.match(parseJson(r1).reason, /到達点/);
  assert.equal(run(log, 'reach', '--task', 'yodobashi-payment',
    '--reach-point', '決済確認画面（CVVのみ空欄）',
    '--session-at', 'Chrome プロファイル work-01',
    '--resume-route', 'ログイン済みトップ→カート→決済確認画面').status, 0);
  const r2 = run(log, 'report', '--task', 'yodobashi-payment', '--progress', 'カートから決済確認画面まで到達', '--remaining', 'CVV入力のみ');
  assert.equal(r2.status, 0, r2.stderr);
  const j = parseJson(r2);
  assert.match(j.line, /前進: /);
  assert.match(j.line, /残り1点: /);
  assert.match(j.line, /到達点: /);
});

// 9. report --text-file の回数中心表現を差し戻す
test('9: 報告本文の回数中心の表現は差し戻し', () => {
  const log = tmpLog();
  assert.equal(run(log, 'reach', '--task', 'yodobashi-payment',
    '--reach-point', '決済確認画面', '--session-at', 'Chrome work-01', '--resume-route', 'トップ→カート→決済確認').status, 0);
  const dir = path.dirname(log);
  const f1 = path.join(dir, 'r1.txt');
  fs.writeFileSync(f1, 'ログインを5回試しましたが通りませんでした');
  const r1 = run(log, 'report', '--task', 'yodobashi-payment', '--progress', '決済確認画面まで到達', '--remaining', 'CVVのみ', '--text-file', f1);
  assert.equal(r1.status, 2);
  assert.match(parseJson(r1).reason, /回数/);
  const f2 = path.join(dir, 'r2.txt');
  fs.writeFileSync(f2, '再試行3回でも同じ壁でした');
  const r2 = run(log, 'report', '--task', 'yodobashi-payment', '--progress', '決済確認画面まで到達', '--remaining', 'CVVのみ', '--text-file', f2);
  assert.equal(r2.status, 2);
});

// 10. resume: reach なし → exit 2。あり → exit 0 で再開経路
test('10: resume は reach 記録が必要', () => {
  const log = tmpLog();
  const r1 = run(log, 'resume', '--task', 'yodobashi-payment');
  assert.equal(r1.status, 2);
  assert.match(parseJson(r1).reason, /到達点/);
  assert.equal(run(log, 'reach', '--task', 'yodobashi-payment',
    '--reach-point', '決済確認画面', '--session-at', 'Chrome work-01',
    '--resume-route', 'ログイン済みトップ→カート→決済確認画面').status, 0);
  const r2 = run(log, 'resume', '--task', 'yodobashi-payment');
  assert.equal(r2.status, 0);
  assert.match(parseJson(r2).message, /ログイン済みトップ→カート→決済確認画面/);
});

// 11. 必須引数の欠落 → exit 2
test('11: 必須引数の欠落は exit 2', () => {
  const log = tmpLog();
  const r1 = run(log, 'try', '--service', Y, '--route', LOGIN, '--browser', 'chrome', '--network', 'office');
  assert.equal(r1.status, 2);
  assert.equal(readLog(log).length, 0); // 必須欠落は台帳に書かない
  const r2 = run(log, 'reach', '--task', 't1', '--reach-point', '画面A', '--session-at', 'Chrome');
  assert.equal(r2.status, 2);
  // reach の欠落は reject が記録される
  assert.ok(readLog(log).some((e) => e.event === 'reject' && e.kind === 'reach'));
});

// 12. 別 service の失敗は影響しない
test('12: 別 service の失敗は yodobashi.com の try に影響しない', () => {
  const log = tmpLog();
  assert.equal(run(log, 'try', '--service', 'rakuten.co.jp', '--route', LOGIN, ...COND).status, 0);
  assert.equal(run(log, 'result', '--service', 'rakuten.co.jp', '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  const r = run(log, 'try', '--service', Y, '--route', LOGIN, ...COND);
  assert.equal(r.status, 0, r.stderr);
});

// status が動く
test('status: 経路ごとの集計を出す', () => {
  const log = tmpLog();
  assert.equal(run(log, 'try', '--service', Y, '--route', LOGIN, ...COND).status, 0);
  assert.equal(run(log, 'result', '--service', Y, '--route', LOGIN, '--outcome', 'fail', '--wall', WALL).status, 0);
  const r = run(log, 'status', '--service', Y);
  assert.equal(r.status, 0);
  const j = parseJson(r);
  assert.equal(j.routes.length, 1);
  assert.equal(j.routes[0].tries, 1);
  assert.equal(j.routes[0].fails, 1);
});
