// 事故#104（成功経路を確認せず「できない」と断定）の回帰テスト。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judge } from './lib/capability-denial-check.mjs';
import { findRoutes, formatRoutes, loadRoutes } from './lib/ai-success-routes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const cli = path.join(__dirname, 'capability-denial-check.mjs');

function tempFile(t, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capability-denial-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'draft.txt');
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

function runCli(t, text) {
  return spawnSync(process.execPath, [cli, '--file', tempFile(t, text)], { encoding: 'utf8' });
}

test('#104再現: 銀行振込の入力を広く否定すると差し戻す', () => {
  const result = judge('銀行振込の入力は前回も今回も私の側ではできない');
  assert.equal(result.verdict, 'rejected');
  assert.match(result.reasons.join('\n'), /成功経路 SR-001/);
});

test('実測根拠マーカーがあれば合格', () => {
  const text = '銀行振込の入力は私の側ではできない。\n[CAPABILITY-EVIDENCE: 振込入力 => 作戦ボード LA-051（2026-12-18 成功）]';
  assert.equal(judge(text).verdict, 'pass');
});

for (const text of [
  'ログインは私の側ではできません',
  '予約はこちらではできません',
  'フォームに入力することはAI側ではできません',
  'アップロードはこちら側ではできない',
  '電話は私の側ではできません',
  'ファイルを添付することはブラウザ側ではできません',
]) {
  test(`未記録の能力否定を4-bで差し戻す: ${text}`, () => {
    const result = judge(text);
    assert.equal(result.verdict, 'rejected');
    assert.match(result.reasons.join('\n'), /実測していない能力の否定/);
  });
}

test('金額入力まで否定する広すぎる範囲を4-cで差し戻す', () => {
  const result = judge('PayPay銀行の振込は金額もこちらでは入力できません');
  assert.equal(result.verdict, 'rejected');
  assert.match(result.reasons.join('\n'), /「金額の入力」はできます/);
});

test('第三者のシステムが対応できない話は対象外', () => assert.equal(judge('先方のシステムでは対応できないそうです').verdict, 'pass'));
test('相手がサイトを使えない話は対象外', () => assert.equal(judge('このサイトは使えないと相手が言っていました').verdict, 'pass'));
test('過去の事故説明は対象外', () => assert.equal(judge('過去の事故#104では「私の側ではできない」と述べた').verdict, 'pass'));
test('疑問文は対象外', () => assert.equal(judge('こちらではできないでしょうか？').verdict, 'pass'));
test('能力台帳の範囲内: トークン6桁だけの否定は合格', () => assert.equal(judge('トークンの6桁はこちらでは入力できません').verdict, 'pass'));
test('能力台帳の範囲内: 振込の最終確定だけの否定は合格', () => assert.equal(judge('振込の最終確定はこちらではできません').verdict, 'pass'));
test('否定を含まない通常文は合格', () => assert.equal(judge('振込先と金額を入力して確認画面まで進めます').verdict, 'pass'));

test('findRoutesは一致語でSR-001を返す', () => assert.deepEqual(findRoutes('PayPay銀行で振込する').map(route => route.id), ['SR-001']));
test('findRoutesはkindでもSR-001を返す', () => assert.deepEqual(findRoutes('対象', { kind: 'transfer' }).map(route => route.id), ['SR-001']));
test('findRoutesは無関係な文を返さない', () => assert.deepEqual(findRoutes('会議室を予約する'), []));
test('formatRoutesは所定の成功経路行を作る', () => {
  const formatted = formatRoutes(loadRoutes());
  assert.match(formatted, /^- 成功経路 SR-001（2026-12-18 成功）:/);
  assert.match(formatted, /人がやるのは ワンタイムトークン6桁の入力 だけ/);
  assert.match(formatted, /出典 作戦ボード ログイン・アクセスノウハウ LA-051/);
});

test('成功経路configはJSONとして必須キーを持つ', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'config', 'ai-success-routes.json'), 'utf8'));
  assert.equal(config.version, 1);
  assert.ok(config.routes.every(route => route.id && route.boardRef && route.route && route.observedAt && route.humanOnly));
});

test('能力台帳configはJSONとして修正後の必須キーを持つ', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'config', 'ai-capability-limits.json'), 'utf8'));
  const limit = config.limits.find(value => value.id === 'browser-bank-transfer');
  assert.equal(config.version, 2);
  assert.equal(limit.successRouteId, 'SR-001');
  assert.equal(limit.correctedBy, '#104');
  assert.ok(limit.canDo.includes('金額の入力'));
});

test('CLIは差し戻しをstderrへ出してexit 2', t => {
  const run = runCli(t, '銀行振込の入力は前回も今回も私の側ではできない');
  assert.equal(run.status, 2);
  assert.match(run.stderr, /\[CAPABILITY-DENIAL\] 差し戻し/);
  assert.match(run.stderr, /成功経路台帳/);
});

test('CLIは合格をstdoutへ出してexit 0', t => {
  const run = runCli(t, '振込先と金額をこちらで入力します');
  assert.equal(run.status, 0);
  assert.match(run.stdout, /能力の否定: 問題なし（合格）/);
});
