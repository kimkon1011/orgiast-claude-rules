import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { judgeInstruction, classifyRecipient, decideMode, judgeCorrection, deadlinePolicy } from './lib/send-instruction-judge.mjs';

const config = JSON.parse(fs.readFileSync(new URL('../config/send-instruction-judge.json', import.meta.url), 'utf8'));
const accident = '伊藤さんに個人でLINEでまず、各メンバーごとに月給と時給の判断があり、河本さんのみ月給でそれ以外は時給にする形でよいかを聞いてもらえますか？それぞれ月給時給にした時の金額が分かれば書いて';

test('事故#97 は社内1対1の送信指示として即送信', () => {
  const judged = judgeInstruction(accident, { config, deadlineToday: true });
  assert.equal(judged.kind, 'send_instruction'); assert.equal(judged.recipientName, '伊藤'); assert.equal(judged.recipientCount, 1);
  assert.equal(judged.channel, 'line'); assert.ok(judged.requestedItems.includes('amount')); assert.ok(judged.conditionalItems.includes('amount')); assert.equal(judged.deadlineToday, true);
  const recipientClass = classifyRecipient(judged.recipientName, { channel: judged.channel, recipientCount: judged.recipientCount, config });
  assert.equal(recipientClass, 'internal_1to1'); assert.equal(decideMode(judged, recipientClass).mode, 'send_now');
  assert.equal(deadlinePolicy({ mode: 'send_now', deadlineToday: true, now: '2026-12-19T00:00:00Z' }).action, 'send_now');
});

test('確認依頼・社外メール・グループ・新規約束・中身なしを安全側に分ける', () => {
  let j = judgeInstruction('伊藤さんに送る文面を作って見せて', { config });
  assert.equal(j.kind, 'review_request'); assert.equal(decideMode(j, 'internal_1to1').mode, 'present_first');
  j = judgeInstruction('山田商事の佐藤様にメールで見積の件を伝えて', { config });
  assert.equal(j.kind, 'send_instruction'); assert.equal(decideMode(j, classifyRecipient(j.recipientName, { channel: j.channel, recipientCount: j.recipientCount, config })).mode, 'present_first');
  j = judgeInstruction('制作グループに明日の集合時間を伝えて', { config });
  assert.equal(classifyRecipient(j.recipientName, { recipientCount: j.recipientCount, config }), 'group'); assert.equal(decideMode(j, 'group').mode, 'present_first');
  j = judgeInstruction('伊藤さんと田中さんに明日の集合時間を伝えて', { config });
  assert.equal(j.kind, 'send_instruction'); assert.equal(j.recipientCount, 2); assert.equal(decideMode(j, 'multi').mode, 'present_first');
  j = judgeInstruction('伊藤さんに来月から月給30万円にすると伝えて', { config });
  assert.equal(decideMode(j, 'internal_1to1', { newCommitments: true }).mode, 'present_first');
  j = judgeInstruction('伊藤さんに', { config }); assert.equal(j.kind, 'none'); assert.equal(decideMode(j, 'internal_1to1').mode, 'ask');
});

test('確認済みの金額補足だけは修正して送れる', () => {
  const instruction = judgeInstruction(accident, { config });
  const original = '伊藤さん\n各メンバーについて、月給と時給のどちらでよいか確認してください。\n河本さんのみ月給、それ以外は時給の形でよいでしょうか。';
  const revised = `${original}\n河本さん 月給 300,000円／田中さん 時給 1,200円`;
  const base = { instruction, original, revised, recipientClass: 'internal_1to1', channel: 'line' };
  assert.equal(judgeCorrection({ ...base, factsVerified: true }).action, 'fix_and_send');
  assert.equal(judgeCorrection({ ...base, factsVerified: false }).action, 're_present');
  assert.equal(judgeCorrection({ ...base, instruction: { ...instruction, requestedItems: [] }, factsVerified: true }).action, 're_present');
  assert.equal(judgeCorrection({ ...base, revised: revised.replace('伊藤さん', '佐藤さん'), factsVerified: true }).action, 're_present');
  assert.equal(judgeCorrection({ ...base, channel: 'mail', factsVerified: true }).action, 're_present');
});

test('当日期限の提示は30分・60分で追い、夜間は止める', () => {
  const base = { mode: 'present_first', deadlineToday: true, presentedAt: '2026-12-18T23:52:00Z' };
  assert.equal(deadlinePolicy({ ...base, now: '2026-12-19T00:10:00Z' }).action, 'none');
  const repost = deadlinePolicy({ ...base, now: '2026-12-19T00:23:00Z' }); assert.equal(repost.action, 'repost'); assert.match(repost.provisionalDeadline, /T06:00:00.000Z$/);
  assert.equal(deadlinePolicy({ ...base, now: '2026-12-19T00:53:00Z' }).action, 'kim-inbox');
  assert.equal(deadlinePolicy({ ...base, now: '2026-12-19T14:30:00Z' }).action, 'none');
});
