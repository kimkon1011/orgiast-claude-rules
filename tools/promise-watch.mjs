#!/usr/bin/env node
// 期限付きの約束（切替・引き取り宣言）を期限到来時に機械で照合する promise-watch
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseOrderEntries, buildReissueBlock, formatJst, fixtureDeps as pickupFixtureDeps } from './order-pickup-watch.mjs';
import { headingOrderId } from './order-poll-standard.mjs';
import { isEntry } from './is-entry.mjs';
import { extractIds, buildAppended, verifyAppend } from './order-append.mjs';

// デバッグ用の簡単なロガー
const debugLog = (...args) => {
  if (process.env.DEBUG_PROMISE_WATCH) {
    console.error('[DEBUG]', ...args);
  }
};

const execFileP = promisify(execFile);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MINUTE = 60_000;
const HEADING_RE = /^#{1,6}\s+/;

// --- 完了判定 ---

// --- 期限読み取り（実際の order の書き方に対応） ---

const TZ_OFFSET = 9 * 60; // JST offset in minutes

function jstMs(year, month, day, hour = 0, minute = 0) {
  return Date.UTC(+year, +month - 1, +day, +hour - TZ_OFFSET / 60, +minute);
}

/**
 * entry から期限を読み取る。
 * - entry.deadline があればそれを優先（parseOrderEntries の deadlineFromText が読めた場合）
 * - 無ければ orderText からエントリの領域を探し、その領域内で「期限」を含む行から最も早い日付を返す
 * - orderText が無ければ entry.body のみから探す
 */
export function deadlineOfEntry(entry, orderText = null) {
  if (entry.deadline != null) return entry.deadline;

  // 検索対象のテキスト：orderText があれば entry の領域を切り出す
  let searchText;
  if (orderText) {
    const lines = orderText.split(/\r\n|\r|\n/);
    const entryIdx = lines.findIndex(l => l.includes(entry.id));
    if (entryIdx < 0) {
      // fallback to body-only
      searchText = entry.body || '';
    } else {
      // 次のエントリの見出し（## 指示 / ## 再発行指示）まで、末尾まで
      let endIdx = lines.length;
      for (let i = entryIdx + 1; i < lines.length; i++) {
        const l = lines[i];
        if (/^\s*#{1,6}\s+(?:指示|再発行指示|引き継ぎ指示)/.test(l) && !l.includes(entry.id)) {
          endIdx = i;
          break;
        }
      }
      searchText = lines.slice(entryIdx, endIdx).join('\n');
    }
  } else {
    searchText = entry.body || '';
  }

  const lines = searchText.split(/\r\n|\r|\n/);

  // 「期限」を含む行を探す（見出し `#… 期限` を含む）
  const deadlineLines = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('期限')) {
      deadlineLines.push({ index: i, line: line });
    }
  }
  
  // 「本日中」「本日」の処理
  if (deadlineLines.length === 0) {
    if (/本日中|本日/.test(searchText) && entry.placedAt != null) {
      const d = new Date(entry.placedAt + TZ_OFFSET * 60_000);
      return jstMs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 23, 59);
    }
    return null;
  }

  let candidates = [];

  for (const dl of deadlineLines) {
    const line = dl.line;
    // 見出し行（#… 期限）かどうか
    const isHeadingOnly = /^#{1,6}\s*期限\s*$/.test(line.trim());

    if (isHeadingOnly) {
      // 次の空でない行から最大3行の中から日付を探す
      let count = 0;
      for (let i = dl.index + 1; i < lines.length && count < 3; i++) {
        const l = lines[i].trim();
        if (!l) continue;
        count++;
        const dates = extractDates(l);
        candidates.push(...dates);
      }
    } else {
      // その行から日付を取得
      const dates = extractDates(line);
      candidates.push(...dates);
      
      // 「本日中」「本日」の処理もここで行う（日付が見つからない場合）
      if (dates.length === 0 && /本日中|本日/.test(line) && entry.placedAt != null) {
        const d = new Date(entry.placedAt + TZ_OFFSET * 60_000);
        candidates.push(jstMs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 23, 59));
      }
    }
  }

  // 全ての候補から最も早い日付を返す
  if (candidates.length === 0) {
    // 最後に全体のテキストで「本日中」「本日」をチェック
    if (/本日中|本日/.test(searchText) && entry.placedAt != null) {
      const d = new Date(entry.placedAt + TZ_OFFSET * 60_000);
      return jstMs(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 23, 59);
    }
    return null;
  }
  
  // 最も早い日時を返す
  candidates.sort((a, b) => a - b);
  return candidates[0];
}

function extractDates(text) {
  const results = [];
  const re = /20\d{2}[-/]\d{1,2}[-/]\d{1,2}(?:\s+\d{1,2}:\d{2})?/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const dt = m[0].match(/(20\d{2})[-/](\d{1,2})[-/](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (dt) {
      const ms = jstMs(dt[1], dt[2], dt[3], dt[4] ?? 23, dt[5] ?? 59);
      results.push(ms);
    }
  }
  return results;
}

export function completionOf(id, summaryText, doneWhen = '') {
  const lines = summaryText.split(/\r\n|\r|\n/);
  const sections = [];
  let currentSection = null;

  for (const line of lines) {
    const isHeading = HEADING_RE.test(line);
    if (isHeading) {
      // Check if heading mentions the target id or "元指示 <id>"
      const hasId = line.includes(id) || new RegExp(String.raw`元指示\s+` + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(line);
      // Also check for id-r<digits> or id-to<3digits>-r<digits>
      const extendedId = new RegExp(String.raw`${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:-r\d+|-to\d{3}-r\d+)?`).test(line);
      if (extendedId) {
        if (currentSection) sections.push(currentSection);
        currentSection = { heading: line, lines: [] };
        continue;
      }
      // If no id match, it's a different section
      if (currentSection) sections.push(currentSection);
      currentSection = null;
    }
    if (currentSection) currentSection.lines.push(line);
  }
  if (currentSection) sections.push(currentSection);

  // Use the last matching section
  const section = sections[sections.length - 1];
  if (!section) return { state: 'none', heading: null, line: null };

  const heading = section.heading;
  const first5 = section.lines.slice(0, 5).join('\n');

  // Check stopping keywords first (they take priority if present)
  // 仕様: 見出し行と節の先頭5行だけで探す
  const scope = first5 + '\n' + heading;
  const stopWords = ['停止', '止め', 'ふわへ返す', '未実施', '未完', '未掲載', '金さん待ち'];
  const hasStop = stopWords.some(w => scope.includes(w));

  const hasDone = first5.includes('完了') || heading.includes('完了');

  if (hasStop) return { state: 'stopped', heading, line: section.lines[0] };
  const wholeSection = [heading, ...section.lines].join('\n');
  if (/未実行|未確認|判断待ち|未送信|未登録|未着手|保留/.test(wholeSection)) {
    return { state: 'partial', heading, line: section.lines.find(line => /未実行|未確認|判断待ち|未送信|未登録|未着手|保留/.test(line)) || heading };
  }
  if (hasDone && doneWhen && !wholeSection.includes(doneWhen)) return { state: 'partial', heading, line: `完了条件未確認: ${doneWhen}` };
  if (hasDone) return { state: 'done', heading, line: section.lines[0] };
  return { state: 'recorded', heading, line: section.lines[0] };
}

// --- 約束台帳の解析 ---

export function parseLedger(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const rows = [];
  for (const line of lines) {
    const trimmed = line.trim();
    // 区切り行・見出し行を無視
    if (!trimmed.startsWith('|') || trimmed.startsWith('|---') || trimmed.startsWith('| 約束ID') || trimmed.length < 5) continue;
    const cells = trimmed.split('|').slice(1, -1).map(c => c.trim());
    if (cells.length < 7) continue;
    const [promiseId, declaredAt, declarer, targetId, deadline, executor, executorDetail, doneWhen = '', prePush = '', chat = ''] = cells;
    const deadlineMs = Date.parse(deadline.replace(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/, '$1-$2-$3T$4:$5+09:00'));
    rows.push({
      promiseId: promiseId.trim(),
      declaredAt: declaredAt.trim(),
      declarer: declarer.trim(),
      targetId: targetId.trim(),
      deadline: Number.isNaN(deadlineMs) ? null : deadlineMs,
      deadlineRaw: deadline.trim(),
      executor: executor.trim(),
      executorDetail: executorDetail.trim(),
      doneWhen,
      prePush: prePush ? Date.parse(prePush.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/, '$1T$2+09:00')) : null,
      chat,
    });
  }
  return rows;
}

// --- 決定ロジック（純関数）---

export function decide(item, { now, state, completion, config }) {
  const stage = state?.stage ?? 0;
  const firedAt = state?.firedAt ? Date.parse(state.firedAt) : null;
  const nextCheckAt = state?.nextCheckAt ? Date.parse(state.nextCheckAt) : null;
  const doneNotified = state?.doneNotified ?? false;

  // 完了検知（baseline でも done は通知する）
  if (completion.state === 'done') {
    // 完了検知を出すのは、明示の約束か、期限到来・未完了を一度出した暗黙の件だけ（済んだ指示で上限を使い切らない）
    const notifiable = item.kind !== 'implicit' || stage >= 1;
    if (!doneNotified && notifiable) return { plan: 'notify-done', stage, nextStage: -1, doneNotified: true };
    if (!notifiable) return { plan: 'wait', stage, nextStage: stage, doneNotified: true };
    return { plan: 'wait', stage, nextStage: stage };
  }

  // baseline の暗黙の件：何もしない
  if (stage === -2) return { plan: 'wait', stage, nextStage: -2 };

  // stage 3 以降（打ち切り済み）は以後なにもしない
  if (stage >= 3) return { plan: 'wait', stage, nextStage: stage };

  // 暗黙：recorded は行動しない（状態表にだけ載せる）
  if (item.kind === 'implicit' && completion.state === 'recorded') {
    return { plan: 'wait', stage, nextStage: stage };
  }

  // 暗黙：初見（state に stage が未設定）で期限が implicitFreshHours 以上前 → baseline
  if (item.kind === 'implicit' && (state == null || state.stage == null)) {
    const freshHours = config.implicitFreshHours ?? 6;
    if (now - item.deadline > freshHours * 60 * MINUTE) {
      return { plan: 'baseline', stage: null, nextStage: -2 };
    }
  }

  if (now < item.deadline) {
    if (item.prePush != null && now >= item.prePush && !state?.prePushed) return { plan: 'pre-push', stage, nextStage: stage };
    return { plan: 'wait', stage, nextStage: stage };
  }

  // 期限到来
  if (stage === 0) {
    return { plan: 'fallback', stage, nextStage: 1, firedAt: now, nextCheckAt: now + (config.recheckMinutes ?? 60) * MINUTE };
  }
  if (stage === 1 && nextCheckAt !== null && now >= nextCheckAt && completion.state !== 'done') {
    return { plan: 'escalate', stage, nextStage: 2, nextCheckAt: now + (config.recheckMinutes ?? 60) * MINUTE };
  }
  if (stage === 2) {
    const giveUpAt = firedAt !== null ? firedAt + (config.giveUpHours ?? 48) * 60 * MINUTE : now;
    if (now >= giveUpAt) return { plan: 'give-up', stage, nextStage: 3 };
  }
  return { plan: 'wait', stage, nextStage: stage, nextCheckAt: nextCheckAt ?? (now + (config.recheckMinutes ?? 60) * MINUTE) };
}

// --- CLI 実行 ---

function parseArgs(argv) {
  const value = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const act = argv.includes('--act') && !argv.includes('--dry-run');
  return {
    act,
    dryRun: !act,
    now: value('--now'),
    fixtureDir: value('--fixture-dir'),
    pcs: value('--pcs')?.split(',').filter(Boolean),
    peerCheck: argv.includes('--peer-check'),
  };
}

function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }

function writeAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, value, 'utf8');
  fs.renameSync(temp, file);
}

// 引数配列を作る（テストでも使える純関数）
export function inboxArgs(file, key) {
  return ['--add', 'info', '--body-file', file, '--dedupe-key', key, '--source', 'promise-watch'];
}

// Inject-able inbox function
export function defaultInbox(text, key) {
  const runner = path.join(ROOT, 'tools', 'kim-inbox.mjs');
  if (!fs.existsSync(runner)) {
    throw new Error(`kim-inbox not found at ${runner}, cannot send inbox message`);
  }
  const tmp = path.join(os.tmpdir(), `promise-watch-inbox-${process.pid}-${Date.now()}.txt`);
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    execFileSync(process.execPath, [runner, ...inboxArgs(tmp, key)], {
      encoding: 'utf8', timeout: 30_000, windowsHide: true,
    });
  } catch (error) {
    // Clean up temp file before re-throwing
    try { fs.unlinkSync(tmp); } catch { /* ignore cleanup error */ }
    throw error;
  }
  // Clean up temp file on success
  try { fs.unlinkSync(tmp); } catch { /* ignore cleanup error */ }
}

// テストでも使える注入可能なファクトリ
function makeDefaultIo({ fixtureDir, injected = {} }) {
  if (fixtureDir) return pickupFixtureDeps(fixtureDir, injected);
  // Drive deps: for production, but we import driveDeps from order-pickup-watch
  // We use the same pattern
  return null; // Will be constructed in runCli
}

function buildItemId(item, kind) {
  // kind: 'explicit' or 'implicit'
  return `${kind}:${item.promiseId || item.id || item.targetId || 'unknown'}`;
}

export async function runCli(argv = process.argv.slice(2), injected = {}) {
  const args = parseArgs(argv);
  const config = { ...readJson(path.join(ROOT, 'config', 'promise-watch.json'), {}), ...(injected.config ?? {}) };
  const pcs = args.pcs ?? config.pcs;
  // 設定が読めないまま空で進むと、見張りが黙って何もしなくなる
  if (!Array.isArray(pcs) || pcs.length === 0) throw new Error('PC一覧がありません（config/promise-watch.json が読めないか pcs が空。--pcs でも指定できます）');
  const now = args.now ? Date.parse(args.now) : Number(injected.now?.() ?? Date.now());
  const dryRun = args.dryRun;
  const peerCheck = args.peerCheck;

  // IO: fixture or drive
  let io;
  if (injected.io) {
    io = injected.io;
  } else if (args.fixtureDir) {
    io = pickupFixtureDeps(path.resolve(args.fixtureDir), injected);
  } else {
    // Production mode uses drive deps (lazy load)
    const { driveDeps } = await import('./order-pickup-watch.mjs');
    io = await driveDeps(injected);
  }

  // inbox: fixture のときは injected.inbox が無ければ inbox-log.jsonl に書く
  let inbox;
  if (args.fixtureDir && !injected.inbox) {
    const fixtureDir = path.resolve(args.fixtureDir);
    inbox = (text, key) => {
      const logFile = path.join(fixtureDir, 'inbox-log.jsonl');
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.appendFileSync(logFile, JSON.stringify({ text, key }) + '\n', 'utf8');
    };
  } else {
    inbox = injected.inbox ?? (injected.io ? async () => { throw new Error('試験用 inbox IO が未指定'); } : defaultInbox);
  }
  const actionsTaken = [];
  const problems = [];
  let inboxCount = 0;
  let pushCount = 0;
  let appendCount = 0;
  // 試験用 IO から本番の送信へ落ちない。実運用では共通の送信前チェックを通す。
  const sendChat = injected.beeperSend ?? (async options => {
    if (injected.io || args.fixtureDir) throw new Error('試験用 Beeper IO が未指定');
    const { beeperSend } = await import('./beeper-send.mjs');
    return beeperSend({ ...options, home: os.homedir() });
  });
  const deliver = async (item, body, outboxName) => {
    if (!item.chat) {
      await io.write(`push-outbox/${outboxName}`, body);
      pushCount++;
      return { artifact: outboxName, chatFailed: false };
    }
    try {
      await sendChat({ chatID: item.chat, text: body });
      return { artifact: `Beeper:${item.chat}`, chatFailed: false };
    } catch (error) {
      problems.push({ id: item.id, problem: 'beeper-failed', error: error.message });
      return { artifact: 'inbox', chatFailed: true, reason: error.message };
    }
  };

  // Read state
  const stateRead = await io.read('promise-watch-state.json');
  const state = stateRead.text ? JSON.parse(stateRead.text) : { items: {} };
  state.items ??= {};

  // Read promise-ledger
  const ledgerRead = await io.read('promise-ledger.md');
  const ledgerRows = ledgerRead.text ? parseLedger(ledgerRead.text) : [];

  // Read order files and summary files for each PC
  const orderTexts = {};
  const summaryTexts = {};
  for (const pc of pcs) {
    const [order, summary] = await Promise.all([
      io.read(`order-${pc}.md`),
      io.read(`summary-${pc}.md`),
    ]);
    orderTexts[pc] = order.text;
    summaryTexts[pc] = summary.text;
  }

  // Build items: A (explicit from ledger)
  const items = [];
  const seenIds = new Set(); // Track which target IDs are already covered by explicit items

  // peer-check のときはアイテム処理をスキップ（停止検知だけ行う）
  let actionable = []; // 外側から参照できるよう先に宣言
  if (!peerCheck) {
  for (const row of ledgerRows) {
    if (!row.deadline) continue; // Must have a deadline
    let completion = { state: 'none', heading: null, line: null };
    if (row.targetId) {
      // Try to find completion in any PC's summary
      for (const pc of pcs) {
        const c = completionOf(row.targetId, summaryTexts[pc], row.doneWhen);
        if (c.state !== 'none') { completion = c; break; }
      }
    }
    const itemState = state.items[row.promiseId] ?? {};
    items.push({
      id: row.promiseId,
      kind: 'explicit',
      targetId: row.targetId || null,
      deadline: row.deadline,
      deadlineRaw: row.deadlineRaw,
      prePush: row.prePush,
      chat: row.chat,
      executor: row.executor,
      executorDetail: row.executorDetail,
      declarer: row.declarer,
      completion,
      itemState,
      row,
    });
    if (row.targetId) seenIds.add(row.targetId);
  }

  // B (implicit from order files)
  const lookbackMs = (config.lookbackHours ?? 72) * 60 * MINUTE;
  for (const pc of pcs) {
    const orderText = orderTexts[pc];
    const entries = parseOrderEntries(orderText);
    for (const entry of entries) {
      if (entry.kind !== 'task') continue;
      if (entry.id.includes('-inbound-')) continue;
      // deadlineOfEntry で期限を読み取り（entry.deadline が無くても本文 + order 全文から読む）
      const deadline = deadlineOfEntry(entry, orderText);
      if (deadline === null) continue;
      if (entry.placedAt === null || now - entry.placedAt > lookbackMs) continue;
      if (seenIds.has(entry.id)) continue; // Already covered by explicit

      let completion = { state: 'none', heading: null, line: null };
      for (const spc of pcs) {
        const c = completionOf(entry.id, summaryTexts[spc]);
        if (c.state !== 'none') { completion = c; break; }
      }

      const itemKey = `implicit:${entry.id}`;
      const itemState = state.items[itemKey] ?? {};
      items.push({
        id: entry.id,
        kind: 'implicit',
        targetId: entry.id,
        deadline,
        deadlineRaw: null, // not available for implicit
        executor: 'ふわ', // implicit fallback executor
        executorDetail: '',
        pc,
        completion,
        itemState,
      });
    }
  }

  // Filter items: only those with deadline
  actionable = items.filter(item => item.deadline !== null);

  // Sort items: ①notify-done ②明示の fallback/escalate/give-up ③暗黙（期限の新しい順）
  actionable.sort((a, b) => {
    const aState = state.items[a.kind === 'explicit' ? a.id : `implicit:${a.id}`] ?? {};
    const bState = state.items[b.kind === 'explicit' ? b.id : `implicit:${b.id}`] ?? {};
    const aDone = a.completion.state === 'done' && !aState.doneNotified;
    const bDone = b.completion.state === 'done' && !bState.doneNotified;
    if (aDone && !bDone) return -1;
    if (!aDone && bDone) return 1;
    if (a.kind === 'explicit' && b.kind === 'implicit') return -1;
    if (a.kind === 'implicit' && b.kind === 'explicit') return 1;
    if (a.kind === 'implicit' && b.kind === 'implicit') return b.deadline - a.deadline;
    return 0;
  });

  let actionCount = 0;
  const maxActions = config.maxActionsPerRun ?? 6;

  // Process each item
  for (const item of actionable) {
    const key = item.kind === 'explicit' ? item.id : `implicit:${item.id}`;
    const currentState = state.items[key] ?? {};
    const completion = item.completion;

    const decision = decide(item, { now, state: currentState, completion, config });

    if (decision.plan === 'wait') {
      // Update state if stage changed (e.g., from escalate back to wait in stage 2)
      if (currentState.stage !== decision.nextStage || currentState.nextCheckAt !== undefined) {
        state.items[key] = {
          ...currentState,
          stage: decision.nextStage,
          nextCheckAt: decision.nextCheckAt ? new Date(decision.nextCheckAt).toISOString() : currentState.nextCheckAt,
        };
      }
      continue;
    }

    if (decision.plan === 'baseline') {
      // 初見で期限が古い暗黙の件：stage=-2 として記録し、行動しない
      state.items[key] = { stage: -2 };
      continue;
    }

    if ((decision.doneNotified && currentState.doneNotified)) {
      continue;
    }

    // 行動の上限：行動だけに掛ける（wait/baseline は上で continue 済み）
    if (actionCount >= maxActions) {
      problems.push({ id: item.id, problem: 'capped', error: '上限のため次回' });
      continue;
    }

    // Perform action
    const itemState = {
      ...currentState,
      stage: decision.nextStage,
      firedAt: decision.firedAt ? new Date(decision.firedAt).toISOString() : (currentState.firedAt ?? null),
      nextCheckAt: decision.nextCheckAt ? new Date(decision.nextCheckAt).toISOString() : null,
      doneNotified: decision.doneNotified ?? currentState.doneNotified ?? false,
    };

    let actionSucceeded = false;
    try {
      switch (decision.plan) {
        case 'pre-push': {
          if (dryRun) { actionSucceeded = true; actionsTaken.push({ id: item.id, plan: 'pre-push', artifact: 'dry-run' }); break; }
          const body = `【期限前・未完】${item.targetId || item.id}｜${item.executorDetail || ''}｜期限: ${item.deadlineRaw || formatJst(item.deadline)}｜残っていること: ${completion.line || item.row?.doneWhen || '完了の記録の確認'}（${completion.state}）`;
          const delivered = await deliver(item, body, `promise-pre-${item.id}.md`);
          if (delivered.chatFailed) {
            await inbox(`${body}\n元チャットへ送信できません: ${delivered.reason}`, `promise-watch:${item.id}:pre-push`);
            inboxCount++;
          }
          itemState.prePushed = true;
          actionsTaken.push({ id: item.id, plan: 'pre-push', artifact: delivered.artifact });
          actionSucceeded = true;
          break;
        }
        case 'notify-done': {
          if (dryRun) { actionSucceeded = true; actionsTaken.push({ id: item.id, plan: 'notify-done', artifact: 'dry-run' }); break; }
          const outboxName = `promise-done-${item.id}.md`;
          const body = `完了検知：${item.id}／判定に使った見出し：${completion.heading || 'なし'}／${completion.heading ? 'summary より' : ''}`;
          await io.write(`push-outbox/${outboxName}`, body);
          pushCount++;
          actionSucceeded = true;
          actionsTaken.push({ id: item.id, plan: 'notify-done', artifact: outboxName });
          break;
        }
        case 'fallback': {
          if (dryRun) { actionSucceeded = true; actionsTaken.push({ id: item.id, plan: 'fallback', artifact: 'dry-run' }); break; }
          const isPcExecutor = /^\d{3}$/.test(item.executor);
          if (isPcExecutor) {
            // Append to executor's order file
            const pc = item.executor;
            const newId = `${item.targetId || item.id}-pw1`;
            const order = orderTexts[pc] || '';
            // Build the reissue block
            const originalEntry = parseOrderEntries(order).find(e => e.id === item.targetId);
            const originalBody = originalEntry?.body || orderTexts[pcs.find(p => p !== pc)] || '';
            const preface = `宣言済みの切替の実行。着手前に summary と実物を確認し、既に完了なら何もせず summary に対応済みと書いて終わる。社外送信・支払い・削除・権限変更は元の指示どおり承認ゲートに従う。`;
            const sanitizedBody = (originalBody || item.row?.executorDetail || '').trim()
              .replace(/^(\s*)#{1,6}(?=\s)/gm, '$1■')
              .replace(/指示ID\s*[:：]/g, '元の指示ID');
            const block = [
              `## 引き継ぎ指示 ${newId}（promise-watch・元ID ${item.targetId || item.id}）`,
              `指示ID: ${newId}`,
              preface,
              `約束の内容: ${item.row?.executorDetail || item.executorDetail || ''}`,
              '',
              `--- 以下、元の指示の本文 ---`,
              sanitizedBody,
            ].join('\n');

            await io.append(pc, block);
            appendCount++;
            actionsTaken.push({ id: item.id, plan: 'fallback', artifact: `${pc} の order に ${newId} を追記` });

            // Verify headingOrderId can find it
            const updatedOrder = await io.read(`order-${pc}.md`);
            const parsed = parseOrderEntries(updatedOrder.text);
            const found = parsed.some(e => e.id === newId);
            if (!found) problems.push({ id: item.id, problem: 'append-order-id-not-found', error: `headingOrderId did not find ${newId} in order-${pc}.md` });
          }
          // ふわ or implicit → push-outbox
          // pushed 済みなら push はやり直さない
          const pushDone = currentState.pushed;
          let delivered = { artifact: currentState.deliveryArtifact || `push-outbox/promise-overdue-${item.id}.md`, chatFailed: currentState.chatFailed || false };
          if (!pushDone) {
            const outboxName = `promise-overdue-${item.id}.md`;
            const status = `state=${completion.state} heading=${completion.heading || 'なし'}`;
            const executorDetail = item.kind === 'explicit' ? `宣言済みの切替の内容: ${item.row?.executorDetail || item.executorDetail || ''}` : '（暗黙の追跡）';
            const body = [
              `【期限到来・未完】`,
              `対象指示ID: ${item.targetId || item.id}`,
              `期限: ${item.deadlineRaw || formatJst(item.deadline)}`,
              `summary の状態: ${status}`,
              executorDetail,
              `残っていること: ${completion.line || item.row?.doneWhen || '完了の記録の確認'}`,
              '',
              `宣言済みの切替をいま実行するか、次の確認時刻を promise-ledger.md に1行追記すること。報告だけで終えない。`,
            ].join('\n');
            delivered = await deliver(item, body, outboxName);
            actionsTaken.push({ id: item.id, plan: 'fallback', artifact: delivered.artifact, pushDone: true, chatFailed: delivered.chatFailed });
          }
          // 暗黙の fallback は inbox に積まない（明示の fallback だけ inbox へ）
          if (item.kind !== 'implicit' || item.chat) {
            await inbox(`【期限到来・未完】${item.targetId || item.id}（約束 ${item.id}・期限 ${item.deadlineRaw || formatJst(item.deadline)}・summary の状態 ${completion.state}）。宣言済みの切替: ${item.row?.executorDetail || item.executorDetail || '（記載なし）'}（実行者 ${item.executor || 'ふわ'}）。${delivered.chatFailed ? '元チャットへ送信できないため inbox で継続。' : `${delivered.artifact} へ通知済み。`}残っていること: ${completion.line || item.row?.doneWhen || '完了の記録の確認'}`, `promise-watch:${item.id}:fallback`);
            inboxCount++;
          }
          actionSucceeded = true;
          break;
        }
        case 'escalate': {
          if (dryRun) { actionSucceeded = true; actionsTaken.push({ id: item.id, plan: 'escalate', artifact: 'dry-run' }); break; }
          await inbox(`期限後も未完了（${item.targetId || item.id}・期限 ${item.deadlineRaw || formatJst(item.deadline)}・summary の状態 ${completion.state}）。期限到来の通知後も完了の記録が無い。打ち切るか、担当を変えるかの判断が必要`, `promise-watch:${item.id}:escalate`);
          inboxCount++;
          actionSucceeded = true;
          actionsTaken.push({ id: item.id, plan: 'escalate', artifact: 'inbox' });
          break;
        }
        case 'give-up': {
          if (dryRun) { actionSucceeded = true; actionsTaken.push({ id: item.id, plan: 'give-up', artifact: 'dry-run' }); break; }
          await inbox(`打ち切り報告（${item.id}）`, `promise-watch:${item.id}:give-up`);
          inboxCount++;
          actionSucceeded = true;
          actionsTaken.push({ id: item.id, plan: 'give-up', artifact: 'inbox' });
          break;
        }
      }
    } catch (err) {
      // inbox の失敗：stage は進めず、pushed があれば state に残す
      if (currentState.pushed || actionsTaken.some(a => a.id === item.id && a.pushDone)) {
        const delivery = actionsTaken.find(a => a.id === item.id && a.pushDone);
        state.items[key] = { ...currentState, pushed: true, deliveryArtifact: delivery?.artifact ?? currentState.deliveryArtifact, chatFailed: delivery?.chatFailed ?? currentState.chatFailed };
      }
      actionsTaken.push({ id: item.id, plan: decision.plan, actionError: err.message });
      problems.push({ id: item.id, problem: 'action-failed', error: err.message });
      process.exitCode = 1;
    }

    if (actionSucceeded) {
      // pushed フラグを付けて state に保存（再実行で push 二重を避ける）
      const hadPushed = currentState.pushed || actionsTaken.some(a => a.id === item.id && a.pushDone);
      state.items[key] = { ...itemState, ...(hadPushed ? { pushed: true } : {}) };
      actionCount++;
      // Persist state after each action
      if (!dryRun) {
        try {
          await io.write('promise-watch-state.json', JSON.stringify(state, null, 2) + '\n');
        } catch (err) {
          problems.push({ id: item.id, problem: 'state-save-failed', error: err.message });
        }
      }
    } else {
      // inbox 失敗：pushed だけ保存して stage は進めない
      if (!dryRun) {
        try {
          await io.write('promise-watch-state.json', JSON.stringify(state, null, 2) + '\n');
        } catch (err) {
          problems.push({ id: item.id, problem: 'state-save-failed', error: err.message });
        }
      }
    }
  }
  } // end if (!peerCheck)

  // --- Peer check ---
  let peerStatusLines;
  if (peerCheck) {
    const statusRead = await io.read('promise-watch-status.md');
    let stale = true;
    if (statusRead.text && statusRead.modifiedMs) {
      stale = now - statusRead.modifiedMs > (config.staleMinutes ?? 45) * MINUTE;
    }
    peerStatusLines = [
      '# promise-watch peer 状態表',
      `最終確認: ${formatJst(now)}`,
      `本体状態表の更新: ${formatJst(statusRead.modifiedMs)}`,
      `判定: ${stale ? 'stale' : 'healthy'}`,
    ];
    if (stale) {
      if (!dryRun) {
        await inbox(`promise-watch 停止`, `promise-watch:stale:${new Date(now).toISOString().slice(0, 10)}`);
        inboxCount++;
      }
      actionsTaken.push({ id: '__peer_check__', plan: stale ? 'stale-alert' : 'healthy', artifact: stale ? 'inbox sent' : 'ok' });
    } else {
      actionsTaken.push({ id: '__peer_check__', plan: 'healthy', artifact: 'ok' });
    }
  }

  // --- Build status markdown ---
  const statusLines = peerStatusLines ?? [
    `# promise-watch 状態表`,
    `最終更新: ${formatJst(now)}`,
    `心拍: active`,
    `dry-run: ${dryRun}`,
    '',
  ];
  const doneCount = actionable.filter(i => i.completion.state === 'done').length;
  const waitingCount = actionable.filter(i => i.deadline > now && i.completion.state !== 'done').length;
  const healthyCount = doneCount + waitingCount;
  if (healthyCount > 0) {
    statusLines.push(`完了・期限前で問題ない行: ${doneCount}件完了 / ${waitingCount}件待機`);
  }
  const problemItems = actionable.filter(i => i.completion.state !== 'done' && i.deadline <= now);
  if (problemItems.length > 0) {
    statusLines.push('', '| 対象 | 種別 | 期限 | 完了判定 | stage | 次回確認 | 実行物 | 理由 |');
    statusLines.push('|---|---|---|---|---|---|---|---|');
    for (const item of problemItems) {
      const key = item.kind === 'explicit' ? item.id : `implicit:${item.id}`;
      const st = state.items[key] ?? {};
      const nextCheck = st.nextCheckAt ? formatJst(Date.parse(st.nextCheckAt)) : '-';
      const artifacts = actionsTaken.filter(a => a.id === item.id).map(a => a.artifact).join(', ') || '-';
      const reason = item.completion.state === 'none' ? 'summaryに節なし' : item.completion.state;
      statusLines.push(`| ${item.id} | ${item.kind} | ${item.deadlineRaw || formatJst(item.deadline)} | ${item.completion.state} | ${st.stage ?? 0} | ${nextCheck} | ${artifacts} | ${reason} |`);
    }
  }
  statusLines.push('');
  const statusText = statusLines.join('\n');

  if (!dryRun && peerCheck) {
    await io.write('promise-watch-peer-status.md', statusText);
  } else if (!dryRun) {
    // 行動が0件の回でも、baseline・完了済みの印を残す
    await io.write('promise-watch-state.json', JSON.stringify(state, null, 2) + '\n');
    await io.write('promise-watch-status.md', statusText);
  }

  // --- Output as JSON for CLI parsing ---
  const result = {
    ok: problems.filter(p => p.problem === 'action-failed' || p.problem === 'state-save-failed').length === 0,
    counts: {
      explicit: items.filter(i => i.kind === 'explicit').length,
      implicit: items.filter(i => i.kind === 'implicit').length,
      actions: actionsTaken.length,
      inbox: inboxCount,
      push: pushCount,
      append: appendCount,
    },
    actions: actionsTaken,
    problems,
    status: statusText,
  };

  if (!args.dryRun) {
    // Write status to stdout as JSON
    (injected.log ?? console.log)(JSON.stringify(result, null, 2));
  } else {
    // In dry-run mode, just print the status table to stdout
    (injected.log ?? console.log)(statusText);
  }

  if (problems.some(p => p.problem === 'action-failed' || p.problem === 'state-save-failed')) {
    // Partial failure: exit 1 and write status to stderr
    console.error(`promise-watch: ${problems.length} problems during execution`);
    for (const p of problems) {
      if (p.problem === 'action-failed' || p.problem === 'state-save-failed') {
        console.error(`  ${p.id}: ${p.error}`);
      }
    }
    process.exitCode = 1;
  }

  return result;
}

// CLI entrypoint
if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  runCli(args).catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
