import test from 'node:test'; import assert from 'node:assert/strict';
import { assertNoUserTaskDelegation, checkUserTaskDelegation, findOwnTaskDelegation } from './user-task-delegation-gate.mjs';

const codes = result => result.findings.map(f => f.code);

test('2026-12-13 の事故文（テグス購入の横流し＋費用の付け替え）を止める', () => {
  const body = 'テグスを追加で購入していただけますでしょうか。費用はご請求いただければお支払いいたします。';
  const result = checkUserTaskDelegation({ draft: body });
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('OWN_TASK_DELEGATED'), `OWN_TASK_DELEGATED が無い: ${codes(result)}`);
  assert.ok(codes(result).includes('COST_SHIFTED'), `COST_SHIFTED が無い: ${codes(result)}`);
  let error;
  try { assertNoUserTaskDelegation(body, { env: {} }); } catch (e) { error = e; }
  assert.ok(error, 'assertNoUserTaskDelegation が例外を投げていない');
  assert.equal(error.code, 'USER_TASK_DELEGATION_BLOCKED');
  assert.ok(error.message.includes('ユーザーから受けた依頼は AI が実行する（kim 2026-12-13）'));
  assert.ok(error.message.includes('購入・手配・支払い・調査は AI が自分で行い、結果だけ伝える文面に直す'));
  assert.ok(error.message.includes('人にしかできない依頼（現地作業・本人確認・現物の状態確認）だけ [HUMAN-ONLY: 理由] を付けて再送'));
  assert.deepEqual(error.findings, result.findings);
});

test('残り資材の返却時期を聞く文面は通る', () => {
  const body = '残りの資材について、返却の時期を教えてください。こちらで引き取りの手続きを進めます。';
  assert.deepEqual(findOwnTaskDelegation(body), []);
  assert.equal(assertNoUserTaskDelegation(body, { env: {} }).ok, true);
});

test('AI が手配を済ませた結果だけを伝える文面は通る', () => {
  const body = 'テグスは当方で発注済みです。12/16 に倉庫へ届く予定です。';
  assert.equal(checkUserTaskDelegation({ draft: body }).ok, true);
  assert.equal(assertNoUserTaskDelegation(body, { env: {} }).ok, true);
});

test('[HUMAN-ONLY] 付きの現物確認依頼は通る', () => {
  const body = '[HUMAN-ONLY: 現物の状態確認] 倉庫のテグスの残量を目視で数えて、購入が必要かを教えてください。';
  assert.equal(checkUserTaskDelegation({ draft: body }).ok, true);
  assert.equal(assertNoUserTaskDelegation(body, { env: {}, purpose: '残り資材の返却時期の確認' }).ok, true);
});

test('purpose と無関係な購入用件の混入は TOPIC_MIXED', () => {
  const body = '返却の時期だけ教えてください。あわせてテグスの購入もお願いします。';
  const result = checkUserTaskDelegation({ draft: body, purpose: '残り資材の返却時期の確認' });
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('TOPIC_MIXED'), `TOPIC_MIXED が無い: ${codes(result)}`);
  const mixed = result.findings.find(f => f.code === 'TOPIC_MIXED');
  assert.equal(mixed.verb, '購入');
  assert.ok(mixed.sentence.includes('テグスの購入'));
});

test('purpose にその動詞があれば TOPIC_MIXED にしない', () => {
  const result = checkUserTaskDelegation({ draft: 'テグスの購入は当方で進めます。', purpose: 'テグスの購入状況の共有' });
  assert.equal(result.ok, true);
});

test('用件がずれていても結果報告だけなら TOPIC_MIXED にしない', () => {
  const body = 'テグスは当方で追加発注しました。12/16 に倉庫へ届く予定です。費用は当方で負担します。';
  const result = checkUserTaskDelegation({ draft: body, purpose: '残り資材の返却時期の確認' });
  assert.equal(result.ok, true, `誤検知: ${JSON.stringify(result.findings)}`);
});

test('purpose 未指定なら TOPIC_MIXED は検知しない', () => {
  const result = checkUserTaskDelegation({ draft: 'テグスの購入は当方で進めます。' });
  assert.deepEqual(codes(result), []);
});

test('ORGIAST_USER_TASK_GATE=0 で無効', () => {
  const body = 'テグスを追加で購入していただけますでしょうか。費用はご請求いただければお支払いいたします。';
  const result = assertNoUserTaskDelegation(body, { env: { ORGIAST_USER_TASK_GATE: '0' } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.findings, []);
});

test('assertNoHandback 経由でも横流しを先に止める（HANDBACK_BLOCKED ではなく USER_TASK_DELEGATION_BLOCKED）', async () => {
  const { assertNoHandback } = await import('./handback-guard.mjs');
  const body = 'テグスを追加で購入していただけますでしょうか。費用はご請求いただければお支払いいたします。';
  let error;
  try { assertNoHandback(body, { env: {}, temaMode: 'warn', dryRun: true }); } catch (e) { error = e; }
  assert.equal(error?.code, 'USER_TASK_DELEGATION_BLOCKED');
});

test('assertNoHandback の purpose 省略時は TOPIC_MIXED を出さない（既存呼び出しを壊さない）', async () => {
  const { assertNoHandback } = await import('./handback-guard.mjs');
  assert.equal(assertNoHandback('テグスの購入は当方で進めます。', { env: {}, temaMode: 'warn', dryRun: true }).ok, true);
});

test('[HUMAN-ONLY] 付きは assertNoHandback 経由でも通る', async () => {
  const { assertNoHandback } = await import('./handback-guard.mjs');
  const body = '[HUMAN-ONLY: 現物の状態確認] 倉庫のテグスの残量を目視で数えて、購入が必要かを教えてください。';
  assert.equal(assertNoHandback(body, { env: {}, temaMode: 'warn', dryRun: true }).ok, true);
});
