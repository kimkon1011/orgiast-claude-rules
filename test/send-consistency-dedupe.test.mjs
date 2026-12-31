import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSendConsistency, similarity } from '../tools/lib/send-consistency.mjs';

// 実際の job-refresh DM 本文テンプレ（求人名・URL・追記行のみ差し替え）
const templateA = `辻有香さん、求人情報の再更新を1件お願いします。
対象求人：イベントの映像オペレーター
公開URL：https://en-gage.net/orgiast/work_3327686/

ログインURL: https://en-gage.net/c/orgiast/login
ログインID: orgiast.tjk

変更箇所：仕事内容の冒頭（1行目）に追記

完了の目安：
・冒頭1行目の追記を確認　→「更新しました」の返信をくださったら完了です。

注意：
Bot ではなく金から直接返信しています。辻さんから来た返信も金が直接読んで対応します。`;

const templateB = `辻有香さん、求人情報の再更新を1件お願いします。
対象求人：イベント清掃スタッフ
公開URL：https://en-gage.net/orgiast/work_7553535/

ログインURL: https://en-gage.net/c/orgiast/login
ログインID: orgiast.tjk

変更箇所：仕事内容の冒頭（1行目）に追記

完了の目安：
・冒頭1行目の追記を確認　→「更新しました」の返信をくださったら完了です。

注意：
Bot ではなく金から直接返信しています。辻さんから来た返信も金が直接読んで対応します。`;

const fourteenDaysAgo = new Date(Date.now() - 1 * 86400000).toISOString(); // 1日前（14日以内）

test('回帰ガード: dedupeKey 無しでは従来どおり本文類似度0.8超で DUP_ALREADY_SENT', () => {
  // 事前確認: 別の求人でも類似度が0.8を超えることを確認
  const sim = similarity(templateA, templateB);
  assert.ok(sim >= 0.8, `similarity(${sim}) < 0.8 — テスト前提が崩れています。テンプレを調整してください`);

  const result = checkSendConsistency({
    channel: 'discord',
    to: '辻有香',
    text: templateA,
    sentHistory: [{
      to: '辻有香',
      text: templateB,
      at: fourteenDaysAgo,
    }],
  });
  const codes = result.findings.map(f => f.code);
  assert.ok(codes.includes('DUP_ALREADY_SENT'), `DUP_ALREADY_SENT が出るべき: ${codes.join(', ')}`);
});

test('dedupeKey 経路: 別キーなら誤判定が消える（similarity > 0.8 でも）', () => {
  // 事前確認: 類似度が0.8を超える
  const sim = similarity(templateA, templateB);
  assert.ok(sim >= 0.8, `similarity(${sim}) < 0.8 — テスト前提が崩れています`);

  const result = checkSendConsistency({
    channel: 'discord',
    to: '辻有香',
    text: templateA,
    dedupeKey: 'work_3327686:2026-11-27',
    sentHistory: [{
      to: '辻有香',
      text: templateB,
      at: fourteenDaysAgo,
      dedupeKey: 'work_7553535:2026-11-26',
    }],
  });
  const codes = result.findings.map(f => f.code);
  assert.ok(result.ok, `DUP_ALREADY_SENT が出てはいけない: ${codes.join(', ')}`);
  assert.ok(!codes.includes('DUP_ALREADY_SENT'), `DUP_ALREADY_SENT が出ている: ${codes.join(', ')}`);
});

test('dedupeKey 経路: 同キーなら本物の重複として DUP_ALREADY_SENT', () => {
  const result = checkSendConsistency({
    channel: 'discord',
    to: '辻有香',
    text: templateA,
    dedupeKey: 'work_3327686:2026-11-27',
    sentHistory: [{
      to: '辻有香',
      text: templateA,
      at: fourteenDaysAgo,
      dedupeKey: 'work_3327686:2026-11-27',
    }],
  });
  const codes = result.findings.map(f => f.code);
  assert.ok(codes.includes('DUP_ALREADY_SENT'), `DUP_ALREADY_SENT が出るべき: ${codes.join(', ')}`);
});