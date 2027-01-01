import test from 'node:test';
import assert from 'node:assert/strict';
import { checkOutboundPremise, findFlexibilityPremises } from './lib/outbound-premise.mjs';

const body = '本番日は前後にずらすことも可能ですので、近い日程でのご提案もいただけますと幸いです。';
test('近い日程の依頼は出典が必要', async () => {
  const r = await checkOutboundPremise({ body });
  assert.equal(r.decision, 'block');
  assert.equal(r.findings[0].sentence, body);
  assert.match(r.reason, /--premise-source/);
});
test('否定は除外し、同じ行の別文や後半の提案は残す', async () => {
  const negative = '日程の変更はできません。ずらせません。別日は不可です。';
  assert.equal((await checkOutboundPremise({ body: negative })).decision, 'pass');
  assert.equal(findFlexibilityPremises(negative + body)[0].sentence, body);
  assert.equal(findFlexibilityPremises('ずらせませんが、数量変更可です。').length, 1);
});
test('柔軟性の各表現を検出', () => {
  for (const phrase of ['前後でも可', '日程調整可能', '別の日程', '代替案', '予算の相談可', '数量の増減可能', 'サイズ変更可', '柔軟に対応']) {
    assert.equal(findFlexibilityPremises(phrase).length, 1, phrase);
  }
});
for (const verdict of ['STOP', 'PASS', 'UNKNOWN']) test('出典と専用プロンプトで照合 ' + verdict, async () => {
  const calls = [];
  const judge = async (provider, system, prompt) => {
    calls.push({ provider, system, prompt });
    return JSON.stringify({ verdict });
  };
  const r = await checkOutboundPremise({ body, sources: ['10:30 お客様 日程変更可能'], judge });
  assert.deepEqual(calls.map(c => c.provider), ['deepseek', 'kimi']);
  assert.match(calls[0].system, /時刻つきで引用できない.*STOP/);
  assert.match(calls[0].prompt, /10:30 お客様/);
  assert.equal(r.decision, verdict === 'PASS' ? 'pass' : 'block');
});
test('例外理由の長さと記録', async () => {
  assert.equal((await checkOutboundPremise({ body, ack: '123456789' })).decision, 'block');
  const ack = '先方の口頭了解を再確認しました';
  const r = await checkOutboundPremise({ body, ack });
  assert.equal(r.decision, 'pass');
  assert.equal(r.acknowledged, ack);
});

test('社外向けは一方が裏付けなしと判断した場合にも要確認', async () => {
  const judge = async provider => JSON.stringify({ verdict: provider === 'deepseek' ? 'STOP' : 'PASS' });
  const r = await checkOutboundPremise({ body, sources: ['10:00 お客様 本番は固定です'], judge });
  assert.equal(r.decision, 'block');
});
