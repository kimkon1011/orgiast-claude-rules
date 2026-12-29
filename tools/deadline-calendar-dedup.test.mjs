import test from 'node:test';
import assert from 'node:assert/strict';
import { syncCalendar, hasSentReply, skipNote } from './deadline-watch.mjs';
import { DEFAULT_CONFIG } from './deadline-ledger.mjs';
import { messageIdOf, looseSameCase, mailEventId } from './lib/deadline-calendar.mjs';
const SHEET_A = 'sheet-A', SHEET_B = 'sheet-B';
const cfg = (sheetId, canonicalSheetId = '') => ({ ...DEFAULT_CONFIG, sheetId, vehicleSheetId: '', calendar: { enabled: true, kimCalendarId: 'kim@orgiast.jp', calendarId: 'task-cal', canonicalSheetId } });
const MAIL = '1a2344429654b242';
const hearing = { id: 'D-300', title: '【労働審判】第1回期日 さいたま地裁 10:00（本人出頭・欠席不可）', company: 'さいたま地方裁判所', kind: '訴訟・法務', due: '2026-12-09', status: '未着手', assignee: 'kim', action: '労働審判の第1回期日に出頭する', source: 'Gmail', sourceId: `gmail:kim@orgiast.jp:${MAIL}`, notes: JSON.stringify({ mailbox: 'kim@orgiast.jp', messageId: MAIL }) };
const manual = { calendar: 'kim@orgiast.jp', event: { id: 'manual1', summary: '【労働審判】第1回期日 さいたま地裁', start: { dateTime: '2026-12-09T10:00:00+09:00' }, end: { dateTime: '2026-12-09T12:00:00+09:00' } } };
function calendarMock(initial = []) {
  const entries = structuredClone(initial), calls = [];
  return { entries, calls, request: async (url, options) => {
    calls.push({ url, ...options });
    const u = new URL(url), parts = u.pathname.split('/'), calendar = decodeURIComponent(parts[4]), id = parts[6];
    const item = entries.find(x => x.calendar === calendar && x.event.id === id);
    if (options.method === 'DELETE') { assert.ok(item); entries.splice(entries.indexOf(item), 1); return null; }
    if (options.method === 'PATCH') { assert.ok(item); Object.assign(item.event, options.body); return structuredClone(item.event); }
    if (options.method === 'POST') {
      if (entries.some(x => x.calendar === calendar && x.event.id === options.body.id)) throw Object.assign(new Error('exists'), { status: 409 });
      entries.push({ calendar, event: { ...options.body } }); return options.body;
    }
    if (id) { assert.ok(item, 'GET of missing event'); return structuredClone(item.event); }
    const deadline = u.searchParams.get('privateExtendedProperty')?.split('=')[1];
    return { items: entries.filter(x => x.calendar === calendar && (!deadline || x.event.extendedProperties?.private?.deadlineId === deadline)).map(x => structuredClone(x.event)) };
  } };
}
const sync = (row, mock, config, extra = {}) => syncCalendar(row, { config, state: {}, request: mock.request, ...extra });

for (const [id, title, company, action] of [
  ['D-233', '埼玉裁判所出頭', '埼玉裁判所', '埼玉裁判所へ出頭する'],
  ['D-289', '【労働審判】第1回期日 さいたま地裁', '金功勇', '本人出頭が必要なため、2026年12月9日 10:00 の審判期日に出席する準備を行う'],
  ['D-300', hearing.title, hearing.company, hearing.action],
]) {
  test(`手入力の時間指定予定（労働審判・さいたま地裁）がある日に ${id} 相当の行は新規イベントを作らない`, async () => {
    const mock = calendarMock([manual]);
    const row = { ...hearing, id, title, company, action, sourceId: `gmail:seisaku-team@orgiast.jp:other-${id}`, notes: '' };
    const result = await sync(row, mock, cfg(SHEET_A));
    assert.equal(mock.entries.length, 1);
    assert.equal(mock.calls.filter(c => c.method).length, 0);
    assert.deepEqual([result.skipped, result.eventId], ['duplicate', 'manual1']);
    const note = skipNote(row, result, '2026-12-05');
    assert.match(note, /既存予定ID manual1/);
    assert.doesNotMatch(note, /完了|済み/);
  });
}

test('同じ message-id の2行は、シートが違っても2件目のイベントを作らない', async () => {
  const mock = calendarMock();
  const first = await sync({ ...hearing, id: 'D-289', title: '別の件名', company: '別の会社', action: '別の作業', sourceId: `gmail:kim@orgiast.jp:${MAIL}` }, mock, cfg(SHEET_B));
  assert.equal(first, undefined);
  assert.equal(mock.entries.length, 1);
  assert.equal(mock.entries[0].event.id, mailEventId(MAIL, '2026-12-09'));
  // 別シート・別メールボックス名の転送でも同じ message-id
  const second = await sync({ ...hearing, id: 'D-210', title: '全然違う題名', company: '全然違う', action: '別の作業', sourceId: `gmail:seisaku-team@orgiast.jp:${MAIL}`, notes: '' }, mock, cfg(SHEET_A));
  assert.equal(second.skipped, 'duplicate');
  assert.equal(mock.entries.length, 1);
});

test('同時実行で先に作られても、同じ message-id なら 409 を重複として扱い上書きしない', async () => {
  const mock = calendarMock();
  const existing = { id: mailEventId(MAIL, '2026-12-09'), summary: '先行', start: { date: '2026-12-09' }, extendedProperties: { private: { deadlineId: 'D-289', deadlineSheetId: SHEET_B } } };
  mock.entries.push({ calendar: 'kim@orgiast.jp', event: existing });
  // 先に作られた予定が一覧に出ない競合（結果整合）を再現
  const request = (url, o) => !o.method && !new URL(url).pathname.split('/')[6] ? { items: [] } : mock.request(url, o);
  const result = await syncCalendar({ ...hearing, notes: '' }, { config: cfg(SHEET_A), state: {}, request: async (u, o) => request(u, o) });
  assert.equal(result.skipped, 'duplicate');
  assert.equal(mock.entries[0].event.summary, '先行');
});

test('正本でない台帳は、正本台帳に同じメール・同じ日の行があれば予定を作らず正本行を指す', async () => {
  const mock = calendarMock();
  const canonicalRows = [{ ...hearing, id: 'D-289', status: '未着手' }];
  const result = await sync({ ...hearing, id: 'D-300' }, mock, cfg(SHEET_A, SHEET_B), { canonical: canonicalRows });
  assert.equal(mock.entries.length, 0);
  assert.equal(result.skipped, 'canonical');
  assert.match(skipNote(hearing, result, '2026-12-05'), /正本台帳\(sheet-B\)のD-289/);
  // 正本に無い行は従来どおり作る（予定が消えない）
  const solo = await sync({ ...hearing, id: 'D-301', sourceId: 'gmail:kim@orgiast.jp:ffffffffffff1', notes: '', title: '単独案件', company: '単独社', action: '単独作業' }, mock, cfg(SHEET_A, SHEET_B), { canonical: canonicalRows });
  assert.equal(solo, undefined);
  assert.equal(mock.entries.length, 1);
});

test('「予定削除済み」の備考がある行は削除した予定を再作成しない', async () => {
  const mock = calendarMock();
  const result = await sync({ ...hearing, notes: `${hearing.notes}\n予定削除済み: abc 2026-12-05` }, mock, cfg(SHEET_A));
  assert.equal(result.skipped, 'deleted');
  assert.equal(mock.entries.length, 0);
});

test('完了・返信済みのD行は所属するD予定だけ消し、手入力予定と他台帳の予定は残す', async () => {
  const own = { id: 'own1', summary: '【金功勇様】…（D-289）', start: { date: '2026-12-09' }, extendedProperties: { private: { deadlineId: 'D-289', deadlineSheetId: SHEET_A } } };
  const foreign = { id: 'foreign1', summary: '他台帳', start: { date: '2026-12-09' }, extendedProperties: { private: { deadlineId: 'D-289', deadlineSheetId: SHEET_B } } };
  const mock = calendarMock([manual, { calendar: 'kim@orgiast.jp', event: own }, { calendar: 'kim@orgiast.jp', event: foreign }]);
  await sync({ ...hearing, id: 'D-289', status: '完了' }, mock, cfg(SHEET_A));
  assert.deepEqual(mock.entries.map(x => x.event.id).sort(), ['foreign1', 'manual1']);
});

test('別スレッド・別メールボックスから同じ件名で送信済みなら返信済みと判定する', async () => {
  const row = { id: 'D-157', kind: '回答・返信', source: 'Gmail', detectedAt: '2026-11-26T17:40:01.636Z', notes: JSON.stringify({ mailbox: 'kim@orgiast.jp', threadId: 't1' }) };
  const asked = [];
  const request = async (url, o) => {
    asked.push([o.user, url]);
    if (url.includes('/threads/')) return { messages: [{ labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-25T08:46:55Z')), payload: { headers: [{ name: 'Subject', value: 'RE: JACE問い合わせ受付' }, { name: 'From', value: '"藤野" <fujino@jace.or.jp>' }] } }] };
    return o.user === 'seisaku-team@orgiast.jp' ? { messages: [{ id: 'sent1' }] } : {};
  };
  assert.equal(await hasSentReply(row, request, undefined, ['kim@orgiast.jp', 'seisaku-team@orgiast.jp']), true);
  // 元の送信者宛の送信だけを数える（社内への転送は返信ではない）
  assert.ok(decodeURIComponent(asked.at(-1)[1]).includes('in:sent to:fujino@jace.or.jp subject:"JACE問い合わせ受付"'));
  // 送信が無ければ未完了のまま
  assert.equal(await hasSentReply(row, async url => url.includes('/threads/') ? { messages: [] } : {}, undefined, ['kim@orgiast.jp']), false);
});

test('案件判定: 別名の裁判所表記は同一、別の裁判・関係ない予定は別', () => {
  assert.equal(messageIdOf({ sourceId: 'gmail:a@b:1A2344429654B242' }), MAIL);
  assert.equal(messageIdOf({ sourceId: 'submit' }), '');
  assert.ok(looseSameCase({ title: '埼玉裁判所出頭', company: '埼玉裁判所' }, { summary: '【労働審判】第1回期日 さいたま地裁' }));
  assert.ok(!looseSameCase({ title: '大阪地裁 期日' }, { summary: '【労働審判】第1回期日 さいたま地裁' }));
  assert.ok(!looseSameCase({ title: '埼玉裁判所出頭' }, { summary: 'ミーティング さいたま地裁近くのランチ' }));
});
