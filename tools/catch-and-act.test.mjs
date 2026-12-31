import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collect, messageKey, keywordClassification, parseClassification, makeClassifier, makeBatchClassifier, schedulePlan, changeSchedule, act, remind, run, save, DEFAULT_WATCH, isNotificationSender } from './catch-and-act.mjs';
import { readChatHistory } from './catch-and-act.mjs';
import { createCalendarClient } from './schedule-sync.mjs';
import { AI_CALENDAR, GAKKAI_CALENDAR } from './lib/calendar-shared.mjs';
import { createGatewayServer } from './beeper-gateway.mjs';
import { downloadAttachment } from './beeper-api.mjs';

const now = Date.parse('2026-11-23T17:59:00+09:00');
const msg = (extra = {}) => ({ channel: 'line:chat1', id: 'm1', ts: new Date(now - 1000).toISOString(), sender: '担当者', text: '', attachments: [], ...extra });
function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'catch-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, '.claude/catch-and-act');
  const asks = new Map(), calls = [];
  const inbox = async o => { calls.push(o); if (!asks.has(o.dedupeKey)) asks.set(o.dedupeKey, { id: `inbox-${asks.size}`, status: 'open' }); return asks.get(o.dedupeKey); };
  return { home, root, asks, calls, inbox, watch: DEFAULT_WATCH, now, calendar: async () => { throw new Error('calendar unexpected'); } };
}
const classification = extra => ({ kind: 'schedule_change', title: '定例会議', date: '2026-11-25', start: null, end: null, deadline: null, ...extra });

test('keyword fallback distinguishes all categories and uses JST explicit deadlines', () => {
  assert.equal(keywordClassification(msg({ text: '11/25に会議お願いします' })).kind, 'schedule_change');
  assert.equal(keywordClassification(msg({ attachments: [{ type: 'img', mimeType: 'image/jpeg' }] })).kind, 'submission');
  assert.equal(keywordClassification(msg({ text: 'いかがですか？' })).kind, 'reply_needed');
  assert.equal(keywordClassification(msg({ text: '資料作成をお願いします' })).kind, 'request');
  assert.equal(keywordClassification(msg({ text: '承知しました' })).kind, 'none');
  assert.equal(keywordClassification(msg({ text: '明日午後3時までにお願いします' })).deadline, '2026-11-24T15:00:00+09:00');
  assert.equal(keywordClassification(msg({ text: '2/30の予定' })).date, null);
});

test('classification rejects unknown kinds and timezone-less deadlines', () => {
  assert.throws(() => parseClassification('{"kind":"send"}'));
  assert.throws(() => parseClassification({ kind: 'request', deadline: '2026-11-23T20:00:00' }));
  assert.equal(parseClassification('```json\n{"kind":"none","deadline":null}\n```').kind, 'none');
});

test('classifier uses exact GLM → DeepSeek → Groq chain, disables implicit fallback and then keywords', async t => {
  const { home } = setup(t), providers = [];
  const classify = makeClassifier({ home, execute: async (cmd, args, options) => {
    providers.push(args[args.indexOf('--provider') + 1]);
    assert.ok(args.includes('--no-fallback')); assert.ok(args.includes('--prefer-provider'));
    assert.ok(options.timeout <= 22000); assert.equal(options.windowsHide, true);
    throw new Error('unavailable');
  } });
  assert.equal((await classify(msg({ text: '写真です' }))).kind, 'submission');
  assert.deepEqual(providers, ['glm', 'deepseek', 'groq']);
  assert.equal((await classify(msg({ text: 'お願いします' }))).method, 'keywords');
  assert.equal(providers.length, 3);
});

test('classifier passes catch-and-act job and leaves exit 75 retryable without keyword classification', async t => {
  const { home } = setup(t); let calls = 0;
  const classify = makeClassifier({ home, execute: async (cmd, args, options) => {
    calls++;
    assert.equal(options.env.ORGIAST_JOB, process.env.ORGIAST_JOB || 'catch-and-act');
    throw Object.assign(new Error('daily rate cap'), { code: 75 });
  } });
  await assert.rejects(classify(msg({ text: '写真です' })), error => error.code === 'rate_capped');
  assert.equal(calls, 1);
});

test('cursor classifier は無効で llm-ask だけを受け付ける', () => {
  assert.throws(() => makeClassifier({ classifier: 'cursor' }), /classifier must be llm-ask/);
});

test('photo is never discarded by AI and automated mail never calls AI', async t => {
  const { home } = setup(t); let count = 0;
  const classify = makeClassifier({ home, execute: async () => { count++; return { stdout: '{"kind":"none","deadline":null}' }; } });
  assert.equal((await classify(msg({ chat: '株式会社ラハイナ', attachments: [{ type: 'image' }] }))).kind, 'submission');
  assert.equal((await classify(msg({ automated: true }))).kind, 'none'); assert.equal(count, 1);
});

test('batch classifier calls once for 20, validates ids, skips automation, and preserves Lahaina photos', async t => {
  const { home } = setup(t), calls = [];
  const classify = makeBatchClassifier({ home, execute: async (cmd, args, options) => {
    calls.push({ args, options });
    const prompt = fs.readFileSync(args[args.indexOf('--prompt-file') + 1], 'utf8');
    const input = JSON.parse(prompt.slice(prompt.indexOf('入力: ') + 4));
    return { stdout: JSON.stringify({ results: input.filter(x => x.id !== 2).map(x => ({ id: x.id, kind: 'none', deadline: null })) }) };
  } });
  const messages = Array.from({ length: 20 }, (_, id) => msg({ id: String(id) }));
  const results = await classify(messages);
  assert.equal(calls.length, 1); assert.ok(calls[0].args.includes('--prompt-file'));
  assert.equal(calls[0].args[calls[0].args.indexOf('--category') + 1], 'classification'); assert.equal(results[2], null);
  const special = makeBatchClassifier({ home, execute: async () => ({ stdout: '{"results":[{"id":0,"kind":"none","deadline":null}]}' }) });
  const automated = msg({ automated: true }), photo = msg({ chat: '株式会社ラハイナ', attachments: [{ type: 'image' }] });
  assert.deepEqual((await special([automated]))[0].method, 'automated'); assert.equal((await special([photo]))[0].kind, 'submission');
});

test('batch classifier advances provider on invalid JSON and throws rate cap immediately', async t => {
  const { home } = setup(t), providers = [];
  const classify = makeBatchClassifier({ home, execute: async (cmd, args) => {
    const provider = args[args.indexOf('--provider') + 1]; providers.push(provider);
    if (provider === 'glm') return { stdout: 'not json' };
    return { stdout: '{"results":[{"id":0,"kind":"request","deadline":null}]}' };
  } });
  assert.equal((await classify([msg()]))[0].method, 'deepseek'); assert.deepEqual(providers, ['glm', 'deepseek']);
  const capped = makeBatchClassifier({ home, execute: async () => { throw Object.assign(new Error('cap'), { code: 75 }); } });
  await assert.rejects(capped([msg()]), error => error.code === 'rate_capped');
});

test('collect paginates both mailboxes and every LINE chat including muted/archive; own messages excluded', async () => {
  const state = { sources: {}, items: {} }, calls = [], checkpoint = () => {};
  const deps = { state, checkpoint, until: now, since: now - 3600000,
    gmail: async ({ user, pageToken }) => ({ messages: [{ id: pageToken || 'same-id', internalDate: String(now - 1000), subject: 'x', body: 'y', labels: [] }], nextPageToken: pageToken ? null : 'page2' }),
    accounts: async () => [{ accountID: 'a', network: 'LINE' }],
    chats: async ({ cursor }) => ({ items: [{ id: cursor || 'chat1', accountID: 'a', title: '業務連絡、引き継ぎ', isMuted: true, isArchived: true }], hasMore: !cursor, oldestCursor: 'chat2' }),
    messages: async (id, { cursor }) => { calls.push([id, cursor]); return { items: [{ id: cursor || 'same-id', timestamp: new Date(now - 1000).toISOString(), text: '新着' }, { id: 'self', isSender: true, timestamp: new Date(now - 1000).toISOString() }], hasMore: !cursor, oldestCursor: 'old' }; } };
  const result = await collect(deps);
  assert.deepEqual(result.failures, []); assert.equal(calls.length, 4);
  assert.equal(Object.keys(state.items).length, 8);
  assert.equal(Object.keys(state.sources).length, 4);
  await collect(deps); assert.equal(Object.keys(state.items).length, 8);
});

test('failed Gmail page and LINE chat keep their old cursor, successful sources still advance', async () => {
  const state = { sources: {}, items: {} };
  const result = await collect({ state, checkpoint: () => {}, until: now, since: now - 3600000,
    gmail: async ({ user, pageToken }) => {
      if (user.startsWith('kim') && pageToken) throw new Error('429');
      return { messages: [{ id: 'saved', internalDate: String(now - 1000) }], nextPageToken: user.startsWith('kim') ? 'more' : null };
    }, accounts: async () => [{ accountID: 'a', network: 'line' }],
    chats: async () => ({ items: [{ id: 'c', accountID: 'a' }] }), messages: async () => { throw new Error('offline'); } });
  assert.equal(state.sources['gmail:kim@orgiast.jp'], undefined);
  assert.equal(state.sources['gmail:seisaku-team@orgiast.jp'], now);
  assert.equal(state.sources['line:c'], undefined);
  assert.ok(state.items['gmail:kim@orgiast.jp:saved']); assert.equal(result.failures.length, 2);
});

test('repeated pagination cursor is an error rather than silently skipping messages', async () => {
  const state = { sources: {}, items: {} };
  const result = await collect({ state, checkpoint: () => {}, until: now, since: now - 3600000, gmail: async () => ({ messages: [] }),
    accounts: async () => [{ accountID: 'a', network: 'LINE' }], chats: async () => ({ items: [], hasMore: true, oldestCursor: 'same' }) });
  assert.equal(result.failures.length, 1); assert.equal(result.failures[0].source, 'line');
});

test('empty address-book chat is listed every run and becomes eligible as soon as it has activity', async () => {
  const state = { sources: {}, items: {} }; let active = false, reads = 0, lists = 0;
  const deps = { state, checkpoint: () => {}, until: now, since: now - 3600000, gmail: async () => ({ messages: [] }),
    accounts: async () => [{ accountID: 'a', network: 'LINE' }],
    chats: async () => { lists++; return { items: [{ id: 'c', accountID: 'a', unreadCount: 0, ...(active ? { lastActivity: new Date(now).toISOString() } : {}) }] }; },
    messages: async () => { reads++; return { items: [{ id: 'new', timestamp: new Date(now).toISOString() }] }; } };
  await collect(deps); assert.equal(reads, 0);
  active = true; await collect(deps); assert.equal(reads, 1); assert.equal(lists, 2); assert.ok(state.items['line:c:new']);
});

test('watch matches time-only KAZUAKII reply, rejects expired/wrong-sender/unsubstantiated dates', () => {
  const m = msg({ sender: 'KAZUAKII', text: '午後3時でお願いします' });
  const plan = schedulePlan(m, classification({ date: null, title: '' }), DEFAULT_WATCH, now);
  assert.equal(plan.eventId, DEFAULT_WATCH.events[0].eventId); assert.equal(plan.start, '2026-11-25T15:00:00+09:00');
  assert.equal(schedulePlan(m, classification({ date: '2026-11-23', start: '2026-11-23T15:00:00+09:00' }), DEFAULT_WATCH, now).start, '2026-11-25T15:00:00+09:00');
  assert.equal(schedulePlan({ ...m, sender: 'other' }, classification({ date: null }), DEFAULT_WATCH, now), null);
  assert.equal(schedulePlan(m, classification({ date: null }), DEFAULT_WATCH, now + 5 * 86400000), null);
  assert.equal(schedulePlan(msg({ text: '会議をお願いします' }), classification({ start: '2026-11-25T15:00:00+09:00' }), {}, now), null);
});

test('calendar creates tentative free all-day event and updates it to timed without adding guests', async () => {
  const writes = [];
  const m = msg({ text: '11/25 定例会議 時間未定' }), c = classification();
  const calendar = { list: async () => [], create: async body => { writes.push(body); return { id: body.id }; } };
  const first = await changeSchedule(m, c, { watch: {}, now, calendar, key: messageKey(m) });
  assert.equal(first.action, 'calendar_created'); assert.equal(writes[0].transparency, 'transparent');
  assert.equal(writes[0].start.date, '2026-11-25'); assert.equal(writes[0].end.date, '2026-11-26');
  assert.match(writes[0].summary, /^【仮】/); assert.equal('attendees' in writes[0], false);
  const old = { ...writes[0], id: first.eventId };
  calendar.list = async () => [old]; calendar.reschedule = async (id, body) => { assert.equal(id, old.id); writes.push(body); return { id }; };
  await changeSchedule(msg({ id: 'm2', ts: new Date(now).toISOString(), text: '11/25 定例会議は15時です' }), classification({ start: '2026-11-25T15:00:00+09:00' }), { watch: {}, now, calendar, key: 'second' });
  assert.equal(writes[1].start.date, null); assert.equal(writes[1].start.dateTime, '2026-11-25T15:00:00+09:00');
  assert.equal(writes[1].transparency, 'opaque'); assert.equal(writes[1].summary, '定例会議');
});

function routingCalendars() {
  const makeCalendar = () => {
    const events = [], calls = { list: [], get: [], create: [], reschedule: [] };
    return { events, calls,
      list: async (start, options) => { calls.list.push({ start, options }); return events; },
      get: async id => { calls.get.push(id); return events.find(e => e.id === id); },
      create: async body => { calls.create.push(body); events.push(body); return body; },
      reschedule: async (id, body) => { calls.reschedule.push({ id, body }); const event = events.find(e => e.id === id); Object.assign(event, body); return event; } };
  };
  const kimCal = makeCalendar(), aiCal = makeCalendar(), seisakuCal = makeCalendar(), requested = [];
  const getCalendar = async id => { requested.push(id); assert.ok(id === undefined || [AI_CALENDAR, GAKKAI_CALENDAR].includes(id)); return id === AI_CALENDAR ? aiCal : id === GAKKAI_CALENDAR ? seisakuCal : kimCal; };
  return { kimCal, aiCal, seisakuCal, requested, getCalendar, calendar: kimCal, watch: {}, now };
}

test('tentative schedule routes to AI hidden calendar without touching kim calendar', async () => {
  const d = routingCalendars(), m = msg({ text: '11/25 商談報告メール 時間未定' });
  const result = await changeSchedule(m, classification({ title: '商談報告メール' }), { ...d, key: messageKey(m) });
  assert.equal(result.calendarId, AI_CALENDAR); assert.equal(result.action, 'calendar_created');
  assert.deepEqual(d.kimCal.calls, { list: [], get: [], create: [], reschedule: [] });
  assert.equal(d.aiCal.calls.list.length, 1); assert.equal(d.aiCal.calls.create.length, 1);
  assert.match(d.aiCal.calls.create[0].summary, /^【仮】/);
  assert.equal(d.aiCal.calls.create[0].start.date, '2026-11-25');
});

test('timed recruiting broadcast routes to AI hidden calendar without touching kim calendar', async () => {
  const d = routingCalendars(), m = msg({ text: '急募！12/5 米子市文化ホール 14:30 時給1300円 学会出展ブースの準備スタッフ募集' });
  const result = await changeSchedule(m, classification({ title: '米子市文化ホール 準備スタッフ', date: '2026-12-05', start: '2026-12-05T14:30:00+09:00' }), { ...d, key: messageKey(m) });
  assert.equal(result.calendarId, AI_CALENDAR); assert.equal(d.aiCal.calls.create.length, 1);
  assert.equal(d.aiCal.calls.create[0].start.dateTime, '2026-12-05T14:30:00+09:00');
  assert.deepEqual(d.kimCal.calls, { list: [], get: [], create: [], reschedule: [] });
});

test('pickup messages with different titles route to seisaku-team and update one event', async () => {
  const d = routingCalendars(), c = classification({ title: 'ヤマト運輸 集荷日時', date: '2026-12-05', start: '2026-12-05T14:30:00+09:00' });
  const first = msg({ text: '集荷日時: 2026-12-05(土) 14:30' });
  const created = await changeSchedule(first, c, { ...d, key: messageKey(first) });
  const second = msg({ id: 'pickup2', ts: new Date(now).toISOString(), text: '12/5 14:30 集荷 (東京ビッグサイト) 学会ブース' });
  const updated = await changeSchedule(second, { ...c, title: '集荷 (東京ビッグサイト)' }, { ...d, key: messageKey(second) });
  assert.equal(created.calendarId, GAKKAI_CALENDAR); assert.equal(updated.calendarId, GAKKAI_CALENDAR);
  assert.equal(updated.action, 'calendar_updated'); assert.equal(updated.eventId, created.eventId);
  assert.equal(d.seisakuCal.calls.create.length, 1); assert.equal(d.seisakuCal.calls.reschedule.length, 1);
  assert.equal(d.seisakuCal.calls.list.length, 2);
  assert.deepEqual(d.seisakuCal.calls.list[0].options, { timeMin: '2026-12-05T00:00:00+09:00', end: '2026-12-06T00:00:00+09:00' });
  assert.equal(d.kimCal.calls.list.length, 0); assert.equal(d.kimCal.calls.create.length, 0); assert.equal(d.aiCal.calls.create.length, 0);
  const replay = await changeSchedule(first, c, { ...d, key: messageKey(first) });
  assert.equal(replay.action, 'calendar_already_applied'); assert.equal(replay.calendarId, GAKKAI_CALENDAR);
  assert.equal(d.seisakuCal.calls.reschedule.length, 1);
});

test('generic meeting titles without a client name route to the hidden タスク calendar', async () => {
  const d = routingCalendars(), m = msg({ text: '12月7日 16:00から打ち合わせをお願いします', subject: '打ち合わせ' });
  const result = await changeSchedule(m, classification({ title: '打ち合わせ（12月7日 16:00〜17:00）', date: '2026-12-07', start: '2026-12-07T16:00:00+09:00', end: '2026-12-07T17:00:00+09:00' }), { ...d, key: messageKey(m) });
  assert.equal(result.calendarId, AI_CALENDAR); assert.equal(result.action, 'calendar_created');
  assert.equal(d.kimCal.calls.create.length, 0);
  assert.equal(d.aiCal.calls.create.length, 1);
});
test('normal timed meeting stays on default kim calendar', async () => {
  const d = routingCalendars(), m = msg({ text: '11/25 定例会議は15時です' });
  const result = await changeSchedule(m, classification({ start: '2026-11-25T15:00:00+09:00' }), { ...d, key: messageKey(m) });
  assert.equal(result.action, 'calendar_created'); assert.equal(result.calendarId, undefined);
  assert.equal(d.kimCal.calls.create.length, 1); assert.deepEqual(d.requested, []);
});

test('pickup dedupe ignores cancelled events and leaves multiple live matches pending', async () => {
  const d = routingCalendars(), m = msg({ text: '11/25 15時 荷物の引き渡し' });
  const c = classification({ title: '集荷', start: '2026-11-25T15:00:00+09:00' });
  d.seisakuCal.events.push({ id: 'cancelled', summary: '旧集荷', status: 'cancelled' });
  assert.equal((await changeSchedule(m, c, { ...d, key: 'pickup' })).action, 'calendar_created');
  d.seisakuCal.events.push({ id: 'other', summary: '集荷 (別会場)' });
  const result = await changeSchedule(m, c, { ...d, key: 'ambiguous' });
  assert.equal(result.pending, true); assert.match(result.reason, /複数/);
  assert.equal(d.seisakuCal.calls.create.length, 1); assert.equal(d.seisakuCal.calls.reschedule.length, 0);
});

test('watch pinned pickup stays on default calendar and never resolves a routed client', async () => {
  const d = routingCalendars(), m = msg({ sender: 'KAZUAKII', text: '集荷は午後3時でお願いします' });
  d.kimCal.events.push({ id: DEFAULT_WATCH.events[0].eventId, summary: '集荷' });
  const result = await changeSchedule(m, classification({ date: null }), { ...d, watch: DEFAULT_WATCH, key: messageKey(m) });
  assert.equal(result.action, 'calendar_updated'); assert.equal(result.calendarId, undefined);
  assert.deepEqual(d.requested, []); assert.deepEqual(d.kimCal.calls.get, [DEFAULT_WATCH.events[0].eventId]);
  assert.equal(d.kimCal.calls.reschedule.length, 1);
});

test('act and run accept getCalendar and persist routed calendarId', async t => {
  const d = setup(t), routed = routingCalendars(), m = msg({ text: '11/25 商談報告メール 時間未定' });
  const c = classification({ title: '商談報告メール' }), key = messageKey(m);
  const outcome = await act({ message: m, classification: c }, key, { ...d, getCalendar: routed.getCalendar });
  assert.equal(outcome.calendarId, AI_CALENDAR); assert.equal(outcome.status, 'done');
  const report = await run({ home: d.home, now }, { ...d, getCalendar: routed.getCalendar, readItem: () => null,
    collect: async ({ state }) => { state.items[key] = { message: m, status: 'new' }; return { counts: {}, failures: [] }; }, classify: async () => c });
  assert.equal(report.status, 'ok'); assert.equal(report.actions.calendar_already_applied, 1);
  const state = JSON.parse(fs.readFileSync(path.join(d.root, 'state.json'), 'utf8'));
  assert.equal(state.items[key].calendarId, AI_CALENDAR); assert.equal(routed.aiCal.calls.create.length, 1);
  assert.equal(routed.kimCal.calls.create.length, 0); assert.equal(d.calls.length, 0);
});

test('run still accepts legacy calendar factory without a routing dependency', async t => {
  const d = setup(t), routed = routingCalendars(), m = msg({ text: '11/25 商談報告メール 時間未定' });
  const report = await run({ home: d.home, now }, { ...d, calendar: async () => routed.kimCal, readItem: () => null,
    collect: async ({ state }) => { state.items[messageKey(m)] = { message: m, status: 'new' }; return { counts: {}, failures: [] }; },
    classify: async () => classification({ title: '商談報告メール' }) });
  assert.equal(report.status, 'ok'); assert.equal(report.actions.calendar_created, 1);
  assert.equal(routed.kimCal.calls.create.length, 1);
});

test('quoted historical event cannot change calendar; uncertain timing cannot clear a confirmed time', async () => {
  const old = msg({ text: '次回も出展をご希望でしょうか。日程:11月14日 学会名:第41回総会' });
  assert.equal(schedulePlan(old, classification({ date: '2026-11-14' }), {}, now), null);
  const calendar = { list: async () => [{ id: 'e', summary: '定例会議', start: { dateTime: '2026-11-25T15:00:00+09:00' }, end: { dateTime: '2026-11-25T16:00:00+09:00' } }], reschedule: async () => assert.fail('must not clear time') };
  const result = await changeSchedule(msg({ text: '11/25の定例会議について確認です' }), classification(), { watch: {}, now, calendar, key: 'key' });
  assert.equal(result.pending, true);
});

test('calendar saves before-image journal before first mutation and preserves it across retry', async t => {
  const d = setup(t), m = msg({ text: '11/25 定例会議を15時に変更' }), key = messageKey(m);
  const original = { id: 'event', summary: '定例会議', start: { date: '2026-11-25' }, end: { date: '2026-11-26' } };
  const calendar = { list: async () => [original], reschedule: async () => {
    const files = fs.readdirSync(path.join(d.root, 'calendar-journal'));
    assert.equal(files.length, 1); const journal = JSON.parse(fs.readFileSync(path.join(d.root, 'calendar-journal', files[0])));
    assert.deepEqual(journal.before, original); throw new Error('timeout');
  } };
  const item = { message: m, classification: classification({ start: '2026-11-25T15:00:00+09:00' }) };
  await assert.rejects(act(item, key, { ...d, calendar: async () => calendar }), /timeout/);
  await assert.rejects(act(item, key, { ...d, calendar: async () => calendar }), /timeout/);
});

test('existing original-date event moves, ambiguous matches ask, older retried update cannot reverse newer update', async () => {
  const m = msg({ text: '11/24の定例会議を11/25 15時に変更' }), c = classification({ originalDate: '2026-11-24', start: '2026-11-25T15:00:00+09:00' });
  let patches = 0;
  const event = { id: 'old', summary: '定例会議', start: { date: '2026-11-24' } };
  const calendar = { list: async start => start.startsWith('2026-11-24') ? [event] : [], reschedule: async id => { patches++; return { id }; } };
  assert.equal((await changeSchedule(m, c, { watch: {}, now, calendar, key: 'key' })).eventId, 'old');
  assert.equal(patches, 1);
  calendar.list = async () => [event, { ...event, id: 'other' }];
  assert.equal((await changeSchedule(m, c, { watch: {}, now, calendar, key: 'key' })).pending, true);
  event.extendedProperties = { private: { catchReceivedAt: new Date(now).toISOString() } };
  calendar.list = async () => [event];
  assert.equal((await changeSchedule(m, c, { watch: {}, now, calendar, key: 'key' })).action, 'calendar_already_applied'); assert.equal(patches, 1);
});

test('calendar API patch strips attendee/notification injection and explicitly disables update mail', async () => {
  const client = createCalendarClient('token', async (url, options) => {
    assert.equal(new URL(url).searchParams.get('sendUpdates'), 'none');
    assert.equal(options.method, 'PATCH');
    const body = JSON.parse(options.body); assert.deepEqual(Object.keys(body), ['summary', 'start']);
    return new Response('{"id":"event"}');
  });
  await client.reschedule('event', { summary: '予定', start: { dateTime: '2026-11-25T15:00:00+09:00', date: null }, attendees: [{ email: 'outsider@example.org' }], sendUpdates: 'all' });
});

test('Lahaina submission saves photos, complete caption/deadline ask; daily-send approval never publishes', async t => {
  const d = setup(t), m = msg({ chat: '株式会社ラハイナ', attachments: [{ type: 'image', srcURL: 'mxc://host/photo' }], text: '本日の写真です' });
  save(path.join(d.home, '.claude/lahaina-daily-post/calendar.json'), [{ date: '2026-11-23', theme: 'ゆっくり休む日' }]);
  save(path.join(d.home, '.claude/lahaina-daily-post/standing-approval.json'), { approved: true });
  let downloads = 0;
  const item = { message: m, classification: classification({ kind: 'submission' }) };
  const result = await act(item, messageKey(m), { ...d, download: async () => { downloads++; return Buffer.from('image bytes'); } });
  assert.equal(result.status, 'pending'); assert.equal(result.deadline, '2026-11-23T20:00:00+09:00');
  const queue = JSON.parse(fs.readFileSync(result.queueFile)); assert.equal(queue.status, 'awaiting_approval');
  assert.equal(queue.theme, 'ゆっくり休む日'); assert.ok(fs.existsSync(queue.photos[0]));
  assert.ok(d.calls[0].text.includes(queue.caption)); assert.ok(d.calls[0].text.includes(queue.photos[0]));
  await act(item, messageKey(m), { ...d, download: async () => { downloads++; } });
  assert.equal(downloads, 1); assert.equal(d.asks.size, 1);
});

test('failed attachment is retained and recovered on retry, never marked completed', async t => {
  const d = setup(t), m = msg({ chat: '株式会社ラハイナ', attachments: [{ type: 'image' }] });
  const item = { message: m, classification: classification({ kind: 'submission' }) };
  const failed = await act(item, messageKey(m), { ...d, download: async () => { throw new Error('404 old gateway'); } });
  assert.equal(failed.status, 'retry'); assert.equal(JSON.parse(fs.readFileSync(failed.queueFile)).photos.length, 0);
  const recovered = await act(item, messageKey(m), { ...d, download: async () => Buffer.from('recovered') });
  assert.equal(recovered.status, 'pending'); assert.equal(JSON.parse(fs.readFileSync(recovered.queueFile)).photos.length, 1);
});

test('2h and overdue urgent reminders are once each; an approval answer is not proof of posting', async t => {
  const d = setup(t), key = 'k', queueFile = path.join(d.root, 'insta-queue/q.json');
  save(queueFile, { status: 'awaiting_approval' });
  const state = { items: { [key]: { message: msg(), status: 'pending', queueFile, inboxId: 'i', deadline: '2026-11-23T20:00:00+09:00', notifyText: 'caption' } } };
  const deps = { ...d, checkpoint: () => {}, readItem: () => ({ status: 'answered' }) };
  assert.equal(await remind(state, deps), 0);
  assert.equal(await remind(state, { ...deps, now: now + 60000 }), 1);
  assert.equal(await remind(state, { ...deps, now: now + 120000 }), 0);
  assert.equal(await remind(state, { ...deps, now: now + 3 * 3600000 }), 1);
  assert.equal(d.calls[0].urgent, true);
  save(queueFile, { status: 'published' }); await remind(state, deps); assert.equal(state.items[key].status, 'done');
});

test('reply and request create only inbox records; inbox forwarding failures propagate for retry', async t => {
  const d = setup(t);
  const reply = { message: msg({ sender: 'person@example.net' }), classification: classification({ kind: 'reply_needed', draft: '確認いたします。' }) };
  assert.equal((await act(reply, 'reply', d)).action, 'reply_drafted'); assert.equal(d.calls[0].kind, 'ask');
  assert.match(d.calls[0].text, /確認いたします/);
  assert.equal((await act({ ...reply, classification: classification({ kind: 'request' }) }, 'request', d)).status, 'pending'); assert.equal(d.calls[1].kind, 'info');
  await assert.rejects(act(reply, 'error', { ...d, inbox: async () => ({ id: 'saved', forwardError: 'offline' }) }), /delivery failed/);
});

test('automatic notification replies are completed without creating asks while human mail is unchanged', async t => {
  const d = setup(t), reply = classification({ kind: 'reply_needed', draft: '確認します。' });
  assert.equal(isNotificationSender({ sender: 'Google Apps Script <noreply-apps-scripts-notifications@google.com>', subject: 'Summary of failures for Google Apps Script' }), true);
  assert.equal(isNotificationSender({ automated: true, sender: 'tanaka@example.co.jp', subject: '見積のご相談' }), false);
  const gas = await act({ message: msg({ automated: true, sender: 'noreply-apps-scripts-notifications@google.com', subject: 'Summary of failures for Google Apps Script' }), classification: reply }, 'gas', d);
  const github = await act({ message: msg({ sender: 'GitHub <notifications@github.com>', subject: '[repo] CI failed' }), classification: reply }, 'github', d);
  assert.deepEqual([gas.action, github.action], ['auto_notification_skipped', 'auto_notification_skipped']);
  assert.deepEqual([gas.reason, github.reason], ['notification-sender-or-subject', 'notification-sender-or-subject']);
  assert.equal(gas.status, 'done'); assert.equal(github.status, 'done'); assert.equal(d.calls.length, 0);
  const human = await act({ message: msg({ automated: true, sender: 'tanaka@example.co.jp', subject: '見積のご相談' }), classification: reply }, 'human', d);
  assert.equal(human.action, 'reply_drafted'); assert.equal(d.calls.length, 1); assert.equal(d.calls[0].kind, 'ask');
});

test('automatic notification schedule changes are skipped while human schedule changes still ask', async t => {
  const d = setup(t), schedule = classification({ kind: 'schedule_change', title: 'Summary of failures', date: null });
  const automated = await act({ message: msg({ sender: 'noreply-apps-scripts-notifications@google.com', subject: 'Summary of failures' }), classification: schedule }, 'auto-schedule', d);
  assert.equal(automated.action, 'auto_notification_skipped'); assert.equal(automated.status, 'done'); assert.equal(d.calls.length, 0);
  const human = await act({ message: msg({ sender: 'person@example.net', subject: '日程変更' }), classification: schedule }, 'human-schedule', d);
  assert.equal(human.action, 'schedule_ask'); assert.equal(human.status, 'pending'); assert.equal(d.calls.length, 1);
});

test('unknown schedule date asks without requiring a calendar connection', async t => {
  const d = setup(t);
  const result = await act({ message: msg({ text: '会議の日程を変更したいです' }), classification: classification({ date: null }) }, 'unknown', d);
  assert.equal(result.action, 'schedule_ask'); assert.equal(d.calls[0].kind, 'ask');
});

test('bulk automatic FYIs do not consume the per-run human action budget', async t => {
  const d = setup(t), seen = [];
  const result = await run({ home: d.home, now, maxItems: 1 }, { ...d, readItem: () => null,
    collect: async ({ state }) => {
      for (let i = 0; i < 100; i++) state.items[`auto${i}`] = { message: msg({ id: String(i), automated: true, text: '自動通知です' }), status: 'new' };
      state.items.human = { message: msg({ text: 'お返事ください' }), status: 'new' }; return { counts: {}, failures: [] };
    }, classify: async m => { seen.push(m.text); return classification({ kind: 'reply_needed' }); } });
  assert.equal(result.deferred, 0); assert.equal(result.classified.none, 100); assert.deepEqual(seen, ['お返事ください']);
});

test('run checkpoints classification, retries side effects without reclassification, dedupes replay, one sanitized log per run', async t => {
  const d = setup(t); let classifications = 0, attempts = 0;
  const m = msg({ text: '秘密の連絡内容' }), key = messageKey(m);
  const deps = { ...d, readItem: () => ({ status: 'open' }),
    collect: async ({ state, checkpoint }) => { state.items[key] ||= { message: m, status: 'new' }; checkpoint(); return { counts: { line: 1 }, failures: [] }; },
    classify: async () => { classifications++; return classification({ kind: 'reply_needed' }); },
    inbox: async o => { if (attempts++ === 0) throw new Error('temporary'); return d.inbox(o); } };
  assert.equal((await run({ home: d.home, now }, deps)).status, 'error');
  assert.equal((await run({ home: d.home, now }, deps)).status, 'ok');
  assert.equal((await run({ home: d.home, now }, deps)).processed, 0); assert.equal(classifications, 1);
  const log = fs.readFileSync(path.join(d.home, '.claude/logs/catch-and-act.log'), 'utf8');
  assert.equal(log.trim().split('\n').length, 3); assert.ok(!log.includes(m.text));
});

test('run protects live lock and bounds work while leaving backlog durable', async t => {
  const d = setup(t), lock = path.join(d.root, '.lock'); fs.mkdirSync(d.root, { recursive: true }); fs.writeFileSync(lock, String(process.pid));
  await assert.rejects(run({ home: d.home, now }), /already running/); fs.unlinkSync(lock);
  const result = await run({ home: d.home, now, maxItems: 1 }, { ...d, readItem: () => null,
    collect: async ({ state }) => { for (const id of ['1', '2']) state.items[id] = { message: msg({ id }), status: 'new' }; return { counts: {}, failures: [] }; },
    classify: async () => ({ kind: 'none', method: 'keywords' }) });
  assert.equal(result.processed, 1); assert.equal(result.deferred, 1); assert.equal(result.keywordFallback, 1);
});

test('run batches 45 classifications as 20,20,5', async t => {
  const d = setup(t), sizes = [];
  const report = await run({ home: d.home, now, maxItems: 45, batchSize: 20 }, { ...d, readItem: () => null,
    collect: async ({ state }) => { for (let id = 0; id < 45; id++) state.items[id] = { message: msg({ id: String(id), text: '了解' }), status: 'new' }; return { counts: {}, failures: [] }; },
    classifyBatch: async messages => { sizes.push(messages.length); return messages.map(() => ({ kind: 'none', deadline: null, method: 'glm' })); } });
  assert.deepEqual(sizes, [20, 20, 5]); assert.equal(report.batches, 3); assert.equal(report.batchClassified, 45); assert.equal(report.processed, 45);
});

test('rate cap stops later batches and leaves unclassified state untouched', async t => {
  const d = setup(t); let calls = 0;
  const report = await run({ home: d.home, now, maxItems: 45, batchSize: 20 }, { ...d, readItem: () => null,
    collect: async ({ state }) => { for (let id = 0; id < 45; id++) state.items[id] = { message: msg({ id: String(id), text: '了解' }), status: 'new' }; return { counts: {}, failures: [] }; },
    classifyBatch: async messages => {
      calls++; if (calls === 2) throw Object.assign(new Error('cap'), { code: 'rate_capped' });
      return messages.map(() => ({ kind: 'none', deadline: null, method: 'glm' }));
    } });
  const state = JSON.parse(fs.readFileSync(path.join(d.root, 'state.json'), 'utf8'));
  assert.equal(calls, 2); assert.equal(Object.values(state.items).filter(item => item.status === 'new').length, 25);
  assert.equal(report.rateCapped, true); assert.equal(report.unclassifiedDueToCap, 25); assert.equal(report.failures.length, 0); assert.equal(report.status, 'ok');
});

test('successful retry clears rate cap error and second null uses keywords', async t => {
  const d = setup(t), retryMessage = msg({ id: 'retry', text: '了解' }), missMessage = msg({ id: 'miss', text: '資料作成をお願いします' });
  let round = 0;
  const collectItems = async ({ state }) => {
    state.items.retry ||= { message: retryMessage, status: 'retry', error: { code: 'rate_capped' } };
    state.items.miss ||= { message: missMessage, status: 'new' };
    return { counts: {}, failures: [] };
  };
  const classifyBatch = async messages => { round++; return messages.map(message => message.id === 'retry' ? ({ kind: 'none', deadline: null, method: 'glm' }) : null); };
  await run({ home: d.home, now, batchSize: 20 }, { ...d, readItem: () => null, collect: collectItems, classifyBatch });
  let state = JSON.parse(fs.readFileSync(path.join(d.root, 'state.json'), 'utf8'));
  assert.equal(state.items.retry.error, undefined); assert.equal(state.items.miss.classifyMiss, 1); assert.equal(state.items.miss.status, 'new');
  await run({ home: d.home, now: now + 1000, batchSize: 20 }, { ...d, readItem: () => null, collect: collectItems, classifyBatch });
  state = JSON.parse(fs.readFileSync(path.join(d.root, 'state.json'), 'utf8'));
  assert.equal(state.items.miss.classification.method, 'keywords'); assert.notEqual(state.items.miss.status, 'new'); assert.equal(round, 2);
});

test('hidden runner logging writes one JSON record to stdout without opening its redirected log', async t => {
  const d = setup(t), lines = []; t.mock.method(console, 'log', value => lines.push(value));
  const report = await run({ home: d.home, now, runnerLog: true }, { ...d, readItem: () => null, collect: async () => ({ counts: {}, failures: [] }) });
  assert.equal(lines.length, 1); assert.deepEqual(JSON.parse(lines[0]), report);
  assert.equal(fs.existsSync(path.join(d.home, '.claude/logs/catch-and-act.log')), false);
  assert.equal(fs.existsSync(path.join(d.root, '.lock')), false);
});

test('gateway downloads only Matrix assets using trusted upstream URL; binary survives read-only gateway', async t => {
  const d = setup(t), calls = [], bytes = Buffer.from([0, 255, 0, 128, 13]);
  const server = createGatewayServer({ gatewayToken: 'gateway-test', getUpstreamToken: () => 'upstream-test', readOnly: true, logPath: path.join(d.root, 'gateway.log'), fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/download')) return new Response(JSON.stringify({ srcURL: 'file:///beeper-cache/photo.jpg' }));
    return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } });
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`, configFile = path.join(d.home, 'gateway-config.json');
  save(configFile, { base, token: 'gateway-test' });
  const result = await downloadAttachment({ srcURL: 'mxc://host/photo' }, { env: { BEEPER_GATEWAY_CONFIG: configFile } });
  assert.deepEqual(result, bytes); assert.equal(calls.length, 2);
  for (const url of ['file:///C:/private', 'https://evil.example/a', 'mxc://host/photo?url=file:///x']) {
    const res = await fetch(base + '/gateway/attachment', { method: 'POST', headers: { Authorization: 'Bearer gateway-test' }, body: JSON.stringify({ url }) });
    assert.equal(res.status, 400);
  }
  assert.equal(calls.length, 2);
  const log = fs.readFileSync(path.join(d.root, 'gateway.log'), 'utf8'); assert.ok(!log.includes('upstream-test')); assert.ok(!log.includes('photo.jpg'));
});


const christmasNow = Date.parse('2026-12-25T13:15:00+09:00');
const visit = '12月28日14時に伺います';
const visitPlan = classification({ title: '田中様ご訪問', date: '2026-12-28', start: '2026-12-28T14:00:00+09:00' });
const decemberMsg = extra => msg({ ts: new Date(christmasNow - 1000).toISOString(), text: visit, ...extra });
const single = { chatType: 'single', chatId: 'chat1' };
const groupHeader = '<mailto:team+unsubscribe@googlegroups.com>';

const forum = { listUnsubscribe: groupHeader, labels: ['CATEGORY_FORUMS'], from: 'customer@example.co.jp', body: '皆様 ' + visit };
const footer = 'To unsubscribe from this group and stop receiving emails from it, send an email to team+unsubscribe@example.jp.';

async function collectDecember(mail = {}) {
  const state = { sources: {}, items: {} };
  const { failures } = await collect({ state, until: christmasNow, since: christmasNow - 60000, checkpoint() {},
    gmail: async () => ({ messages: [{ id: 'mail', internalDate: christmasNow, from: 'tanaka@example.jp', body: visit, ...mail }] }),
    accounts: async () => [{ id: 'line' }],
    chats: async () => ({ items: [{ accountID: 'line', id: 'chat1', type: 'single' }] }),
    messages: async () => ({ items: [{ id: 'line', timestamp: new Date(christmasNow).toISOString(), text: visit }] }),
  });
  assert.deepEqual(failures, []);
  return { mail: state.items['gmail:kim@orgiast.jp:mail'].message, line: state.items['line:chat1:line'].message };
}

test('collect saves Gmail broadcast reason and LINE chat identity and type', async () => {
  const { mail, line } = await collectDecember({ labels: ['CATEGORY_PROMOTIONS'] });
  assert.equal(mail.automated, true);
  assert.equal(mail.broadcast, 'mail-promotions');
  assert.equal(line.chatId, 'chat1');
  assert.equal(line.chatType, 'single');
});

async function expectBroadcast(t, message, reason, plan = visitPlan, history) {
  const d = setup(t);
  const result = await act({ message, classification: plan }, messageKey(message), {
    ...d, now: christmasNow, chatHistory: async () => history,
  });
  assert.deepEqual(result, { status: 'done', action: 'broadcast_schedule_skipped', reason });
  assert.equal(d.calls.length, 0);
}

test('LINE ワンネスヨガの一斉配信は予定も質問も作らない', async t => {
  const message = decemberMsg({ ...single, chat: '【ワンネスヨガ】コミュニティby美智子',
    text: '皆さん　メリークリスマス🎄\n📆12月28日（月）21時から（30分）\n皆さんのご参加をお待ちしています' });
  await expectBroadcast(t, message, 'line-one-way-broadcast',
    classification({ title: '皆さん　メリークリスマス🎄', date: '2026-12-28', start: '2026-12-28T21:00:00+09:00' }),
    { mine: 0, received: 13, complete: true });
});

for (const [name, mail, reason] of [
  ['クリスマスセール', { labels: ['CATEGORY_PROMOTIONS'], listUnsubscribe: groupHeader, body: 'クリスマスセール 12月28日23:59まで' }, 'mail-promotions'],
  ['ウェビナー', { listUnsubscribe: '<mailto:stop@example.jp>', subject: '無料ウェビナー' }, 'mail-automated'],
  ['求人サイト通知', { from: 'noreply@jobs.example.jp', subject: '新着求人' }, 'mail-automated'],
  ['Google グループのメルマガ', { listUnsubscribe: groupHeader, body: visit + ' 配信停止はこちら' }, 'mail-group-broadcast'],
  ['Google グループの件名', { listUnsubscribe: 'https://groups.google.com/x', subject: 'メールマガジン' }, 'mail-group-broadcast'],
  ['タイミー', { ...forum, from: 'supporter@timee.co.jp' }, 'mail-group-broadcast'],
  ['シェアフル', { ...forum, from: 'system@sharefull.com' }, 'mail-group-broadcast'],
  ['配信用サブドメイン', { ...forum, from: '担当者 <supporter@mail.sharefull.com>' }, 'mail-group-broadcast'],
  ['配信用差出人の返信', { ...forum, from: '担当者 <team.news@example.jp>', subject: 'Re: ご相談' }, 'mail-group-broadcast'],
  ['フッター付きメルマガ', { ...forum, body: visit + ' 配信停止はこちら ' + footer }, 'mail-group-broadcast'],
  ['独自の配信解除アドレス', { ...forum, body: visit + ' news+unsubscribe@example.com' }, 'mail-group-broadcast'],
  ['休業案内', { ...forum, subject: '臨時休業のお知らせ' }, 'mail-group-broadcast'],
  ['日付なしの広告', { labels: ['CATEGORY_PROMOTIONS'], body: 'クーポン配布中' }, 'mail-promotions'],
]) {
  test(name + 'は予定も質問も作らない', async t => {
    const collected = await collectDecember(mail);
    const plan = name === '日付なしの広告' ? classification({ date: null })
      : name === 'クリスマスセール' ? { ...visitPlan, start: '2026-12-28T23:59:00+09:00' } : visitPlan;
    await expectBroadcast(t, collected.mail, reason, plan);
  });
}

test('古い state の一括配信用差出人は除外する', async t => {
  await expectBroadcast(t, decemberMsg({ channel: 'gmail:old', automated: true, sender: 'newsletter@example.jp' }), 'mail-group-broadcast');
});

test('古い state の人のメールは予定を登録する', async t => {
  const d = setup(t), calendars = routingCalendars();
  const message = decemberMsg({ channel: 'gmail:old', automated: true, sender: forum.from });
  const result = await act({ message, classification: visitPlan }, messageKey(message), {
    ...d, now: christmasNow, getCalendar: calendars.getCalendar,
  });
  assert.equal(result.action, 'calendar_created');
  assert.equal(calendars.kimCal.calls.create.length, 1);
  assert.equal(d.calls.length, 0);
});

for (const [received, text] of [[8, '12月28日14時に配達します'], [5, visit], [1, '皆様 ' + visit]]) {
  test(`LINE 本人発言なし・受信${received}件の配信を除外する`, async t => {
    await expectBroadcast(t, decemberMsg({ ...single, text }), 'line-one-way-broadcast', visitPlan,
      { mine: 0, received, complete: false });
  });
}

for (const [name, email, line, watched] of [
  ['人のメール', { body: '皆様 ' + visit }],
  ['Google グループ宛ての人のメール', { listUnsubscribe: groupHeader, body: '皆様 ' + visit }],
  ['Google グループのフォーラム', { listUnsubscribe: groupHeader, labels: ['CATEGORY_FORUMS'] }],
  ['Google グループのソーシャル', { listUnsubscribe: groupHeader, labels: ['CATEGORY_SOCIAL'] }],
  ['グループ宛ての顧客の返信', { ...forum, subject: 'RE: 打合せ日程の件' }],
  ['グループ宛ての顧客の相談', { ...forum, subject: '出展日程のご相談' }],
  ['グループの英語フッター', { ...forum, body: visit + '\n' + footer }],
  ['グループの日本語フッター', { ...forum, body: visit + '\nこのグループから退会し、メールの受信を停止するには team+unsubscribe@example.jp' }],
  ['配信停止を引用した転送', { ...forum, subject: 'Fwd: ウェビナー', body: visit + ' 配信停止' }],
  ['newson さん', { ...forum, from: 'News <newson@example.com>' }],
  ['本人発言ありのLINE', null, { ...single, text: '皆様 ' + visit }],
  ['案件グループ', null, { chatType: 'group', text: '皆様 ' + visit }],
  ['種別不明の旧LINE', null, {}],
  ['watch指定のLINE', null, single, true],
  ['watch指定の広告分類メール', { labels: ['CATEGORY_PROMOTIONS'] }, null, true],
]) {
  test(name + 'は予定登録を維持する', async t => {
    const d = setup(t), calendars = routingCalendars();
    const message = email ? (await collectDecember(email)).mail : decemberMsg(line);
    if (email && !watched) {
      assert.equal(message.automated, !!email.listUnsubscribe);
      assert.equal(message.broadcast, null);
    }
    if (watched) d.watch = { events: [{ sender: message.sender, expires: '2026-12-31T00:00:00+09:00', date: '2026-12-29' }] };
    const reads = [];
    const result = await act({ message, classification: visitPlan }, messageKey(message), {
      ...d, now: christmasNow, getCalendar: calendars.getCalendar,
      chatHistory: async id => { reads.push(id); return { mine: line?.chatType === 'group' ? 0 : 1, received: 10, complete: false }; },
    });
    assert.deepEqual(reads, !watched && line?.chatType === 'single' ? ['chat1'] : []);
    assert.equal(result.action, 'calendar_created');
    assert.equal(calendars.kimCal.calls.create.length, 1);
    assert.equal(d.calls.length, 0);
  });
}

for (const received of [1, 4, null]) {
  test(`LINE ${received === null ? '履歴取得失敗' : '受信' + received + '件'}は予定を作らず確認する`, async t => {
    const d = setup(t), message = decemberMsg({ chatType: 'single', channel: 'line:a:b' });
    const reads = [];
    const result = await act({ message, classification: visitPlan }, messageKey(message), {
      ...d, now: christmasNow, chatHistory: async id => {
        reads.push(id);
        if (received === null) throw new Error('offline');
        return { mine: 0, received, complete: true };
      },
    });
    assert.deepEqual(reads, ['a:b']);
    assert.deepEqual(result, { status: 'pending', inboxId: 'inbox-0', action: 'schedule_ask' });
    assert.deepEqual(d.calls.map(c => c.kind), ['ask']);
  });
}

test('broadcast判定済みのメールでも返信案を作成する', async t => {
  const d = setup(t), { mail } = await collectDecember({ labels: ['CATEGORY_PROMOTIONS'] });
  const result = await act({ message: mail, classification: classification({ kind: 'reply_needed', draft: '確認します' }) }, messageKey(mail), d);
  assert.equal(result.action, 'reply_drafted');
  assert.equal(d.calls[0].kind, 'ask');
});

test('件名と開始時刻が異なる予定はAIカレンダーに作成し、そのIDを返す', async t => {
  const d = setup(t), calendars = routingCalendars(), message = decemberMsg();
  const previous = process.env.ORGIAST_HOME;
  process.env.ORGIAST_HOME = d.home;
  t.after(() => { if (previous === undefined) delete process.env.ORGIAST_HOME; else process.env.ORGIAST_HOME = previous; });
  const result = await act({ message, classification: { ...visitPlan, title: '田中様ご訪問 15:00' } }, messageKey(message),
    { ...d, now: christmasNow, getCalendar: calendars.getCalendar });
  assert.equal(result.action, 'calendar_created');
  assert.equal(result.calendarId, AI_CALENDAR);
  assert.equal(calendars.kimCal.calls.create.length, 0);
  assert.equal(calendars.aiCal.calls.create.length, 1);
  assert.equal(calendars.aiCal.events[0].start.dateTime, visitPlan.start);
});

test('LINE history ignores deleted rows, stops on own message and caps reads at three pages', async () => {
  for (const mine of [0, 1]) {
    let pages = 0;
    const history = await readChatHistory('chat1', async (id, options) => {
      assert.equal(id, 'chat1');
      assert.deepEqual(options, { limit: 100, direction: 'before', cursor: pages ? String(pages) : undefined });
      pages++;
      const items = [{ isDeleted: true, isSender: true }, { isDeleted: true }, {}];
      if (mine && pages === 2) items.push({ isSender: true });
      return { items, hasMore: true, oldestCursor: String(pages) };
    });
    assert.equal(pages, mine ? 2 : 3);
    assert.deepEqual(history, { mine, received: pages, complete: false });
  }
  assert.deepEqual(await readChatHistory('chat1', async () => ({ items: [{}] })), { mine: 0, received: 1, complete: true });
});

test('run caches injected history per chat only within that run', async t => {
  const d = setup(t), reads = [];
  for (const round of [1, 2]) {
    const report = await run({ home: d.home, now: christmasNow }, {
      inbox: d.inbox, calendar: d.calendar, classify: async () => visitPlan,
      chatHistory: async id => { reads.push(id); return { mine: 0, received: 5, complete: false }; },
      collect: async ({ state }) => {
        for (const [i, chatId] of ['one', 'one', 'two'].entries()) {
          const message = decemberMsg({ ...single, channel: 'line:' + chatId, chatId, id: round + '-' + i });
          state.items[messageKey(message)] = { message, status: 'new' };
        }
        return { counts: {}, failures: [] };
      },
    });
    assert.equal(report.actions.broadcast_schedule_skipped, 3);
  }
  assert.deepEqual(reads, ['one', 'two', 'one', 'two']);
});

test('free-mail people with bulk-looking local parts are not broadcast senders', async () => {
  const { mailBroadcastReason } = await import('./lib/broadcast-guard.mjs');
  const base = { automated: true, labels: ['CATEGORY_FORUMS'], listUnsubscribe: '<https://groups.google.com/a/example.com/group/x/subscribe>', subject: '面談日程のご相談', text: '12月28日14時はいかがでしょうか' };
  assert.equal(mailBroadcastReason({ ...base, sender: 'example.systems@gmail.com' }), null);
  assert.equal(mailBroadcastReason({ ...base, sender: 'Notice <system@example.net>' }), 'mail-group-broadcast');
});
