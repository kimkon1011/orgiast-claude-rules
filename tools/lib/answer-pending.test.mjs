import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractAskItems, classifyReply, parseExplicitDue, evaluate } from './answer-pending.mjs';
import { scan, persist } from '../outbound-answer-watch.mjs';

const sentAt = '2026-12-15T00:06:38+09:00';
const day = 86400000;
const now = Date.parse(sentAt) + 14 * day;
const ask = '完了時期の目安を併せてご連絡ください';
const ack = '状況確認して、ご連絡させていただきます。';
const answer = '1月10日までに完了予定です';
const check = (body, ...texts) => evaluate({ sentAt, now, dueDays: 3, askItems: extractAskItems(body),
  replies: texts.map((body, i) => ({ body, at: Date.parse(sentAt) + i + 1 })) });

test('塩野ケース 受領確認だけなら14日後も未回収', () => {
  assert.deepEqual(check(ask, ack), { status: 'pending', overdue: true, elapsedDays: 14,
    dueAt: '2026-12-17T15:06:38.000Z', lastReplyStatus: 'ack-only' });
});
test('完了予定日が届けば期限超過に含めない', () => {
  assert.equal(check(ask, answer).status, 'answered');
  assert.equal(check(ask, answer).overdue, false);
  assert.equal(check(ask, answer, ack).status, 'answered');
});
test('報告・社交辞令・引用だけでは依頼を作らない', () => {
  const body = '本日発送しました。ご査収のほどよろしくお願いします。\n> ' + ask;
  assert.deepEqual(extractAskItems(body), []);
  assert.equal(check(body).status, 'none');
});
test('引用の前の回答だけを判定し、署名の日付は除外', () => {
  assert.equal(check(ask, '1月10日完了予定\n> ' + ask).status, 'answered');
  for (const mark of ['> ', '-----Original Message-----\n', '-- 元のメッセージ\n', '＝＝＝＝＝\n', '-----\n']) {
    assert.equal(check(ask, ack + '\n' + mark + answer).lastReplyStatus, 'ack-only');
  }
});
test('明示期限の当日末と年越し・複数候補', () => {
  const body = '12月20日までにご返信ください';
  const explicitDue = parseExplicitDue(body, sentAt);
  const result = evaluate({ sentAt, askItems: extractAskItems(body), explicitDue, now: Date.parse('2026-12-19') });
  assert.equal(result.dueAt, '2026-12-20T14:59:59.999Z');
  assert.equal(result.overdue, false);
  assert.equal(parseExplicitDue('1月5日まで。2027/01/02まで。2026-12-10まで', sentAt), '2027-01-02T14:59:59.999Z');
  assert.equal(parseExplicitDue('2月30日まで\n> 12月19日まで', sentAt), null);
});
test('可否の回答と確認中を区別', () => {
  const body = 'ご対応可否をお知らせください';
  assert.equal(check(body, '対応いたします').status, 'answered');
  assert.equal(check(body, '確認してご連絡します').lastReplyStatus, 'ack-only');
});
test('金額・自由回答・抽出上限', () => {
  assert.equal(check('見積金額を教えてください', '1,500 円です').status, 'answered');
  const free = extractAskItems('ご意見をお聞かせください');
  assert.equal(classifyReply('あ'.repeat(59), free), 'unrelated');
  assert.equal(classifyReply('あ'.repeat(60), free), 'answered');
  const items = extractAskItems(('あ'.repeat(130) + ask + '。').repeat(6));
  assert.equal(items.length, 5);
  assert.equal(items[0].text.length, 120);
});

test('ページ送り、別人・送信前・内部・一斉配信の除外、途中の回答、マスク', async () => {
  const to = 'a@example.org';
  const msg = { to, id: 'a', threadId: 't', date: sentAt, body: 'https://example.org/ 123456 ' + ask };
  const answered = [];
  const result = await scan({ users: ['test'], daysBack: 30, now }, {
    search: async ({ pageToken, pendingIds }) => {
      if (pendingIds) {
        assert.deepEqual(pendingIds, ['1', '2']);
        return { messages: [{ body: answer, internalDate: now - 1 }, { body: ack, internalDate: now }] };
      }
      return pageToken ? { messages: [{ ...msg, id: 'b', threadId: 'u' }] } :
        { messages: [msg, { ...msg, to: 'a@orgiast.jp' }, { ...msg, to: 'noreply@example.org' },
          { ...msg, listUnsubscribe: 'yes' }], nextPageToken: 'next' };
    },
    thread: async ({ threadId }) => ({ messages: threadId === 'u' ? [] : [
      { from: to, date: sentAt }, { from: 'b@example.org', internalDate: now },
      ...['1', '2'].map(id => ({ id, from: to, internalDate: now }))] }),
    onAnswered: item => answered.push(item.key),
  });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(answered, ['ta']);
  assert.equal(result.answered, 1);
  assert.equal(result.noReply, 1);
  assert.deepEqual(result.overdue, []);
  assert.deepEqual(result.pending, []);
  assert.doesNotMatch(JSON.stringify(result), /123456|https:/);
});

test('台帳失敗は再試行、登録成功は一度、通知は24時間後に再開', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ans-test-'));
  const file = path.join(dir, 'state.json');
  t.after(() => { fs.unlinkSync(file); fs.rmdirSync(dir); });
  const item = { key: 'ab', askItems: extractAskItems(ask), ...check(ask, ack) };
  const result = { pending: [item], warnings: [] };
  let adds = 0, alerts = 0;
  const deps = { add: () => ++adds > 1, alert: () => ++alerts };
  for (const offset of [0, day - 1, day]) {
    persist(result, [], file, { ...deps, now: now + offset });
  }
  assert.equal(adds, 2);
  assert.equal(alerts, 2);
  assert.equal(result.warnings.length, 1);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /完了時期/);
});

test('取得失敗の本文は伏せて次のアカウントを走査する', async () => {
  const result = await scan({ users: ['one', 'two'], daysBack: 30, now }, {
    search: async ({ user }) => {
      if (user === 'one') throw Error('private server response');
      return { messages: [{ id: '1', threadId: 't', date: sentAt, to: 'a@example.org', body: ask }] };
    },
    thread: async () => ({ messages: [] }),
  });
  assert.deepEqual(result.errors, ['one 送信済み取得失敗']);
  assert.equal(result.scanned, 1);
  assert.equal(result.noReply, 1);
  assert.deepEqual(result.overdue, []);
});

test('任意の配信停止だけを除外し、同じメールの期限回答・配信可否確認は残す', () => {
  const footer = '※今後このようなご案内が不要な場合は、お手数ですがその旨ご返信ください。';
  assert.deepEqual(extractAskItems(footer), []);
  assert.deepEqual(extractAskItems(footer + ask), [{ kind: 'date', text: ask }]);
  assert.equal(extractAskItems('今後のご案内の可否をお知らせください。')[0].kind, 'yesno');
});

test('一部の本文取得に失敗しても未取得IDだけを再試行し、次ページも読む', async () => {
  const seen = [];
  const result = await scan({ users: ['one'], daysBack: 30, now }, {
    search: async ({ pageToken, pendingIds }) => {
      seen.push(pendingIds ?? pageToken ?? 'start');
      if (pendingIds) return { messages: [{}], pendingIds: ['failed'] };
      if (pageToken) return { messages: [{}], pendingIds: [] };
      return { messages: [{}], pendingIds: ['retry', 'failed'], nextPageToken: 'page2' };
    },
  });
  assert.deepEqual(seen, ['start', ['retry', 'failed'], 'page2']);
  assert.equal(result.scanned, 3);
  assert.deepEqual(result.errors, ['one 取得不能 1件']);
});

function scanWithReplies(...bodies) {
  const to = 'a@example.org';
  return scan({ users: ['test'], daysBack: 30, dueDays: 3, now }, {
    search: async ({ pendingIds }) => ({ messages: pendingIds
      ? pendingIds.map(id => ({ body: bodies[id], internalDate: now }))
      : [{ id: 's', threadId: 't', date: sentAt, to, body: ask }] }),
    thread: async () => ({ messages: bodies.map((_, id) => ({ id: String(id), from: to, internalDate: now })) }),
  });
}

test('期限超過でも返信ゼロは件数のみで、台帳・通知から除外する', async t => {
  const scanned = await scanWithReplies();
  assert.deepEqual(scanned.errors, []);
  assert.equal(scanned.noReply, 1);
  assert.deepEqual(scanned.pending, []);
  assert.deepEqual(scanned.overdue, []);
  const verdict = check(ask);
  assert.equal(verdict.status, 'no-reply');
  assert.equal(verdict.overdue, false);
  assert.equal(verdict.lastReplyStatus, null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ans-test-'));
  const file = path.join(dir, 'state.json');
  t.after(() => { fs.unlinkSync(file); fs.rmdirSync(dir); });
  const result = { pending: [{ key: 'ts', ...verdict, askItems: extractAskItems(ask) }], warnings: [] };
  const add = t.mock.fn(), alert = t.mock.fn();
  persist(result, [], file, { now, add, alert });
  assert.equal(add.mock.callCount(), 0);
  assert.equal(alert.mock.callCount(), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {});
});

test('期限超過で受領確認だけなら pending と overdue の両方に残す', async () => {
  const result = await scanWithReplies(ack);
  assert.deepEqual(result.errors, []);
  assert.equal(result.noReply, 0);
  assert.equal(result.pending.length, 1);
  assert.deepEqual(result.overdue, result.pending);
  assert.equal(result.overdue[0].status, 'pending');
  assert.equal(result.overdue[0].lastReplyStatus, 'ack-only');
  assert.equal(result.overdue[0].overdue, true);
});
