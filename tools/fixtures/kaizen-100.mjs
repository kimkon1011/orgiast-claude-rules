import { processBatch } from '../approval-chat-watch.mjs';
import { runCli, parseLedger } from '../promise-watch.mjs';

export const at = time => Date.parse(`2026-12-18T${time}:00+09:00`);
export const incidentText = '期限のある仕事は、受けた時点で期限から逆算して段取りを組みます。途中の確認は時刻で自動で回り、止まっていたら期限より前に私から出します。保険料の支払い期限（12月31日）も同じ形で回します。';
export const orderId = '20261218-1137-015-transfer-ready';
export const partialSummary = `## 指示 ${orderId}（11:50）振込準備シートを作成。振込元の残高は未確認。振込は未実行\n- 判断待ち（kim）`;
export const chatConfig = {
  registerGraceMinutes: 20, maxPostsPerRun: 3, maxPostsPerDay: 6, dailyLlmBudget: 150,
  stages: { s2Hours: 24, s3Hours: 8, s4Hours: 2, noDeadline: { s2Hours: 3, s3Hours: 6 } },
  repeat: { s2Hours: 3, s3Hours: 2, s4Minutes: 30, s4Max: 3 },
  quietHours: { start: '23:00', end: '07:00', advanceFrom: '22:00' },
  maxPushesPerItem: 3, maxNoDeadlineStage3Posts: 2, noDeadlineStopHours: 72,
};

export function message(id, text, time, fromKim = false, chatID = 'fixture-chat') {
  return { id, text, ts: new Date(at(time)).toISOString(), fromKim, chatID, chatName: '試験チャット' };
}

// Drive、Beeper、outbox、inbox、状態保存はメモリだけを使う。
export function memoryScenario({ ledger = '', config = {} } = {}) {
  let now = at('11:35');
  const files = new Map([['promise-ledger.md', ledger]]);
  const sends = [], inbox = [], pushes = [], events = [];
  const state = { items: {}, seen: [], incidents: [], cursors: {} };
  const io = {
    async read(name) { return { text: files.get(name) ?? '', missing: !files.has(name) }; },
    async write(name, text) { files.set(name, text); if (name.startsWith('push-outbox/')) pushes.push({ name, text, at: now }); },
    async append(pc, text) { files.set(`order-${pc}.md`, `${files.get(`order-${pc}.md`) ?? ''}\n${text}`); },
  };
  const send = async options => { sends.push({ ...options, at: now }); };
  const addInbox = async (text, key) => { inbox.push({ text, key, at: now }); };
  const promiseIo = {
    ledger: { read: async () => files.get('promise-ledger.md') ?? '', write: text => io.write('promise-ledger.md', text) },
    readTasks: async () => [], send, inbox: addInbox,
  };
  const deps = {
    promiseIo,
    decisions: {
      analyze: async () => ({ isAsk: false, isProgressQuestion: false, items: [] }),
      resolves: async () => ({ match: false }), registers: async () => ({ match: false }),
    },
    event: (_dir, row) => events.push(row),
    pushBatch: (_dir, rows) => { if (rows.length) pushes.push({ rows, at: now }); },
    beeperSend: send, addInbox: async item => addInbox(item.inboxText || item.title, item.dedupeKey),
    saveState: async () => {},
  };
  return {
    files, sends, inbox, pushes, events, state, io, promiseIo, deps,
    get now() { return now; }, setTime(time) { now = at(time); },
    rows: () => parseLedger(files.get('promise-ledger.md') ?? ''),
    async chat(messages, options = {}) {
      return processBatch(messages, { state, now, config: { ...chatConfig, ...config },
        reports: new URL('../../.tmp-kaizen100/memory-unused/', import.meta.url).pathname,
        post: true, deps, ...options });
    },
    async watch(options = {}) {
      return runCli(['--act', '--pcs', '015'], { io, inbox: addInbox, beeperSend: send,
        now: () => now, log: () => {}, config: { implicitFreshHours: 6, maxActionsPerRun: 6 }, ...options });
    },
  };
}
