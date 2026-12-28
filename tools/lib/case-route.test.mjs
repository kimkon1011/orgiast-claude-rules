import test from 'node:test';
import assert from 'node:assert/strict';
import { caseRoute, readCaseRoutes } from './case-route.mjs';

const catalog = [
  { id: 'C0042', name: '展示会案件', company: 'テスト商事', pc: '014', session: 'session-a' },
  { id: '261213AB', name: '別件の運営' },
];
const contacts = [
  { caseId: '261213AB', chatIds: ['chat-1'], threadIds: ['thread-1'], emails: ['a@example.com'], pc: '018' },
  { caseId: 'C0042', pc: '000' },
];
const ctx = { catalog, contacts };

test('明記された案件IDが連絡先と案件名より先に一致し、catalogの担当を使う', () => {
  assert.deepEqual(caseRoute({ title: 'C0042（別件の運営）', chatId: 'chat-1' }, ctx),
    { status: 'unique', caseId: 'C0042', pc: '014', session: 'session-a', via: 'id' });
});

test('chatId・threadId・アドレスは連絡先の担当へ向ける', () => {
  for (const item of [{ chatId: 'chat-1' }, { threadId: 'thread-1' }, { sender: '担当 <A@EXAMPLE.COM>' }]) {
    assert.deepEqual(caseRoute({ ...item, text: '展示会案件' }, ctx),
      { status: 'unique', caseId: '261213AB', pc: '018', session: undefined, via: 'contacts' });
  }
});

test('案件名または会社名が1件一致', () => {
  for (const text of ['展示会案件の詳細', 'テスト商事のご担当者様']) {
    assert.equal(caseRoute({ text }, ctx).caseId, 'C0042');
  }
});

test('該当なし', () => {
  assert.deepEqual(caseRoute({ title: 'こんにちは' }, ctx), { status: 'none' });
});

test('2件一致時は候補を返す', () => {
  assert.deepEqual(caseRoute({ text: 'テスト商事と別件の運営' }, ctx),
    { status: 'multiple', candidates: ['C0042', '261213AB'], via: 'name' });
});

test('catalogが読めない場合はnone', () => {
  const files = readCaseRoutes({
    catalogFile: new URL('./nonexistent-case-catalog.json', import.meta.url),
    contactsFile: new URL('./nonexistent-case-contacts.json', import.meta.url),
  });
  assert.deepEqual(caseRoute({ title: 'C0042' }, { ...files, contacts }), { status: 'none' });
});
