import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askCandidate, progressCandidate, chatAwId, normalizeExtractedItem, shouldAdvance, dueRepeatStage3 } from './lib/approval-chat-watch.mjs';
import { createDecisionEngine, replay, evaluate, main, runOnce, analysisPrompt, processBatch, selectRunMessages, renderStatus } from './approval-chat-watch.mjs';
import { createLlmJudge } from './lib/ask-classifier.mjs';
import { memoryScenario, at, message, incidentText } from './fixtures/kaizen-100.mjs';
import { deadlineRequest, promiseChatIo } from './lib/promise-chat-watch.mjs';

test('task札は実在するタスクだけ合格にし、照合経路が落ちても実体なしを通知する', async () => {
  const valid = memoryScenario(); valid.setTime('12:00');
  valid.promiseIo.readTasks = async () => [{ id: 'task:015/fixture', status: 'running' }];
  const messages = [message('task', '自動で確認します。【実体】task:015/fixture', '11:50')];
  assert.equal((await valid.chat(messages)).promises.checks[0].ok, true);
  assert.equal(valid.sends.length, 0);
  const broken = memoryScenario(); broken.setTime('12:00');
  broken.promiseIo.readTasks = async () => { throw new Error('inventory offline'); };
  const result = await broken.chat(messages);
  assert.equal(result.promises.checks[0].ok, false);
  assert.match(result.promises.problems[0].error, /タスク照合不可/);
  assert.equal(broken.sends.length, 1); assert.equal(broken.inbox.length, 1);
});

test('Beeper失敗も投稿枠を使い、残りを次回へ送る', async () => {
  const s = memoryScenario({ config: { maxPostsPerRun: 1 } }); s.setTime('12:00');
  let attempts = 0;
  s.promiseIo.send = async () => { attempts++; throw new Error('offline'); };
  await s.chat(['a', 'b'].map(id => message(id, '13時までに準備を', '11:37', true, id)));
  assert.equal(attempts, 1);
  assert.equal(Object.keys(s.state.promiseWatch.notices).length, 1);
  await s.chat([]);
  assert.equal(attempts, 2);
});

test('金さんの期限つき依頼は20分待ち、取得ページから消えても代理登録する', async () => {
  const s = memoryScenario();
  s.setTime('11:37'); await s.chat([message('request', '13時までに振込できる準備を', '11:37', true)]);
  s.setTime('11:56'); await s.chat([]); assert.equal(s.rows().length, 0);
  s.setTime('11:57'); await s.chat([]);
  assert.equal(s.rows().length, 1);
  assert.equal(s.rows()[0].declarer, '見張り');
  assert.equal(s.rows()[0].executor, 'ふわ');
  assert.equal(s.rows()[0].deadline, at('13:00'));
  assert.equal(s.rows()[0].prePush, at('12:30'));
  assert.equal(s.sends.length, 1);
  assert.ok(!s.sends[0].text.includes('\n'));
  s.setTime('12:00'); await s.chat([]); assert.equal(s.rows().length, 1);
});

test('同じチャット・同じ期限の行があれば二重登録せず、別チャットなら登録する', async () => {
  const s = memoryScenario({ ledger: '| P-20261218-1137-01 | 2026-12-18 11:37 | ふわ | | 2026-12-18 13:00 | ふわ | 準備 | 準備完了 | 2026-12-18 12:30 | fixture-chat |' });
  s.setTime('12:00');
  await s.chat([message('same', '13時までに準備を', '11:37', true), message('other', '13時までに準備を', '11:37', true, 'other-chat')]);
  assert.equal(s.rows().length, 2);
  assert.equal(s.sends.length, 1);
  assert.equal(s.sends[0].chatID, 'other-chat');
});

test('ふわの仕組み3文は不合格・期限を代理登録し、同じチャットへ1行出す', async () => {
  const s = memoryScenario(); s.setTime('12:50');
  const result = await s.chat([message('incident', incidentText, '12:50')]);
  assert.deepEqual(result.promises.checks[0].findings.map(row => row.reason), ['no-tag', 'no-tag', 'no-tag']);
  assert.equal(s.rows().length, 1);
  assert.equal(s.rows()[0].deadline, Date.parse('2026-12-31T12:00:00+09:00'));
  assert.equal(s.sends.length, 1);
  assert.match(s.sends[0].text, /実体なし/);
  assert.equal(s.sends[0].chatID, 'fixture-chat');
});

test('ふわの実体なし・期限不明は同じチャットとkim-inboxへ1回ずつ出す', async () => {
  const s = memoryScenario(); s.setTime('12:50');
  const messages = [message('unknown', '途中の確認は時刻で自動で回ります。', '12:50')];
  await s.chat(messages); await s.chat(messages);
  assert.equal(s.rows().length, 0);
  assert.equal(s.sends.length, 1);
  assert.equal(s.inbox.length, 1);
  assert.match(s.inbox[0].text, /実体なし・期限不明/);
});

test('Beeper失敗時も代理登録を残しinboxへ出す', async () => {
  const s = memoryScenario(); s.setTime('12:00');
  s.promiseIo.send = async () => { throw new Error('offline'); };
  await s.chat([message('request', '13時までに準備を', '11:37', true)]);
  assert.equal(s.rows().length, 1);
  assert.equal(s.inbox.length, 1);
  assert.match(s.inbox[0].text, /元チャットへ送信できません/);
});

test('maxPostsPerRunを守り、代理登録は先に済ませ、残りの通知を次回へ保持する', async () => {
  const s = memoryScenario({ config: { maxPostsPerRun: 1 } }); s.setTime('12:00');
  const messages = ['a', 'b', 'c'].map(id => message(id, '13時までに準備を', '11:37', true, `chat-${id}`));
  const first = await s.chat(messages);
  assert.equal(first.posts, 1); assert.equal(s.rows().length, 3);
  assert.equal(new Set(s.rows().map(row => row.promiseId)).size, 3);
  assert.equal(Object.keys(s.state.promiseWatch.notices).length, 2);
  await s.chat([]); await s.chat([]);
  assert.equal(s.sends.length, 3);
  assert.equal(Object.keys(s.state.promiseWatch.notices).length, 0);
});

test('代理登録の通知と従来の承認待ち投稿は同じmaxPostsPerRunを共有する', async () => {
  const s = memoryScenario({ config: { maxPostsPerRun: 1 } }); s.setTime('12:00');
  s.state.items.AW = openItem('AW', { firstSeenAt: '2026-12-18T11:00:00+09:00', deadlineAt: '2026-12-18T13:00:00+09:00' });
  const result = await s.chat([message('request', '13時までに準備を', '11:37', true)]);
  assert.equal(result.posts, 1);
  assert.equal(s.sends.length, 1);
  await s.chat([]);
  assert.equal(s.sends.length, 2);
});

test('事実の報告・過去の引用・質問は期限つき依頼にしない', () => {
  for (const text of ['13時までに完了しました', '「13時までに準備を」と依頼した', '13時までに準備できる？', '13時までに準備はしないで', '> 13時までに準備を']) {
    assert.equal(deadlineRequest(message('negative', text, '11:37', true)), null, text);
  }
});

test('dry-runは台帳・Beeper・inboxを書かず、後の本実行で登録する', async () => {
  const s = memoryScenario(); s.setTime('12:00');
  await s.chat([message('request', '13時までに準備を', '11:37', true)], { post: false });
  assert.equal(s.rows().length, 0); assert.equal(s.sends.length, 0); assert.equal(s.inbox.length, 0);
  await s.chat([]); assert.equal(s.rows().length, 1);
});

test('台帳書き込み失敗はinboxへ出し、次回に再試行する', async () => {
  const s = memoryScenario(); s.setTime('12:00');
  const write = s.promiseIo.ledger.write;
  s.promiseIo.ledger.write = async () => { throw new Error('ledger offline'); };
  await s.chat([message('request', '13時までに準備を', '11:37', true)]);
  assert.equal(s.inbox.length, 1); assert.equal(s.sends.length, 0);
  s.promiseIo.ledger.write = write;
  await s.chat([]); assert.equal(s.rows().length, 1); assert.equal(s.sends.length, 1);
});

test('実運用用アダプタも注入Driveで台帳とtask-inventoryを読み書きする', async () => {
  const s = memoryScenario(); let calls = 0;
  const io = promiseChatIo({ getDrive: async () => { calls++; return s.io; }, send: s.promiseIo.send, inbox: s.promiseIo.inbox });
  assert.equal(calls, 0);
  assert.equal(await io.ledger.read(), '');
  await io.ledger.write('fixture');
  assert.equal(await io.ledger.read(), 'fixture');
  assert.deepEqual(await io.readTasks(), []);
  assert.equal(calls, 1);
});

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'approval-chat-watch.json')));
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'approval-chat-watch', 'cases.json'))).messages;
const REAL_CORPUS_DIR = process.env.APPROVAL_CHAT_WATCH_REAL_CORPUS_DIR || 'C:\\Users\\USER\\gb-reports\\kaizen-K044-testset';

const askVerdict = { isAsk: true, isProgressQuestion: false, items: [{
  title: '備品の購入', decisionPoints: ['上限の承認'], deadlineAt: null, arrivalAt: '2026-12-16T10:00:00+09:00',
  kind: 'purchase', consequence: '納品に間に合わない', ledgerRef: null, isRepush: false,
}] };

function fakeDecisions() {
  return {
    async analyze(message) {
      if (message.id === 'a1') return askVerdict;
      return { isAsk: false, isProgressQuestion: message.id === 'k1', items: [] };
    },
    async resolves(item, message) { return { match: message.id === 'k2' }; },
    async registers() { return { match: false }; },
    async linksProgress() { return { match: true }; },
  };
}

function openItem(id, { chatID = 'batch-chat', firstSeenAt = '2026-12-15T08:00:00+09:00', deadlineAt = '2026-12-15T18:00:00+09:00' } = {}) {
  return { id, sourceMessageId: `source-${id}`, sourceText: id, chatID, chatName: 'ふわ', title: `件名${id}`, firstSeenAt,
    deadlineAt, deadlineBasis: 'テスト期限', consequence: `後続${id}が崩れる`, status: 'open', stage: 1, maxStage: 1,
    registration: 'registered', ledgerRef: '#1', lastActions: {}, actionCounts: {} };
}

function seededState(items) {
  return { version: 4, items: Object.fromEntries(items.map(item => [item.id, item])), incidents: [], seen: [], cursors: {}, postsPerDay: {} };
}

function batchReply(prompt, verdict = () => ({ isAsk: false, isProgressQuestion: false, items: [] })) {
  const rows = JSON.parse(prompt.slice(prompt.indexOf('発言一覧: ') + '発言一覧: '.length));
  return JSON.stringify({ results: rows.map(row => ({ id: row.id, ...verdict(row) })) });
}

test('候補、ID、未来の必着から期限を逆算する', () => {
  assert.equal(askCandidate('備品購入の承認をお願いします。'), true);
  assert.equal(progressCandidate('テーブルの購入って終わってる？'), true);
  assert.match(chatAwId('c', 'm', 0), /^AW-CHAT-[0-9a-f]{8}$/);
  const item = normalizeExtractedItem(askVerdict.items[0], FIX[0], CONFIG);
  assert.equal(item.deadlineAt, '2026-12-15T03:00:00.000Z');
  assert.equal(normalizeExtractedItem({ ...askVerdict.items[0], deadlineAt: '2020-01-01T00:00:00+09:00' }, FIX[0], CONFIG).deadlineAt, '2026-12-15T03:00:00.000Z');
});

test('実コーパスの依頼陽性14件と既知の進捗確認が前段を通る', t => {
  const dir = REAL_CORPUS_DIR;
  if (!fs.existsSync(path.join(dir, 'cases-real.json')) || !fs.existsSync(path.join(dir, 'corpus-muse-20261212-15.json'))) {
    return t.skip('非公開の実データが無い環境');
  }
  const cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases-real.json'), 'utf8'));
  const corpus = JSON.parse(fs.readFileSync(path.join(dir, 'corpus-muse-20261212-15.json'), 'utf8')).messages;
  const byId = new Map(corpus.map(message => [String(message.id), message]));
  const askIds = [...cases.asks.filter(row => row.expect).map(row => String(row.id)), '70481', '72009', '72194', '73241', '73487', '71067'];
  assert.equal(askIds.length, 14);
  for (const id of askIds) assert.equal(askCandidate(byId.get(id)?.text), true, `ask ${id}`);
  const progressIds = [...new Set([
    ...cases.progressQuestions.filter(row => row.expect).map(row => String(row.id)),
    '69929', '70755', '70943', '71722', '71784', '73088', '73408', '73485', '73687',
  ])];
  for (const id of progressIds) assert.equal(progressCandidate(byId.get(id)?.text), true, `progress ${id}`);
});

test('進捗確認は resolution 照合を呼ばず承認待ちを解決しない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-progress-resolution-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const item = openItem('AW-PROGRESS');
  const state = seededState([item]);
  let resolutionCalls = 0;
  const decisions = {
    async analyze() { return { isAsk: false, isProgressQuestion: true, items: [] }; },
    async matchMany(kind) {
      if (kind === 'resolution') { resolutionCalls++; return [item.id]; }
      return kind === 'progress' ? [item.id] : [];
    },
    async resolves() { resolutionCalls++; return { match: true }; },
  };
  const message = { chatID: item.chatID, chatName: item.chatName, id: 'progress-question',
    ts: '2026-12-15T09:00:00+09:00', fromKim: true, text: 'テーブルの購入って終わってる？' };
  await processBatch([message], { state, now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: { decisions } });
  assert.equal(resolutionCalls, 0);
  assert.equal(item.status, 'open');
  assert.equal(state.incidents.at(-1)?.awId, item.id);
});

test('本文にない期限を捨て、本文にある必着から購入期限を逆算する', () => {
  const raw = { ...askVerdict.items[0], deadlineText: '12月14日中に承認がなければ停止', deadlineAt: '2026-12-15T23:59:00+09:00' };
  const item = normalizeExtractedItem(raw, FIX[0], CONFIG);
  assert.equal(item.arrivalAt, '2026-12-16T01:00:00.000Z');
  assert.equal(item.deadlineAt, '2026-12-15T03:00:00.000Z');
  const inventedArrival = normalizeExtractedItem({ ...raw, arrivalAt: '2026-12-18T10:00:00+09:00' }, FIX[0], CONFIG);
  assert.equal(inventedArrival.arrivalAt, null);
  assert.equal(inventedArrival.deadlineAt, null);
});

test('購入の本文期限より必着逆算が早ければ崩れる期限と根拠を逆算にする', () => {
  const message = { ...FIX[0], text: '発注〜12月16日午前着' };
  const item = normalizeExtractedItem({ ...askVerdict.items[0], deadlineText: '発注〜12月16日午前着',
    deadlineAt: '2026-12-16T10:00:00+09:00', arrivalAt: '2026-12-16T12:00:00+09:00' }, message, CONFIG);
  assert.equal(item.deadlineAt, '2026-12-15T03:00:00.000Z');
  assert.equal(item.deadlineBasis, '必着 12/16 から逆算（前日12:00）');
});

test('ledgerRef は台帳番号だけを採る', () => {
  assert.equal(normalizeExtractedItem({ ...askVerdict.items[0], ledgerRef: 'ボード版2026-12-14-案1' }, FIX[0], CONFIG).ledgerRef, null);
  assert.equal(normalizeExtractedItem({ ...askVerdict.items[0], ledgerRef: '#98' }, FIX[0], CONFIG).ledgerRef, '#98');
  assert.equal(normalizeExtractedItem({ ...askVerdict.items[0], ledgerRef: '承認待ち #98' }, FIX[0], CONFIG).ledgerRef, '#98');
});

test('報告後の別件依頼と架空期限禁止をプロンプトで明示する', () => {
  const prompt = analysisPrompt({ ...FIX[0], text: '前半は報告。後半の可否はまだです。一言ください。' });
  assert.match(prompt, /前半が報告でも、後半に別件の可否・承認/);
  assert.match(prompt, /変える場合は一言ください.*false/);
  assert.match(prompt, /本文に書かれていない期限・日付・時刻を作らない/);
  assert.equal(askCandidate('完了報告です。別件の可否はまだです。一言ください。'), true);
});

test('分類上限450と approval-chat-watch のジョブ名を子プロセスへ渡す', async () => {
  assert.equal(CONFIG.llmCapPerHour, 450);
  let childEnv;
  const judge = createLlmJudge('deepseek', { llmCapPerHour: CONFIG.llmCapPerHour, job: 'approval-chat-watch', execute: async (_file, _args, options) => {
    childEnv = options.env; return { stdout: '{"ok":true}' };
  } });
  await judge('test');
  assert.equal(childEnv.ORGIAST_JOB, 'approval-chat-watch');
  assert.equal(childEnv.ORGIAST_LLM_CAP_CLASSIFICATION_PER_HOUR, '450');
});

test('12件の候補を8件ずつ2回で判定し、発言IDごとにキャッシュする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-run-cap-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0;
  const cacheFile = path.join(dir, 'cache.json');
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile,
    llm: async prompt => { calls++; return batchReply(prompt); },
    llm2: async () => { throw new Error('unexpected fallback'); } });
  const messages = Array.from({ length: 12 }, (_, index) => ({ chatID: `chat-${index}`, chatName: '案件', id: `m${index}`,
    ts: new Date(Date.parse('2026-12-15T09:00:00+09:00') + index * 1000).toISOString(), fromKim: false, text: '承認をお願いします' }));
  await decisions.prime(messages);
  assert.equal(calls, 2);
  for (const message of messages) assert.equal((await decisions.analyze(message)).isAsk, false);
  assert.equal(calls, 2);
  const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  assert.equal(Object.values(cache).filter(row => row['v3:analysis']).length, 12);
  const selected = selectRunMessages([
    { id: 'old', ts: '2026-12-15T09:29:59+09:00' },
    { id: 'edge', ts: '2026-12-15T09:30:00+09:00' },
    { id: 'new', ts: '2026-12-15T09:59:00+09:00' },
  ], { initial: true, now: '2026-12-15T10:00:00+09:00', lookbackMinutes: CONFIG.initialLookbackMinutes });
  assert.deepEqual(selected.map(x => x.id), ['edge', 'new']);
});

test('候補1件は10分たつまで判定しない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-batch-wait-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0;
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile: path.join(dir, 'cache.json'),
    llm: async prompt => { calls++; return batchReply(prompt); }, llm2: async () => { throw new Error('unexpected fallback'); } });
  const message = { chatID: 'wait-chat', chatName: '案件', id: 'wait-1', ts: '2026-12-15T09:00:00+09:00', fromKim: false, text: '承認をお願いします' };
  const state = { version: 4, items: {}, incidents: [], seen: [], cursors: {} };
  await processBatch([message], { state, now: Date.parse('2026-12-15T09:09:59+09:00'), config: CONFIG, reports: dir, deps: { decisions } });
  assert.equal(calls, 0);
  assert.equal(state.deferredCount, 1);
  await processBatch([message], { state, now: Date.parse('2026-12-15T09:10:00+09:00'), config: CONFIG, reports: dir, deps: { decisions } });
  assert.equal(calls, 1);
  assert.equal(state.deferredCount, 0);
});

test('日次150回で止め、保留件数を表示し、kim-inbox通知は同日1回だけ', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-daily-budget-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0, notifications = 0;
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile: path.join(dir, 'cache.json'),
    llm: async prompt => { calls++; return batchReply(prompt); }, llm2: async () => { throw new Error('unexpected fallback'); } });
  const messages = Array.from({ length: 1208 }, (_, index) => ({ chatID: `budget-${index}`, chatName: '案件', id: `budget-${index}`,
    ts: '2026-12-15T09:00:00+09:00', fromKim: false, text: '承認をお願いします' }));
  const state = { version: 4, items: {}, incidents: [], seen: [], cursors: {} };
  await processBatch(messages, { state, now: Date.parse('2026-12-15T10:00:00+09:00'), config: CONFIG, reports: dir,
    deps: { decisions, addInbox: async () => { notifications++; } } });
  assert.equal(calls, 150);
  assert.equal(state.llmUsageByDay['2026-12-15'].calls, 150);
  assert.equal(state.deferredCount, 8);
  assert.equal(notifications, 1);
  assert.match(renderStatus(state, false, new Date('2026-12-15T10:00:00+09:00')), /今日の LLM 使用 150\/150・保留 8件/);
  await processBatch(messages, { state, now: Date.parse('2026-12-15T10:05:00+09:00'), config: CONFIG, reports: dir,
    deps: { decisions, addInbox: async () => { notifications++; } } });
  assert.equal(calls, 150);
  assert.equal(notifications, 1);
});

test('[daily-cap] 後は同日中に再試行しない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-provider-cap-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0, notifications = 0;
  const dailyCap = Object.assign(new Error('[daily-cap] reached'), { code: 'daily_cap' });
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile: path.join(dir, 'cache.json'),
    llm: async () => { calls++; throw dailyCap; }, llm2: async () => { calls++; return '{}'; } });
  const messages = Array.from({ length: 16 }, (_, index) => ({ chatID: `provider-${index}`, chatName: '案件', id: `provider-${index}`,
    ts: '2026-12-15T09:00:00+09:00', fromKim: false, text: '承認をお願いします' }));
  const state = { version: 4, items: {}, incidents: [], seen: [], cursors: {} };
  const args = { state, now: Date.parse('2026-12-15T10:00:00+09:00'), config: CONFIG, reports: dir,
    deps: { decisions, addInbox: async () => { notifications++; } } };
  await processBatch(messages, args);
  await processBatch(messages, args);
  assert.equal(calls, 1);
  assert.equal(notifications, 1);
  assert.equal(state.deferredCount, 16);
  assert.equal(state.llmUsageByDay['2026-12-15'].blocked, true);
});

test('月末でも翌朝の前倒し判定が壊れない', () => {
  const item = { firstSeenAt: '2026-01-31T12:00:00+09:00', deadlineAt: '2026-02-01T04:00:00+09:00' };
  assert.equal(shouldAdvance(item, Date.parse('2026-01-31T22:30:00+09:00'), CONFIG), true);
});

test('承認待ち本文の番号違反はformat-rejectを一度だけpushする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-format-reject-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'format-chat', chatName: 'ふわ', id: 'format-1', ts: '2026-12-15T09:00:00+09:00', fromKim: false,
    text: '承認をお願いします\n2-1 送ってよいか\n3-1 日程を決めてよいか' };
  const decisions = { ...fakeDecisions(), async analyze() { return askVerdict; } };
  const state = seededState([]);
  await processBatch([message], { state, now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: { decisions } });
  await processBatch([message], { state, now: Date.parse(message.ts) + 60000, config: CONFIG, reports: dir, deps: { decisions } });
  const events = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(events.filter(row => row.type === 'format-reject').length, 1);
  const push = fs.readFileSync(path.join(dir, 'push-outbox', 'approval-chat-2026-12-15.md'), 'utf8');
  assert.equal((push.match(/【様式差し戻し・番号】/g) || []).length, 1);
});

test('承認待ち本文の行内括弧番号は番号差し戻しを一度だけpushする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-paren-format-reject-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'paren-format-chat', chatName: 'ふわ', id: 'paren-format-1', ts: '2026-12-15T09:00:00+09:00', fromKim: false,
    text: '承認をお願いします\n1 前件\n2 親：(1) A (2) B\n3 後件' };
  const decisions = { ...fakeDecisions(), async analyze() { return askVerdict; } };
  const state = seededState([]), args = { state, now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: { decisions } };
  await processBatch([message], args); await processBatch([message], args);
  const push = fs.readFileSync(path.join(dir, 'push-outbox', 'approval-chat-2026-12-15.md'), 'utf8');
  assert.equal((push.match(/【様式差し戻し・番号】/g) || []).length, 1);
  assert.match(push, /NUM_PAREN/);
});

test('操作依頼と番号違反は同じstateで一度だけ差し戻す', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-kim-op-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'op-chat', chatName: 'ふわ', id: 'op-1', ts: '2026-12-15T09:00:00+09:00', fromKim: false,
    text: '承認をお願いします\n2-1 金さんが別のセッションを開いて返す。手間ゼロの案もあります。' };
  const state = seededState([]), decisions = { ...fakeDecisions(), async analyze() { return askVerdict; } };
  const args = { state, now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: { decisions } };
  await processBatch([message], args); await processBatch([message], args);
  const push = fs.readFileSync(path.join(dir, 'push-outbox', 'approval-chat-2026-12-15.md'), 'utf8');
  assert.equal((push.match(/【様式差し戻し・金さんの操作】/g) || []).length, 1);
  assert.match(push, /KIM_OP_OPTION/); assert.match(push, /NUM_SINGLE_BRANCH/);
  assert.deepEqual(state.formatRejectedSourceIds, ['op-1']);
});

test('11:32型の文案は同じ投稿を再処理しても全文の差し戻しを一度だけ記録する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-fulltext-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'fulltext', chatName: 'ふわ', id: 'fulltext-1', ts: '2027-01-02T11:32:00+09:00', fromKim: false,
    text: '承認をお願いします。ヒアリングの文案を送ってよいか。詳細は hidden_files/orgiast/jan02_0930_hearing_draft_v3_20270102_0930.md にあります。' };
  const decisions = { ...fakeDecisions(), async analyze() { return askVerdict; } };
  const args = { state: seededState([]), now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: { decisions } };
  await processBatch([message], args);
  await processBatch([message], { ...args, now: args.now + 60000 });
  const push = fs.readFileSync(path.join(dir, 'push-outbox', 'approval-chat-2027-01-02.md'), 'utf8');
  assert.equal((push.match(/【様式差し戻し・全文】/g) || []).length, 1);
  assert.match(push, /FULLTEXT_LOCAL_PATH・FULLTEXT_POINTER_ONLY: 項目1：/);
  const events = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(events.filter(row => row.type === 'format-reject').map(row => row.codes),
    [['FULLTEXT_LOCAL_PATH', 'FULLTEXT_POINTER_ONLY']]);
  assert.deepEqual(args.state.formatRejectedSourceIds, [message.id]);
});

const representLabel = '【差し戻し・結果を反映して出し直し R-1691】';
const findingReport = { id: 'search', chatID: 'batch-chat', fromKim: false, ts: '2026-12-15T08:05:00+09:00',
  text: 'メールを調べた結果、午前の搬入は可能です。' };

function representScenario({ maxCalls = 10, grace = 10 } = {}) {
  const reports = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-represent-'));
  const item = openItem('AW-SEARCH', { deadlineAt: null });
  const state = seededState([item]);
  const prompts = [];
  const llm = async prompt => {
    prompts.push(prompt);
    if (prompt.includes('前提・材料')) return { match: prompt.includes('搬入') };
    if (prompt.includes('再提示された')) return { match: prompt.includes('最新の搬入案') };
    return { match: false };
  };
  const config = { ...CONFIG, representGraceMinutes: grace };
  const engine = limit => createDecisionEngine({ config, llm, llm2: llm, maxCalls: limit });
  const decisions = engine(maxCalls);
  const run = (minutes, messages, judge = decisions) => processBatch(messages, {
    state, config, reports, now: Date.parse(findingReport.ts) + minutes * 60000, deps: { decisions: judge, premiseJudge: null },
  });
  const file = path.join(reports, 'push-outbox', 'approval-chat-2026-12-15.md');
  const outbox = () => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  return { reports, item, state, prompts, run, outbox, engine };
}

test('R-1691 関連する結果から10分で1回だけ出し直しを促す。次の取得ページに発言がなくても動く', async () => {
  const s = representScenario();
  await s.run(0, [findingReport]);
  await s.run(9, []);
  assert.equal(s.outbox(), '');
  assert.equal((await s.run(10, [])).posts, 0);
  await s.run(15, [findingReport]);
  assert.equal(s.outbox().split(representLabel).length - 1, 1);
  assert.deepEqual(s.item.representPushedFor, ['search']);
  assert.equal(s.prompts.length, 1);
});

test('R-1691 5分後または猶予ちょうどに同じ承認待ちを出し直せば促さない', async () => {
  for (const minutes of [5, 10]) {
    const s = representScenario();
    await s.run(0, [findingReport]);
    const reply = { ...findingReport, id: 'again', ts: new Date(Date.parse(findingReport.ts) + minutes * 60000).toISOString(), text: '最新の搬入案です。' };
    await s.run(minutes, [reply]);
    await s.run(15, [findingReport, reply]);
    assert.equal(s.outbox(), '');
    assert.equal(s.prompts.filter(prompt => prompt.includes('再提示された')).length, 1);
  }
});

test('R-1691 別チャット・金さん・開始以前・結果以外は照合せず、別件の調査も通知しない', async () => {
  const s = representScenario();
  await s.run(12, [{ ...findingReport, id: 'kim', fromKim: true }, { ...findingReport, id: 'other', chatID: 'elsewhere' },
    { ...findingReport, id: 'early', ts: s.item.firstSeenAt }, { ...findingReport, id: 'done', text: '送信しました。' },
    { ...findingReport, id: 'different', text: '検索した結果、会議は明日です。' }]);
  assert.equal(s.prompts.length, 1);
  assert.equal(s.outbox(), '');
});

test('R-1691 上限でsameAskを保留したら再試行し、猶予後の出し直しは期限内としない', async () => {
  const s = representScenario({ maxCalls: 1, grace: 6 });
  await s.run(8, [findingReport, { ...findingReport, id: 'unrelated', text: '別件の文案です。', ts: '2026-12-15T08:08:00+09:00' },
    { ...findingReport, id: 'late', text: '最新の搬入案です。', ts: '2026-12-15T08:12:00+09:00' }]);
  assert.equal(s.outbox(), '');
  assert.equal(s.prompts.length, 1);
  await s.run(9, [], s.engine(2));
  assert.equal(s.prompts.length, 2);
  assert.ok(s.outbox().includes(representLabel));
});

test('R-1691 承認依頼の様式違反は1回だけ記録し、同じ発言で時間差の二重通知を出さない', async () => {
  const s = representScenario();
  const message = { ...findingReport, text: '調べた結果、搬入の文案は変更なしです。承認をお願いします。' };
  const decisions = { ...fakeDecisions(), async analyze() { return askVerdict; } };
  await s.run(0, [message], decisions);
  await s.run(12, [message], decisions);
  const events = fs.readFileSync(path.join(s.reports, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(events.filter(row => row.type === 'format-reject' && row.codes.includes('REPRESENT_MISSING')).length, 1);
  assert.equal(s.outbox().split(representLabel).length - 1, 1);
  assert.ok(s.outbox().includes(representLabel + 'REPRESENT_MISSING: '));
});

test('R-1691 既存案件だけを再提示した場合も参照だけの版を1回差し戻す', async () => {
  const s = representScenario();
  const message = { ...findingReport, text: '調べた結果、承認待ちの文案は変更なしです。旧版は無効。\n【反映】時刻は同じです。\n【出し直し】前の案のままです。' };
  const decisions = { ...fakeDecisions(), async sameAsk() { return { match: true }; },
    async analyze() { return { ...askVerdict, items: [{ ...askVerdict.items[0], isRepush: true }] }; } };
  await s.run(0, [message], decisions);
  await s.run(12, [message], decisions);
  assert.equal(Object.keys(s.state.items).length, 1);
  assert.equal(s.outbox().split(representLabel + 'REPRESENT_POINTER_ONLY: ').length - 1, 1);
});

test('R-1691 同じ返信の最新版は照合し、案件別・報告別に一度だけ通知する', async () => {
  const s = representScenario();
  s.state.items['AW-SECOND'] = openItem('AW-SECOND', { deadlineAt: null });
  const report = { ...findingReport, text: '搬入を調べた結果です。\n【出し直し】最新の搬入案です。\n【反映】時刻を修正。\nhttps://docs.google.com/document/d/fixture/edit' };
  await s.run(11, [report]);
  assert.equal(s.outbox(), '');
  const next = ['second', 'third'].map((id, i) => ({ ...findingReport, id, ts: '2026-12-15T08:2' + i + ':00+09:00' }));
  await s.run(30, next);
  await s.run(32, next);
  assert.equal(s.outbox().split(representLabel).length - 1, 4);
  for (const item of Object.values(s.state.items)) assert.deepEqual(item.representPushedFor, ['second', 'third']);
});

test('正しい番号の承認待ちはformat-rejectを出さない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-format-ok-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'format-ok', chatName: 'ふわ', id: 'format-ok-1', ts: '2026-12-15T09:00:00+09:00', fromKim: false,
    text: '承認をお願いします\n1 送ってよいか\n2 日程を決めてよいか' };
  const decisions = { ...fakeDecisions(), async analyze() { return askVerdict; } };
  const state = seededState([]);
  await processBatch([message], { state, now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: { decisions } });
  const events = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(events.some(row => row.type === 'format-reject'), false);
});

test('購入比較違反は一度だけpushとevent、合格表は出さない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-purchase-compare-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bad = { chatID: 'purchase-chat', chatName: 'ふわ', id: 'purchase-bad', ts: '2026-12-15T09:00:00+09:00', fromKim: false,
    text: '印刷を60,676円で注文する承認をお願いします。' };
  const decisions = { ...fakeDecisions(), async analyze() { return askVerdict; } };
  const state = seededState([]);
  await processBatch([bad], { state, now: Date.parse(bad.ts), config: CONFIG, reports: dir, deps: { decisions } });
  state.seen = []; state.cursors = {};
  await processBatch([bad], { state, now: Date.parse(bad.ts) + 60000, config: CONFIG, reports: dir, deps: { decisions } });
  const events = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(events.filter(row => row.type === 'purchase-compare-reject').length, 1);
  const push = fs.readFileSync(path.join(dir, 'push-outbox', 'approval-chat-2026-12-15.md'), 'utf8');
  assert.equal((push.match(/【様式差し戻し・購入比較】/g) || []).length, 1);
  const good = { ...bad, id: 'purchase-good', ts: '2026-12-15T09:02:00+09:00', text: `台紙を10,000円で印刷する承認をお願いします。
【同条件比較】条件: A4 500枚
| 業者 | 税込総額 | 着日 | 注文締切 |
|---|---|---|---|
| A社 | 10,000円 | 12/16 | 10:00 |
| B社 | 10,100円 | 12/16 | 10:00 |
| C社 | 10,200円 | 12/16 | 10:00 |
選定: A社（最安）` };
  await processBatch([good], { state, now: Date.parse(good.ts), config: CONFIG, reports: dir, deps: { decisions } });
  const after = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(after.filter(row => row.messageId === good.id && row.type.startsWith('purchase-compare')).length, 0);
});

test('再掲の購入承認待ちには購入比較の差し戻しを出さない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-purchase-repush-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'purchase-repush', chatName: 'ふわ', id: 'purchase-repush-1', ts: '2026-12-15T09:00:00+09:00', fromKim: false,
    text: '承認待ちの再掲です。印刷を60,676円で注文する承認をお願いします。' };
  const decisions = { ...fakeDecisions(), async analyze() { return { ...askVerdict, items: [{ ...askVerdict.items[0], isRepush: true }] }; } };
  const state = seededState([]);
  await processBatch([message], { state, now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: { decisions } });
  const eventsFile = path.join(dir, 'approval-chat-watch', 'events.jsonl');
  const events = fs.existsSync(eventsFile) ? fs.readFileSync(eventsFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  assert.equal(events.some(row => row.type === 'purchase-compare-reject'), false);
});

test('LLMは一次失敗時だけ二次へ進み、発言ID単位でキャッシュする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-cache-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let primary = 0, secondary = 0;
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile: path.join(dir, 'cache.json'),
    llm: async () => { primary++; throw new Error('down'); },
    llm2: async prompt => { secondary++; return batchReply(prompt, () => askVerdict); } });
  const message = { ...FIX[0], text: '購入の承認をお願いします', fromKim: false };
  await decisions.prepare([message]);
  assert.equal((await decisions.analyze(message)).isAsk, true);
  assert.equal((await decisions.analyze(message)).isAsk, true);
  assert.deepEqual([primary, secondary], [1, 1]);
});

test('台帳登録報告は LLM が非依頼としても番号ごとに登録済みの承認待ちにする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-ledger-rule-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const message = { chatID: 'ledger-chat', chatName: '金さん', id: 'ledger-99', ts: '2026-12-15T08:00:00+09:00', fromKim: false,
    text: 'EC-019-004（差し替え版）：承認待ち台帳へ #99 として全文登録しました。対象は push・PR・マージ・本番デプロイと権限付与で、期限は12月16日 18:00。' };
  const decisions = createDecisionEngine({ config: CONFIG, cacheFile: path.join(dir, 'cache.json'),
    llm: async prompt => batchReply(prompt), llm2: async () => { throw new Error('unexpected fallback'); } });
  await decisions.prepare([message]);
  const analysis = await decisions.analyze(message);
  assert.equal(analysis.isAsk, true);
  const state = { version: 3, items: {}, incidents: [], seen: [], cursors: {} };
  await processBatch([message], { state, now: Date.parse('2026-12-15T08:01:00+09:00'), config: CONFIG, reports: dir, deps: { decisions } });
  const [item] = Object.values(state.items);
  assert.ok(item);
  assert.equal(item.ledgerRef, '#99');
  assert.equal(item.deadlineAt, '2026-12-16T09:00:00.000Z');
  assert.equal(item.registration, 'registered');
});

test('replay は同じエンジンで登録漏れ・前倒し投稿・事故候補・解決を記録する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-chat-watch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = await replay({ messages: FIX, corpus: path.join(dir, 'unused.json'), from: '2026-12-14T16:25:00+09:00',
    to: '2026-12-15T08:00:00+09:00', step: 5, out: dir, config: CONFIG, deps: { decisions: fakeDecisions() } });
  const item = result.items[0];
  assert.equal(item.registration, 'missing');
  assert.equal(item.status, 'resolved');
  assert.equal(result.state.incidents.length, 1);
  assert.equal(result.events.filter(x => x.type === 'registration-missing').length, 1);
  assert.equal(result.events.filter(x => x.type === 'chat-post' && x.at.startsWith('2026-12-14T13:')).length, 1);
  assert.ok(fs.readFileSync(path.join(dir, 'summary.md'), 'utf8').includes('承認待ち全件'));
});

test('eval と replay は approval-chat-watch-eval のジョブ名を使う', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-eval-job-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'corpus-muse-20261212-15.json'), JSON.stringify({ messages: FIX }));
  fs.writeFileSync(path.join(dir, 'cases-real.json'), JSON.stringify({
    asks: [{ id: 'a1', expect: true, deadlineAt: '2026-12-15T03:00:00.000Z' }],
    progressQuestions: [{ id: 'k1', expect: true, linksTo: 'a1' }],
    resolution: [{ ask: 'a1', kimMessage: 'k2', expect: true }],
    timeline: { ask: 'a1', replayFrom: '2026-12-14T16:25:00+09:00', replayTo: '2026-12-15T08:00:00+09:00', stepMinutes: 5 },
  }));
  const jobs = [];
  const createJudge = (_provider, options) => {
    jobs.push(options.job);
    return async prompt => prompt.includes('発言一覧: ') ? batchReply(prompt)
      : prompt.includes('{"matches":[]}') ? '{"matches":[]}' : '{"match":false,"reason":""}';
  };
  await replay({ messages: [{ chatID: 'job', chatName: '案件', id: 'job-1', ts: '2026-12-15T09:00:00+09:00', fromKim: false, text: '承認をお願いします' }],
    corpus: path.join(dir, 'unused.json'), from: '2026-12-15T09:00:00+09:00', to: '2026-12-15T09:15:00+09:00', step: 5, out: path.join(dir, 'replay'),
    config: CONFIG, deps: { createJudge, cacheFile: path.join(dir, 'replay-cache.json') } });
  await evaluate(dir, CONFIG,
    { createJudge, cacheFile: path.join(dir, 'eval-cache.json') });
  assert.ok(jobs.length >= 4);
  assert.deepEqual([...new Set(jobs)], ['approval-chat-watch-eval']);
});

test('replay は初回 lookback を使わず期間の前半から未処理発言を古い順に処理する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-replay-lookback-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const messages = [
    { chatID: 'same-chat', chatName: '制作案件', id: 'before', ts: '2026-12-15T09:59:59+09:00', fromKim: false, text: '期間前の確認です' },
    { chatID: 'same-chat', chatName: '制作案件', id: 'early', ts: '2026-12-15T10:01:00+09:00', fromKim: false, text: '備品購入の承認をお願いします' },
    { chatID: 'same-chat', chatName: '制作案件', id: 'later', ts: '2026-12-15T10:04:00+09:00', fromKim: false, text: '後続の確認です' },
  ];
  const primed = [];
  const decisions = {
    ...fakeDecisions(),
    async prime(rows) { primed.push(...rows.map(row => row.id)); },
    async analyze(message) {
      if (message.id === 'early') return askVerdict;
      return { isAsk: false, isProgressQuestion: false, items: [] };
    },
    async resolves() { return { match: false }; },
  };
  const result = await replay({ messages, corpus: path.join(dir, 'unused.json'), from: '2026-12-15T10:00:00+09:00',
    to: '2026-12-15T10:05:00+09:00', step: 5, out: dir, config: CONFIG, deps: { decisions } });
  assert.deepEqual(primed, []);
  assert.deepEqual(result.state.seen, ['same-chat:before', 'same-chat:early', 'same-chat:later']);
  assert.ok(result.events.some(event => event.type === 'ask-detected' && event.messageId === 'early'));
});

test('期限なしは段階3投稿2回、push3回、72時間で見張り終了', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-cap-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const verdict = { ...askVerdict, items: [{ ...askVerdict.items[0], kind: 'other', arrivalAt: null }] };
  const decisions = { ...fakeDecisions(), async analyze(message) { return message.id === 'a1' ? verdict : { isAsk: false, isProgressQuestion: false, items: [] }; },
    async resolves() { return { match: false }; } };
  const result = await replay({ messages: [FIX[0]], corpus: path.join(dir, 'unused.json'), from: FIX[0].ts,
    to: '2026-12-17T17:00:00+09:00', step: 60, out: dir, config: CONFIG, deps: { decisions } });
  const item = result.items[0];
  assert.equal(item.status, 'watch-ended');
  assert.ok((item.actionCounts.s2 || 0) <= 3);
  assert.ok((item.actionCounts.s3 || 0) <= 2);
  assert.ok(result.events.some(x => x.type === 'watch-ended'));
});

test('同じ回・同じチャットの段階3を1通にまとめ、期限の近い順にする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-batch-post-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const items = [openItem('AW-LATE', { deadlineAt: '2026-12-15T20:00:00+09:00' }), openItem('AW-OVER', { deadlineAt: '2026-12-15T11:00:00+09:00' }), openItem('AW-NEAR', { deadlineAt: '2026-12-15T13:00:00+09:00' })];
  const state = seededState(items), now = Date.parse('2026-12-15T12:00:00+09:00');
  const result = await processBatch([], { state, now, config: { ...CONFIG, maxPostsPerRun: 10 }, reports: dir, deps: { decisions: fakeDecisions() } });
  assert.equal(result.posts, 1);
  const event = JSON.parse(fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split(/\r?\n/).at(-1));
  assert.deepEqual(event.awIds, ['AW-OVER', 'AW-NEAR', 'AW-LATE']);
  assert.ok(event.text.indexOf('AW-OVER') < event.text.indexOf('AW-NEAR') && event.text.indexOf('AW-NEAR') < event.text.indexOf('AW-LATE'));
});

test('6件のまとめ本文は5件と「ほか 1 件」にする', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-batch-five-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const items = Array.from({ length: 6 }, (_, index) => openItem(`AW-${index}`, { deadlineAt: `2026-12-15T${index + 13}:00:00+09:00` }));
  await processBatch([], { state: seededState(items), now: Date.parse('2026-12-15T12:00:00+09:00'), config: CONFIG, reports: dir, deps: { decisions: fakeDecisions() } });
  const text = JSON.parse(fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split(/\r?\n/).at(-1)).text;
  assert.match(text, /ほか 1 件は latest-approval-waiting-fuwa-chat\.md を見て/);
  assert.doesNotMatch(text, /AW-5｜/);
});

test('期限なしだけは投稿せず、登録猶予後にまとめpushだけ出す', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-no-deadline-push-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const item = { ...openItem('AW-NONE', { firstSeenAt: '2026-12-15T08:00:00+09:00', deadlineAt: null }), registration: 'pending', ledgerRef: null };
  const state = seededState([item]);
  let result = await processBatch([], { state, now: Date.parse('2026-12-15T08:19:00+09:00'), config: CONFIG, reports: dir, deps: { decisions: fakeDecisions() } });
  assert.equal(result.posts, 0); assert.equal(fs.existsSync(path.join(dir, 'push-outbox')), false);
  result = await processBatch([], { state, now: Date.parse('2026-12-15T08:20:00+09:00'), config: CONFIG, reports: dir, deps: { decisions: fakeDecisions() } });
  assert.equal(result.posts, 0);
  const files = fs.readdirSync(path.join(dir, 'push-outbox'));
  assert.deepEqual(files, ['approval-chat-2026-12-15.md']);
  assert.equal((fs.readFileSync(path.join(dir, 'push-outbox', files[0]), 'utf8').match(/^## /gm) || []).length, 1);
});

test('post停止中も段階4をkim-inboxへ1件1回だけ積む', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-inbox-without-post-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = seededState([openItem('AW-S4', { deadlineAt: '2026-12-15T12:30:00+09:00' })]);
  let inbox = 0;
  const args = { state, now: Date.parse('2026-12-15T12:00:00+09:00'), config: CONFIG, reports: dir, postSuppressed: true,
    deps: { decisions: fakeDecisions(), addInbox: async () => { inbox++; } } };
  await processBatch([], args); await processBatch([], args);
  assert.equal(inbox, 1); assert.equal(state.postsPerDay['2026-12-15'] || 0, 0);
});

test('投稿失敗でもrunOnceはpublishし、失敗回を投稿数に数えない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-post-failure-run-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = seededState([openItem('AW-FAIL-RUN', { deadlineAt: '2026-12-15T12:30:00+09:00' })]);
  const stateFile = path.join(dir, 'approval-chat-watch', 'state.json');
  fs.mkdirSync(path.dirname(stateFile), { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify(state));
  const exit = await runOnce({ post: true, reports: dir }, {
    now: '2026-12-15T12:00:00+09:00', config: CONFIG, decisions: fakeDecisions(),
    listChats: async () => ({ items: [], hasMore: false }), listMessages: async () => ({ items: [] }),
    beeperSend: async () => { throw new Error('Beeper unavailable'); }, addInbox: async () => {},
  });
  assert.equal(exit, 0);
  assert.equal(fs.existsSync(path.join(dir, 'latest-approval-waiting-fuwa-chat.md')), true);
  assert.equal(fs.existsSync(path.join(dir, 'approval-chat-watch', 'status.md')), true);
  const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(saved.postsPerDay['2026-12-15'] || 0, 0);
  const events = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(events.some(row => row.type === 'post-failed' && row.reason === 'Beeper unavailable'), true);
});

test('3回続けて投稿失敗した件は停止し、pushと段階4 inboxを1回だけ出す', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-post-failure-cap-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const item = openItem('AW-FAIL-3', { deadlineAt: '2026-12-15T12:30:00+09:00' });
  const state = seededState([item]);
  let attempts = 0;
  const inboxKeys = [];
  const args = { state, now: Date.parse('2026-12-15T12:00:00+09:00'), config: CONFIG, reports: dir, post: true,
    deps: { decisions: fakeDecisions(), beeperSend: async () => { attempts++; throw new Error('gate failed'); },
      addInbox: async row => { inboxKeys.push(row.dedupeKey || `approval-chat:${row.id}:s4`); } } };
  for (let run = 0; run < 4; run++) await processBatch([], args);
  assert.equal(attempts, 3); assert.equal(item.postFailureCount, 3);
  assert.equal(state.postsPerDay['2026-12-15'] || 0, 0);
  const outbox = fs.readFileSync(path.join(dir, 'push-outbox', 'approval-chat-2026-12-15.md'), 'utf8');
  assert.equal((outbox.match(/投稿失敗（gate failed）/g) || []).length, 1);
  assert.deepEqual(inboxKeys, ['approval-chat:AW-FAIL-3:s4', 'approval-chat:AW-FAIL-3:post-failed']);
});

test('投稿成功で連続失敗回数を0へ戻す', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-post-failure-reset-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const item = openItem('AW-FAIL-RESET', { deadlineAt: '2026-12-15T12:30:00+09:00' });
  item.postFailureCount = 2;
  await processBatch([], { state: seededState([item]), now: Date.parse('2026-12-15T12:00:00+09:00'), config: CONFIG, reports: dir, post: true,
    deps: { decisions: fakeDecisions(), beeperSend: async () => ({ ok: true }) } });
  assert.equal(item.postFailureCount, 0);
});

test('1チャットの投稿失敗後も別チャットを投稿する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-post-failure-continue-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = seededState([
    openItem('AW-FAIL-FIRST', { chatID: 'chat-a', deadlineAt: '2026-12-15T12:30:00+09:00' }),
    openItem('AW-SUCCEED-SECOND', { chatID: 'chat-b', deadlineAt: '2026-12-15T13:00:00+09:00' }),
  ]);
  const attempts = [];
  const result = await processBatch([], { state, now: Date.parse('2026-12-15T12:00:00+09:00'), config: CONFIG, reports: dir, post: true,
    deps: { decisions: fakeDecisions(), addInbox: async () => {}, beeperSend: async ({ chatID }) => {
      attempts.push(chatID); if (chatID === 'chat-a') throw new Error('first failed'); return { ok: true };
    } } });
  assert.deepEqual(attempts, ['chat-a', 'chat-b']);
  assert.equal(result.posts, 1); assert.equal(state.postsPerDay['2026-12-15'], 1);
});

test('まとめ投稿は1日6通で止まる', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-six-per-day-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const items = Array.from({ length: 7 }, (_, index) => ({ ...openItem(`AW-CAP-${index}`, { chatID: `chat-${index}`, deadlineAt: '2026-12-15T18:00:00+09:00' }), postedAt: '2026-12-15T09:00:00+09:00' }));
  const state = seededState(items);
  const result = await processBatch([], { state, now: Date.parse('2026-12-15T12:00:00+09:00'), config: { ...CONFIG, maxPostsPerRun: 10 }, reports: dir, deps: { decisions: fakeDecisions() } });
  assert.equal(result.posts, 6); assert.equal(state.postsPerDay['2026-12-15'], 6);
});

test('日次上限6通後も初回・夜間前倒しは出し、繰り返しだけを停める', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-cap-exempt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repeat = { ...openItem('AW-REPEAT', { chatID: 'repeat', firstSeenAt: '2026-12-14T08:00:00+09:00', deadlineAt: '2026-12-15T22:30:00+09:00' }),
    stage: 3, maxStage: 3, postedAt: '2026-12-15T09:00:00+09:00', lastActions: { s3: '2026-12-15T09:00:00+09:00' }, actionCounts: { s3: 1 } };
  const first = openItem('AW-FIRST', { chatID: 'first', firstSeenAt: '2026-12-15T12:00:00+09:00', deadlineAt: '2026-12-16T12:00:00+09:00' });
  const advance = { ...openItem('AW-ADVANCE', { chatID: 'advance', firstSeenAt: '2026-12-14T12:00:00+09:00', deadlineAt: '2026-12-16T10:00:00+09:00' }),
    postedAt: '2026-12-15T12:00:00+09:00', lastActions: { s3: '2026-12-15T12:00:00+09:00' }, actionCounts: { s3: 1 } };
  const state = seededState([repeat, first, advance]);
  state.postsPerDay['2026-12-15'] = 6;
  state.repeatPostsPerDay = { '2026-12-15': 6 };
  const result = await processBatch([], { state, now: Date.parse('2026-12-15T22:00:00+09:00'), config: { ...CONFIG, maxPostsPerRun: 10 }, reports: dir, deps: { decisions: fakeDecisions() } });
  const posts = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse).filter(x => x.type === 'chat-post');
  assert.equal(result.posts, 2);
  assert.deepEqual(posts.map(x => x.awIds[0]).sort(), ['AW-ADVANCE', 'AW-FIRST']);
  assert.equal(state.repeatPostsPerDay['2026-12-15'], 6);
  assert.equal(state.postLimitBlockedByDay['2026-12-15'], 1);
  assert.match(renderStatus(state, false, new Date('2026-12-15T22:00:00+09:00')), /日次上限で停止: 1件/);
});

test('登録猶予中は段階2 pushなし、猶予明けの登録漏れpushだけ1回出す', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-register-grace-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const item = { ...openItem('AW-GRACE', { firstSeenAt: '2026-12-15T16:30:00+09:00', deadlineAt: '2026-12-15T17:00:00+09:00' }), registration: 'pending', ledgerRef: null };
  const state = seededState([item]);
  await processBatch([], { state, now: Date.parse('2026-12-15T16:30:00+09:00'), config: CONFIG, reports: dir, deps: { decisions: fakeDecisions() } });
  let pushes = fs.existsSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'))
    ? fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse).filter(x => x.type === 'push') : [];
  assert.equal(pushes.length, 0);
  await processBatch([], { state, now: Date.parse('2026-12-15T16:50:00+09:00'), config: CONFIG, reports: dir, deps: { decisions: fakeDecisions() } });
  pushes = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse).filter(x => x.type === 'push');
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].reason, 'registration-missing');
  assert.equal(item.actionCounts.s2, 1);
});

test('resolve は --by 無しを拒否する', async () => {
  assert.equal(await main(['resolve', 'AW-CHAT-deadbeef'], { env: { APPROVAL_CHAT_WATCH_REPORTS: os.tmpdir() } }), 1);
});

test('isAsk=falseの判断発言も1回だけイベントとoutboxへ差し戻す', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-judgment-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const interim = path.join(dir, 'kaizen-interim'); fs.mkdirSync(interim);
  fs.copyFileSync(path.join(ROOT, 'tools', 'fixtures', 'judgment-gate', 'K-046.md'), path.join(interim, 'K-046.md'));
  const state = seededState([]), text = fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'judgment-gate', 'real-0953-candidates4.md'), 'utf8');
  const message = { id: 'jg-real-0953', chatID: 'chat-123456', chatName: 'ふわ', ts: '2026-12-15T09:53:00+09:00', fromKim: false, text };
  const args = { state, now: Date.parse(message.ts), config: CONFIG, reports: dir, deps: { decisions: fakeDecisions() } };
  await processBatch([message], args); await processBatch([message], args);
  const events = fs.readFileSync(path.join(dir, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(events.filter(row => row.type === 'judgment-gate').length, 1);
  assert.equal(events.find(row => row.type === 'judgment-gate').ok, false);
  const outbox = fs.readFileSync(path.join(dir, 'push-outbox', 'approval-chat-2026-12-15.md'), 'utf8');
  assert.equal((outbox.match(/【差し戻し・判断元】/gu) || []).length, 1);
});

	// ─── dueRepeatStage3（期限なし・段階3の純関数）────────────
	test('dueRepeatStage3: A 期限なし → 2h後 false・24h後 true・3回後48h間隔', () => {
	  const base = Date.parse('2026-12-18T10:00:00+09:00');
	  const item = { value: { oneTimeYen: 2000000 }, actionCounts: { s3: 0 }, lastActions: { s3: new Date(base).toISOString() } };
	  // 2h 後 → false（A は 24h 間隔）
	  assert.equal(dueRepeatStage3(item, base + 2 * 3600000, CONFIG), false);
	  // 24h 後 → true
	  assert.equal(dueRepeatStage3(item, base + 24 * 3600000, CONFIG), true);
	  // 3回後（firstEscalateAfter=3 超過）→ 48h 間隔
	  item.actionCounts.s3 = 3;
	  item.lastActions.s3 = new Date(base + 3 * 24 * 3600000).toISOString();
	  // 24h では足りない
	  assert.equal(dueRepeatStage3(item, base + 3 * 24 * 3600000 + 24 * 3600000, CONFIG), false);
	  // 48h → true
	  assert.equal(dueRepeatStage3(item, base + 3 * 24 * 3600000 + 48 * 3600000, CONFIG), true);
	});

	test('dueRepeatStage3: B 期限なし → 48h間隔', () => {
	  const base = Date.parse('2026-12-18T10:00:00+09:00');
	  const item = { value: { oneTimeYen: 300000 }, actionCounts: { s3: 0 }, lastActions: { s3: new Date(base).toISOString() } };
	  // 24h 後 → false（B は 48h 間隔）
	  assert.equal(dueRepeatStage3(item, base + 24 * 3600000, CONFIG), false);
	  // 48h 後 → true
	  assert.equal(dueRepeatStage3(item, base + 48 * 3600000, CONFIG), true);
	});

	test('dueRepeatStage3: value なし → 従来の 2h 間隔', () => {
	  const base = Date.parse('2026-12-18T10:00:00+09:00');
	  const item = { actionCounts: { s3: 0 }, lastActions: { s3: new Date(base).toISOString() } };
	  // 1h 後 → false（既定は 2h）
	  assert.equal(dueRepeatStage3(item, base + 3600000, CONFIG), false);
	  // 2h 後 → true
	  assert.equal(dueRepeatStage3(item, base + 2 * 3600000, CONFIG), true);
	});

	test('dueRepeatStage3: 上限に達した → false', () => {
	  const base = Date.parse('2026-12-18T10:00:00+09:00');
	  const item = { value: { oneTimeYen: 50000 }, actionCounts: { s3: 2 }, lastActions: { s3: new Date(base).toISOString() } };
	  // C なので既定の maxNoDeadlineStage3Posts=2 → 上限到達
	  assert.equal(dueRepeatStage3(item, base + 48 * 3600000, CONFIG), false);
	  // A は maxPosts=7
	  const aItem = { value: { oneTimeYen: 2000000 }, actionCounts: { s3: 6 }, lastActions: { s3: new Date(base).toISOString() } };
	  assert.equal(dueRepeatStage3(aItem, base + 48 * 3600000, CONFIG), true);
	  aItem.actionCounts.s3 = 7;
	  assert.equal(dueRepeatStage3(aItem, base + 48 * 3600000, CONFIG), false);
	});

	// ─── 期限なし A の escalation（kim-inbox + incident）────────
	test('期限なし A: firstEscalateAfter で kim-inbox・maxPosts で incident', async t => {
	  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-escalation-no-deadline-'));
	  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	  const inboxCalls = [];
	  const item = {
	    id: 'AW-ESCALATE-A', chatID: 'esc-chat', chatName: 'ふわ', title: '大型改善の承認',
	    firstSeenAt: '2026-12-18T08:00:00+09:00', deadlineAt: null, status: 'open', stage: 3, maxStage: 3,
	    value: { oneTimeYen: 2000000 }, registration: 'registered', ledgerRef: '#1',
	    lastActions: {}, actionCounts: {}, postedAt: '2026-12-18T08:00:00+09:00',
	  };
	  const state = seededState([item]);
	  const decisions = { ...fakeDecisions(), async resolves() { return { match: false }; } };
	  const base = Date.parse('2026-12-18T14:00:00+09:00'); // 6h 後 → 段階3
	  const addInbox = async row => { inboxCalls.push(row); };
	  const args = { state, now: base, config: CONFIG, reports: dir, post: true, deps: { decisions, addInbox } };
	  // 24h 後（1回目）→ dueRepeat は true。escalation は発火しない（count=1, firstEscalateAfter=3）
	  await processBatch([], { ...args, now: base + 24 * 3600000 });
	  assert.equal(inboxCalls.length, 0);
	  assert.equal(state.incidents.length, 0);
	  // 48h 後（2回目）→ まだ
	  await processBatch([], { ...args, now: base + 48 * 3600000 });
	  assert.equal(inboxCalls.length, 0);
	  // 72h 後（3回目 count=3）→ kim-inbox 発火
	  await processBatch([], { ...args, now: base + 72 * 3600000 });
	  assert.equal(inboxCalls.length, 1);
	  assert.match(inboxCalls[0].text, /【効果大・未決】大型改善の承認/);
	  assert.equal(inboxCalls[0].dedupeKey, 'approval-chat:AW-ESCALATE-A:escalate');
	  // 同じ時間で再実行 → 二重に呼ばない
	  await processBatch([], { ...args, now: base + 72 * 3600000 });
	  assert.equal(inboxCalls.length, 1);
	  // 120h 後（3 + 48h = 5回目）
	  await processBatch([], { ...args, now: base + 120 * 3600000 });
	  assert.equal(inboxCalls.length, 1);
	  assert.equal(state.incidents.length, 0);
	  // 168h 後（4回目）→ 48h間隔でcount=5
	  await processBatch([], { ...args, now: base + 168 * 3600000 });
	  assert.equal(inboxCalls.length, 1);
	  assert.equal(state.incidents.length, 0);
	  // 216h 後（5回目）→ count=6
	  await processBatch([], { ...args, now: base + 216 * 3600000 });
	  assert.equal(state.incidents.length, 0);
	  // 264h 後（6回目 count=7）→ maxPosts で incident
	  await processBatch([], { ...args, now: base + 264 * 3600000 });
	  assert.equal(state.incidents.length, 1);
	  assert.equal(state.incidents[0].awId, 'AW-ESCALATE-A');
	  // 再実行 → 二重に push しない
	  await processBatch([], { ...args, now: base + 264 * 3600000 });
	  assert.equal(state.incidents.length, 1);
	  assert.equal(inboxCalls.length, 1);
	});
