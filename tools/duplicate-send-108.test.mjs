import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyKimReply } from './lib/send-approval.mjs';
import { checkSendConsistency } from './lib/send-consistency.mjs';
import { gmailData, readRecentSent } from './send-consistency-check.mjs';
import { executeEntry } from './send-ledger.mjs';
import { approved, scenario, cfg, clock } from './test-fixtures/send-ledger/helpers.mjs';
import { canSend } from './lib/send-unblock.mjs';
import { recheckApproval } from './lib/send-ledger.mjs';

const subject = 'LEDビジョン15m×3mレンタルの空き状況と仮押さえのお願い（2027年2月・新年会）';
const body = name => `キノテック株式会社レンタルビジョン\n${name}様\n\nお世話になっております。\n2027年2月の新年会で使用するLEDビジョン15m×3mの空き状況と仮押さえの可否をお知らせください。`;
const first = { id: 'm1', to: 'ktinfo@kinotec.co.jp', subject, text: body('ご担当者'), at: '2027-01-01T16:04:38Z' };
const second = { id: 'm2', to: 'kinoshita@kinotec.co.jp', subject, text: body('木下大輔'), at: '2027-01-01T16:06:13Z' };
const change = '過去の担当者に送って';
const input = { ...second, channel: 'gmail', now: second.at, draftReadAt: second.at, sentHistory: [first] };

test('#108 提示した宛先の再指定だけを通す', () => {
  const recipientHints = ['木下大輔様', second.to];
  const kind = text => classifyKimReply(text, { recipientHints }).kind;
  for (const text of ['木下さんに送って', '木下 大輔様宛てで送って', second.to + 'へ送信して']) {
    assert.equal(kind(text), 'APPROVE', text);
  }
  assert.equal(classifyKimReply('木下さんに送って').kind, 'EDIT_REQUEST');
  assert.equal(classifyKimReply('木下さんに送って', { recipientHints: ['キノテック株式会社 木下 大輔様'] }).kind, 'APPROVE');
  assert.equal(kind('共通窓口じゃなくて木下さんに'), 'OTHER');
  assert.equal(kind('木下さんに送って？'), 'QUESTION');
  assert.equal(kind('木下さんに送って、待って'), 'REJECT');
  for (const text of [change, '共通窓口に送って', '佐藤さんに送って', '佐藤様宛で送って',
    '木下さんではなく佐藤さんに', 'x' + second.to + 'に送って', '木下さんに送って、佐藤さんに送って']) {
    assert.equal(kind(text), 'EDIT_REQUEST', text);
  }
  for (const role of ['過去の担当者','前の担当','別の人','他の方','担当者個人','共通窓口']) {
    assert.equal(classifyKimReply(role + 'に送って', { recipientHints: [role] }).kind, 'EDIT_REQUEST');
  }
});

test('#108 承認時と送信直前に会社名の次の宛名行を照合する', async () => {
  const s = scenario({ body: second.text, reply: '木下さんに送って' });
  const later = { ...s.messages[1], at: clock('07:55'), id: 'again' };
  s.messages.push(later);
  const { entry } = await approved(s);
  assert.equal(entry.status, 'approved');
  assert.equal(await recheckApproval(entry, cfg, s.deps, clock('08:00')), null);
  later.text = '佐藤さんに送って';
  assert.equal(await recheckApproval(entry, cfg, s.deps, clock('08:00')), 'CHANGED_AFTER_APPROVAL');
});

test('#108 組織重複から除外するのは同じスレッドの返信だけ', () => {
  for (const field of ['sentHistory', 'recentSent']) {
    for (const threadId of ['original', 'new', undefined]) {
      const result = checkSendConsistency({ ...input, subject: 'Re: ' + subject, threadId, sentHistory: [],
        [field]: [{ ...first, threadId: 'original' }] });
      assert.equal(result.findings.some(f => f.code === 'DUP_SAME_ORG'), threadId !== 'original');
    }
  }
});

test('#108 宛先変更を承認と読まない', () => {
  assert.equal(classifyKimReply(change).kind, 'EDIT_REQUEST');
});
test('#108 共通窓口への送信から95秒後の担当者宛てを止める', () => {
  const result = checkSendConsistency(input);
  assert.equal(result.ok, false);
  assert.ok(result.findings.some(f => f.code === 'DUP_SAME_ORG' && f.where.includes(first.to)));
});
test('#108 同社への別件の見積送付は通る', () => {
  const result = checkSendConsistency({ ...input, subject: '展示会ブースの見積書', text: '展示会ブースの見積書を添付しました。' });
  assert.equal(result.ok, true);
  assert.ok(!result.findings.some(f => f.code === 'DUP_SAME_ORG'));
});
async function firstApproval() {
  const s = scenario({ body: first.text });
  Object.assign(s.input, { to: [first.to], subject });
  s.messages[0].at = '2027-01-01T15:58:00Z';
  s.messages[0].text = `件名: ${subject}\n【送信文面】宛先: ${first.to} / 経路: mail\n${first.text}\n【ここまで】`;
  s.messages[1].at = '2027-01-01T16:00:00Z';
  const result = await approved(s, '2027-01-01T16:01:00Z');
  assert.equal(result.entry.status, 'approved');
  return result;
}
test('#108 01:02の変更指示で旧宛先への送信を止める', async () => {
  const s = await firstApproval();
  s.messages.push({ ...s.messages[1], id: 'change', text: change, at: '2027-01-01T16:02:00Z' });
  const result = await executeEntry(s.state, s.entry.id, cfg, s.deps, first.at);
  assert.equal(result.blockCode, 'CHANGED_AFTER_APPROVAL');
  assert.ok(!s.effects.some(e => e.type === 'send'));
});
test('#108 別プロセスの保留を読み戻して送信を止める', async () => {
  const s = await firstApproval();
  s.deps.reloadEntry = id => ({ ...s.state.items[id], status: 'held' });
  const result = await executeEntry(s.state, s.entry.id, cfg, s.deps, first.at);
  assert.equal(result.blockCode, 'HELD_FOR_CHANGE');
  assert.ok(!s.effects.some(e => e.type === 'send'));
});
test('#108 送信済みチケットの宛先差し替えは不可', () => {
  const ticket = { stage: 'sent', recipients: [first.to], sent: { [first.to]: { messageId: first.id, at: first.at } } };
  const result = canSend(ticket, second.to, 0, 10, second.at);
  assert.equal(result.ok, false);
  assert.ok(['RECIPIENT_NOT_APPROVED', 'INTENT_ALREADY_SENT'].includes(result.code));
});
test('#108 14日・10分の両方で組織検索を行い、別アドレスの1通目を取得する', async () => {
  const queries = [];
  const deps = { getToken: async () => 'mock', isGmailUnavailable: () => null, fetchImpl: async url => {
    const { pathname, searchParams } = new URL(url);
    const q = searchParams.get('q');
    if (q) queries.push(q);
    if (pathname.endsWith('/messages/m1')) return Response.json({
      id: first.id, internalDate: String(Date.parse(first.at)),
      payload: { headers: [{ name: 'To', value: first.to }, { name: 'Subject', value: subject }], body: { data: Buffer.from(first.text).toString('base64url') } },
    });
    return Response.json({ messages: q?.includes('to:kinotec.co.jp') ? [{ id: first.id }] : [] });
  }};
  const history = await gmailData({ ...input, threadId: 'thread' }, deps);
  const recent = await readRecentSent(input, deps);
  assert.deepEqual(history.failures, []);
  assert.deepEqual(history.sentHistory.map(m => m.to), [first.to]);
  assert.deepEqual(recent.map(m => m.to), [first.to]);
  assert.ok(queries.includes('in:sent to:kinotec.co.jp newer_than:14d'));
  assert.ok(queries.includes(`in:sent to:kinotec.co.jp after:${Date.parse(second.at) / 1000 - 600}`));
});
