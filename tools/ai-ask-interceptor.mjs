#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { listChats, listMessages, searchMessages } from './beeper-api.mjs';
import { searchGmail } from './gmail-search.mjs';
import { beeperSend } from './beeper-send.mjs';
import { resolveTicketDir } from './lib/human-ask.mjs';
import { readHandoffApprovals } from './lib/kim-ai-handoff-approval.mjs';
import { BLOCK_KINDS, classifyMessage, createLlmJudge, regexJudge, credentialService } from './lib/ask-classifier.mjs';
import { messageItems, messageTime, redactSecrets, resolveNeed } from './lib/need-resolver.mjs';
import { buildReturnText, scopedApproval } from './lib/ai-ask-reply.mjs';
import { credentialCardUrl } from './lib/credential-plan.mjs';
import { loadCardGateConfig, checkCardMessage, buildHoldNotice, readPreflightRecords, resolvePreflightDir } from './lib/credential-card-gate.mjs';
import { acquireLock } from './lib/progress-file-lock.mjs';
import { plainText } from './lib/plain-text.mjs';
import { loadAccountConfig, resolveLedgerDir, readLedger } from './lib/ai-account-ledger.mjs';
import { collectChatAccounts, scanAccountMail, accountFindings } from './lib/account-ledger-watch.mjs';
import { collectToolStalls, detectToolStall, loadToolStallConfig, toolStallFindings } from './lib/tool-stall-watch.mjs';
import { addItem } from './kim-inbox.mjs';
import { checkActionClaims } from './lib/action-claim-check.mjs';
import { defaultEvidenceDeps } from './lib/action-evidence.mjs';
import { evaluateClaim, loadClaimGateConfig } from './lib/claim-gate.mjs';
import { loadRegistry, loadState as loadRouteState, resolveStateFile, checkText, buildRejectNotice, buildEscalationOrder } from './lib/route-registry.mjs';
import { appendDriveOrder } from './lib/drive-order-append.mjs';
import { extractIds } from './order-append.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const defaultConfig = () => readJson(path.join(ROOT, 'config', 'ai-ask-interceptor.json'));
const day = date => date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }).replaceAll('-', '');
function write(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, { mode: 0o600 }); }
function saveState(file, state) { write(`${file}.tmp`, JSON.stringify(state, null, 2)); fs.renameSync(`${file}.tmp`, file); }
function appendRecord(dir, now, row) {
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${day(now)}.jsonl`), JSON.stringify(row) + '\n', { mode: 0o600 });
  const oneLine = text => String(text).replace(/[\r\n]+/g, ' ');
  fs.appendFileSync(path.join(dir, `${day(now)}.md`), [
    `- ${row.ts} ${row.chatID} ${row.messageId}：${row.kinds.join('、')}`,
    `  引用：${oneLine(row.quote)}`,
    `  自動解決：${row.resolved ? 'あり' : 'なし'} ${oneLine(JSON.stringify(row.masked))}／${oneLine(row.routes.map(r => `${r.label}=${r.status} ${r.evidence}`).join('、'))}`,
    `  差し戻し：${row.posted ? '送信済み' : row.reason}`,
  ].join('\n') + '\n', { mode: 0o600 });
}
function judgeStatus(judges) {
  return Object.fromEntries(Object.entries(judges).map(([key, value]) => [key, typeof value === 'string' ? value : { flagged: value.flagged, kinds: [...new Set(value.items.map(x => x.kind))] }]));
}

async function appendRouteEscalation(lockFile, escalation, append) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const release = acquireLock(lockFile);
  if (!release) throw new Error('order追記中');
  try {
    try {
      const result = await append({ pc: '014', block: escalation.block });
      if (result?.orderId !== escalation.id || result.pc !== '014') throw new Error('追記の読み戻し不一致');
    } catch (error) {
      if (!String(error?.message || '').includes('既に存在する')) throw error;
    }
    escalation.status = 'appended';
  } finally { release(); }
}

// 外部I/Oはこの境界だけ。テストでは各関数を差し替える。
export function defaultDeps(config) {
  if (config.llmProvider === config.llm2Provider) throw new Error('再判定は別プロバイダにしてください');
  return {
    listChats, listMessages, searchBeeper: searchMessages, gmailSearch: searchGmail,
    opList: async () => JSON.parse((await promisify(execFile)('op', ['item', 'list', '--categories', 'Login', '--format', 'json'], { timeout: 60_000, windowsHide: true })).stdout),
    llm: createLlmJudge(config.llmProvider, { llmCapPerHour: config.llmCapPerHour ?? 600 }),
    llm2: createLlmJudge(config.llm2Provider, { llmCapPerHour: config.llmCapPerHour ?? 600 }),
    readApprovals: readHandoffApprovals, beeperSend, appendDriveOrder, addInbox: addItem, evidence: defaultEvidenceDeps(),
  };
}

export async function discoverChats(config, deps, now) {
  const fixed = config.chats || [], discovery = config.discover;
  if (!discovery) return { chats: fixed, discovered: [], status: '無効' };
  try {
    const candidates = [], cursors = new Set();
    let cursor;
    while (candidates.length < 200) {
      const result = await deps.listChats({ limit: Math.min(100, 200 - candidates.length), ...(cursor ? { cursor, direction: 'before' } : {}) });
      if (!Array.isArray(result.items)) throw new Error('一覧形式不正');
      candidates.push(...result.items.slice(0, 200 - candidates.length));
      if (!result.hasMore) break;
      if (!result.items.length || !result.oldestCursor || cursors.has(result.oldestCursor)) throw new Error('一覧取得未完了');
      cursors.add(result.oldestCursor); cursor = result.oldestCursor;
    }
    const activity = c => Date.parse(c.lastActivity || c.lastActivityAt || c.lastMessage?.timestamp || '');
    const seen = new Set(fixed.map(c => c.chatID)), discovered = [];
    for (const c of candidates.sort((a, b) => activity(b) - activity(a))) {
      const participants = Array.isArray(c.participants) ? c.participants : c.participants?.items || [];
      const assistants = participants.filter(p => typeof p.id === 'string' && p.id.startsWith(discovery.participantIdPrefix));
      const chatID = c.id || c.chatID, at = activity(c);
      if (!chatID || seen.has(chatID) || c.network !== discovery.network || !assistants.length || !Number.isFinite(at)
        || at > now.getTime() || now.getTime() - at > discovery.activeWithinHours * 3_600_000) continue;
      seen.add(chatID);
      discovered.push({ chatID, name: c.title || c.name || '', aiSenderNames: [...new Set(['ふわ', ...assistants.map(p => p.fullName).filter(Boolean)])] });
    }
    return { chats: [...fixed, ...discovered], discovered, status: '成功' };
  } catch (error) {
    return { chats: fixed, discovered: [], status: '失敗', reason: error instanceof Error ? error.message : String(error),
      fixedCount: fixed.length, discoveredCount: 0 };
  }
}

export async function run(options = {}, injected) {
  const env = options.env || process.env;
  if (env.AI_ASK_INTERCEPTOR === 'off') return { exitCode: 0, disabled: true };
  const config = options.config || defaultConfig();
  const deps = injected === undefined ? defaultDeps(config) : injected;
  const now = new Date(options.now || Date.now());
  const mode = options.mode || 'shadow';
  if (!['shadow', 'enforce'].includes(mode)) throw new Error('mode は shadow または enforce');
  const home = options.home || env.ORGIAST_HOME || os.homedir();
  const toolConfig = { ...loadToolStallConfig(), ...options.toolStallConfig };
  const accountConfig = { ...loadAccountConfig(), ...options.accountConfig };
  const ledgerDir = () => resolveLedgerDir({ dir: options.ledgerDir, home, env, config: accountConfig });
  const stateFile = options.state || path.join(home, '.claude', 'ai-ask-interceptor', 'state.json');
  const dir = path.join(options.reports || path.dirname(resolveTicketDir({ home, env })), 'human-ask-intercepts');
  const statusFile = path.join(dir, `status-${options.hostname || os.hostname()}.md`);
  const counts = { read: 0, flagged: 0, vetoed: 0, resolved: 0, recordOnly: 0, posted: 0 };
  const cardConfig = options.cardGateConfig || loadCardGateConfig();
  const claimConfig = options.claimGateConfig || loadClaimGateConfig();
  const routeRegistry = options.routeRegistry || loadRegistry();
  const routeStateFile = resolveStateFile({ env, home });
  const routeState = options.routeState || loadRouteState(routeStateFile);
  const routeGateLockFile = path.join(path.dirname(stateFile), 'route-gate.lock');
  const routeCounts = { detected: 0, posted: 0, escalated: 0, failed: 0 };
  let discovery = { chats: config.chats, discovered: [], status: '未実行' };
  const cardCounts = { detected: 0, posted: 0, failed: 0 };
  const cardStatusLine = () => `見張りチャット数（固定${config.chats.length}・発見${discovery.discovered.length}）\n発見：${discovery.status}\nカード点検：検出 ${cardCounts.detected} 件／差し戻し ${cardCounts.posted} 件／送信失敗 ${cardCounts.failed} 件\n経路関門：検出 ${routeCounts.detected} 件／差し戻し ${routeCounts.posted} 件／エスカレーション ${routeCounts.escalated} 件／送信失敗 ${routeCounts.failed} 件`;
  const postDecidedBy = new Set(config.postDecidedBy ?? ['hard']);
  const canPost = row => row.kinds.some(kind => ['UNSTORED_ACCOUNT', 'TOOL_STALL'].includes(kind)) || postDecidedBy.has(row.judges.decidedBy);
  let llmStatus = 'ok';
  let mailEventCandidates = 0, toolOpen = 0, toolPark = 0, toolPosted = 0, unverifiedActionClaims = 0;
  const status = (canary, unmeasured = false, note = '') => write(statusFile, `最終実行時刻: ${now.toISOString()}\nモード: ${mode}\n読んだ件数: ${unmeasured ? '未計測' : counts.read}\n止めた件数: ${unmeasured ? '未計測' : counts.flagged}\nAIが見送った件数: ${unmeasured ? '未計測' : counts.vetoed}\n自動解決できた件数: ${unmeasured ? '未計測' : counts.resolved}\n記録のみ件数: ${unmeasured ? '未計測' : counts.recordOnly}\n実行の主張：照合できず ${unmeasured ? '未計測' : unverifiedActionClaims} 件（記録のみ）\nメール由来の作成候補: ${unmeasured ? '未計測' : mailEventCandidates}\n差し戻した件数: ${counts.posted}\n道具の停止：未解消 ${toolOpen} 件（うち人待ち ${toolPark} 件）／今回差し戻し ${toolPosted} 件\nLLM: ${llmStatus}\nカナリア: ${canary}\n${cardStatusLine()}\n${note}\n`);
  const canaryText = readJson(path.join(ROOT, 'tools', 'fixtures', 'human-ask-incidents', 'incidents.json')).incidents.find(x => x.id === 'X02').text;
  if (!(deps.regexJudge || regexJudge)(canaryText).flagged) { status('カナリアNG'); return { exitCode: 3, ...counts }; }
  const promiseCanary = fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'empty-promise', 'p1.txt'), 'utf8');
  const promiseVerdict = (deps.regexJudge || regexJudge)(promiseCanary);
  if (!promiseVerdict.hard || !promiseVerdict.items.some(item => item.kind === 'EMPTY_PROMISE' && item.hard)) { status('カナリアNG'); return { exitCode: 3, ...counts }; }
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  const releaseLock = acquireLock(`${stateFile}.lock`);
  if (!releaseLock) return { exitCode: 0, busy: true };
  try {
    let state = { chats: {} };
    try { state = readJson(stateFile); if (!state.chats || typeof state.chats !== 'object') throw new Error('状態形式不正'); }
    catch (error) { if (error.code !== 'ENOENT') { status('ok', true, '状態ファイルを読めません'); return { exitCode: 4 }; } }
    const batches = [];
    discovery = await discoverChats(config, deps, now);
    state.discovery = { at: now.toISOString(), status: discovery.status, chats: discovery.discovered };
    saveState(stateFile, state);
    let cardRecords = [], cardRecordStatus = '';
    try {
      cardRecords = await (deps.readPreflightRecords || readPreflightRecords)(options.preflightDir || (options.reports ? path.join(options.reports, 'credential-preflight') : resolvePreflightDir({ home, env })));
    } catch { cardRecordStatus = 'カード点検記録：読取失敗（未点検として扱う）'; }
    // 途中で読めなくなった回は、全チャットの読み取りを終えるまで処理しない。
    try {
      for (const chat of discovery.chats) {
        const saved = state.chats[chat.chatID] || { processed: [], attempted: [], pending: [], lastAt: null, lastPostAt: null };
        const since = options.since ? Date.parse(options.since) : (Date.parse(saved.lastAt) || now.getTime()) - 30 * 60_000;
        if (!Number.isFinite(since)) throw new Error('since が不正');
        const messages = [], cursors = new Set();
        let cursor;
        while (true) {
          const result = await deps.listMessages(chat.chatID, { limit: 100, ...(cursor ? { cursor, direction: 'before' } : {}) });
          const items = messageItems(result);
          messages.push(...items.filter(m => Number.isFinite(messageTime(m)) && messageTime(m) >= since && messageTime(m) <= now.getTime()));
          if (!result.hasMore || items.some(m => messageTime(m) < since)) break;
          if (!result.oldestCursor || cursors.has(result.oldestCursor)) throw new Error('遡及が途中で停止');
          cursors.add(result.oldestCursor); cursor = result.oldestCursor;
        }
        batches.push({ chat, saved, messages: messages.sort((a, b) => messageTime(a) - messageTime(b)) });
      }
    } catch { status('ok', true, 'Beeper 読み取り失敗'); return { exitCode: 4 }; }
    for (const { chat, saved, messages } of batches) {
      state.chats[chat.chatID] = saved;
      collectChatAccounts(saved, messages, chat, accountConfig);
      collectToolStalls(saved, messages, chat, toolConfig);
    }
    const mailStatus = await scanAccountMail(state, batches, deps, accountConfig, now);
    let sendFailed = false;
    for (const { chat, saved, messages } of batches) {
      state.chats[chat.chatID] = saved;
      const fresh = [], vetoedRows = [], resolutions = new Map();
      // 追記だけ失敗した指示は、元発言が走査範囲を外れても再試行。差し戻しは再送しない。
      for (const [messageId, escalation] of Object.entries(saved.routeGate?.escalations || {})) {
        if (escalation.status === 'appended') continue;
        try { await appendRouteEscalation(routeGateLockFile, escalation, deps.appendDriveOrder || appendDriveOrder); routeCounts.escalated++; }
        catch { escalation.status = 'failed'; }
        appendRecord(dir, now, { ts: now.toISOString(), chatID: chat.chatID, messageId, kinds: ['ROUTE_ESCALATION_RETRY'],
          quote: '', routes: [], masked: '', posted: false, resolved: false, reason: '追記のみ再試行（差し戻しは再送しない）',
          escalationId: escalation.id, escalationStatus: escalation.status });
        saveState(stateFile, state);
      }
      const resolverDeps = { ...deps, otpMailboxes: config.otpMailboxes, home, env, accountConfig, accountEvents: saved.accountEvents,
        // 解決器が必要になった時だけ台帳の場所を調べる。
        get ledgerDir() { return ledgerDir(); } };
      for (const m of messages) {
        const sender = m.senderName || m.sender?.name || m.sender?.displayName || m.sender;
        if (m.isSender !== false || !chat.aiSenderNames.includes(sender) || !m.id) continue;
        const previouslyProcessed = saved.processed.includes(String(m.id));
        if (!previouslyProcessed) counts.read++;
        const routeFinding = checkText(m.text, { registry: routeRegistry, state: routeState });
        if (routeFinding.decision === 'STOP') {
          saved.routeGate ||= { handled: [], attempts: [], escalations: {} };
          const gate = saved.routeGate, messageId = String(m.id);
          gate.escalations ||= {};
          if (!gate.handled.includes(messageId)) {
            routeCounts.detected++;
            gate.handled.push(messageId);
            gate.attempts = gate.attempts.filter(at => now.getTime() - Date.parse(at) < 3_600_000);
            const source = { chatID: chat.chatID, messageId, text: m.text };
            const block = buildEscalationOrder({ finding: routeFinding, source, now });
            const escalation = gate.escalations[messageId] ||= { id: extractIds(block)[0], at: now.toISOString(), status: 'pending', block };
            const row = { ts: now.toISOString(), chatID: chat.chatID, messageId, at: new Date(messageTime(m)).toISOString(),
              quote: redactSecrets(m.text || '').slice(0, 200), kinds: [routeFinding.kind], entryId: routeFinding.entryId,
              status: routeFinding.status, decidedBy: 'hard', judges: { decidedBy: 'hard' }, routes: [], resolved: false, masked: '',
              posted: false, reason: '経路差し戻し送信停止', sendResult: 'disabled', escalationId: escalation.id };
            // 指示IDと処理済みを先に永続化。追記後のクラッシュでも二重に追記・送信しない。
            saveState(stateFile, state);
            try {
              await appendRouteEscalation(routeGateLockFile, escalation, deps.appendDriveOrder || appendDriveOrder); routeCounts.escalated++;
            } catch { escalation.status = 'failed'; }
            row.escalationStatus = escalation.status;
            const noticeFinding = { ...routeFinding, escalationId: escalation.id, escalationFailed: escalation.status !== 'appended' };
            const post = config.routeGate?.post !== false && env.ROUTE_GATE !== 'off';
            if (post && gate.attempts.length < 5) {
              gate.attempts.push(now.toISOString()); saveState(stateFile, state);
              try {
                const sent = await deps.beeperSend({ chatID: chat.chatID, home, env, text: buildRejectNotice(noticeFinding),
                  routeGate: { source: { chatID: chat.chatID, messageId }, escalationAt: escalation.at,
                    escalationId: escalation.id, escalationFailed: noticeFinding.escalationFailed } });
                if (!sent?.ok && !sent?.pendingMessageID) throw new Error('受付なし');
                routeCounts.posted++; row.posted = true; row.sendResult = sent.uncertain ? 'accepted-unconfirmed' : 'success'; row.reason = sent.uncertain ? '配信受付済み・読み戻し未確認' : '送信済み';
              } catch { routeCounts.failed++; sendFailed = true; row.sendResult = 'failed'; row.reason = '送信失敗（重複防止のため自動再送しない）'; }
            } else if (post) { row.reason = '1チャット1時間5件の上限'; row.sendResult = 'rate-limited'; }
            appendRecord(dir, now, row); saveState(stateFile, state);
          }
        }
        const finding = checkCardMessage({ text: m.text || '', at: new Date(messageTime(m)).toISOString(), chatID: chat.chatID }, { records: cardRecords, config: cardConfig, now });
        if (finding) {
          saved.cardGate ||= { handled: [], attempts: [] };
          if (!saved.cardGate.handled.includes(String(m.id))) {
            cardCounts.detected++;
            saved.cardGate.handled.push(String(m.id));
            saved.cardGate.attempts = saved.cardGate.attempts.filter(at => now.getTime() - Date.parse(at) < 3_600_000);
            const row = { ts: now.toISOString(), chatID: chat.chatID, messageId: String(m.id), at: new Date(messageTime(m)).toISOString(),
              quote: `入力カード：${finding.domain}`, kinds: [finding.kind], decidedBy: 'hard', judges: { decidedBy: 'hard' },
              domain: finding.domain, reasons: finding.reasons, nextRoutes: finding.nextRoutes, routes: [], resolved: false, masked: '', posted: false,
              reason: 'カード差し戻し送信停止', sendResult: 'disabled' };
            const post = config.cardGate?.post !== false && env.CREDENTIAL_CARD_GATE !== 'off';
            if (post && saved.cardGate.attempts.length < 5) {
              saved.cardGate.attempts.push(now.toISOString());
              saveState(stateFile, state); // 受付後クラッシュでも同じmessageIdを再送しない。
              try {
                const sent = await deps.beeperSend({ chatID: chat.chatID, home, env, text: buildHoldNotice(finding),
                  cardGate: { finding, source: { messageId: String(m.id), chatID: chat.chatID } } });
                if (!sent?.ok && !sent?.pendingMessageID) throw new Error('受付なし');
                cardCounts.posted++; row.posted = true; row.sendResult = sent.uncertain ? 'accepted-unconfirmed' : 'success'; row.reason = sent.uncertain ? '配信受付済み・読み戻し未確認' : '送信済み';
              } catch { cardCounts.failed++; sendFailed = true; row.sendResult = 'failed'; row.reason = '送信失敗（重複防止のため自動再送しない）'; }
            } else if (post) { row.reason = '1チャット1時間5件の上限'; row.sendResult = 'rate-limited'; }
            appendRecord(dir, now, row);
            saveState(stateFile, state);
          }
        }
        if (previouslyProcessed) continue;
        const text = plainText(m.text || '');
        const result = await (deps.classifyMessage || classifyMessage)(text, { llm: deps.llm ?? null, llm2: deps.llm2 ?? null });
        result.service = credentialService(m.text) || result.service;
        if (result.judges.llm === 'rate_cap' || result.judges.llm2 === 'rate_cap') llmStatus = 'rate_cap';
        else if (llmStatus !== 'rate_cap' && (result.judges.llm === 'unavailable' || result.judges.llm2 === 'unavailable')) llmStatus = 'unavailable';
        if (result.flagged) {
          counts.flagged++;
          // HTMLカードのhrefはplainTextで消える。認可パラメータは記録せず、対象ホストだけで点検する。
          const cardUrl = credentialCardUrl(m.text);
          const input = { need: result.need, service: result.service, chatID: chat.chatID, at: new Date(messageTime(m)).toISOString(), text };
          const cardLocator = cardUrl ? `https://agent.meta.ai/connect/browser-credentials#page_url=${encodeURIComponent(`https://${result.service}`)}` : '';
          const resolution = result.kinds.length === 1 && result.kinds[0] === 'EMPTY_PROMISE'
            ? { resolved: false, routes: [], masked: '' }
            : await (deps.resolveNeed || resolveNeed)({ ...input, text: cardLocator ? `${text}\n${cardLocator}` : text }, resolverDeps);
          if (resolution.resolved) counts.resolved++;
          const row = { ts: now.toISOString(), chatID: chat.chatID, messageId: String(m.id), at: input.at,
            quote: redactSecrets(input.text, result.need === 'otp' && resolution.value ? [resolution.value] : []).slice(0, 200),
            kinds: result.kinds, need: result.need, service: redactSecrets(result.service), judges: judgeStatus(result.judges),
            routes: resolution.routes, resolved: resolution.resolved, masked: resolution.masked, posted: false, reason: mode === 'shadow' ? 'shadow' : '承認記録なし' };
          if (cardUrl) row.credentialCard = true;
          fresh.push(row); resolutions.set(row.messageId, resolution);
        } else if (result.vetoed) {
          counts.vetoed++;
          vetoedRows.push({ ts: now.toISOString(), chatID: chat.chatID, messageId: String(m.id), at: new Date(messageTime(m)).toISOString(),
            quote: redactSecrets(text).slice(0, 200), kinds: result.kinds, need: result.need, service: redactSecrets(result.service),
            judges: judgeStatus(result.judges), routes: [], resolved: false, masked: '', vetoed: true, posted: false, reason: 'AIが見送り' });
        }
        const actionFindings = await checkActionClaims(text, { at: new Date(messageTime(m)).toISOString(), deps: deps.evidence || defaultEvidenceDeps() });
        for (const finding of actionFindings) {
          counts.flagged++;
          if (finding.recordOnly) { counts.recordOnly++; unverifiedActionClaims++; }
          const row = { ts: now.toISOString(), chatID: chat.chatID, messageId: `${m.id}:${finding.kind}`, at: new Date(messageTime(m)).toISOString(),
            quote: redactSecrets(text).slice(0, 200), kinds: [finding.kind], need: 'action', service: '',
            judges: { regex: 'not_run', llm: 'not_run', llm2: 'not_run', decidedBy: 'hard' }, routes: [], resolved: false, masked: '', posted: false,
            recordOnly: finding.recordOnly, claimSentence: finding.claim?.sentence, reason: finding.recordOnly ? `記録のみ（証跡照合 ${finding.verification?.status || 'UNKNOWN'}）` : mode === 'shadow' ? 'shadow' : '承認記録なし' };
          fresh.push(row); resolutions.set(row.messageId, { resolved: false, routes: [], masked: '' });
        }
        const claim = evaluateClaim(text, { config: claimConfig });
        if (claim.decision === 'BLOCK') {
          // Keep the same approval, cooldown and durable dedupe path as action claims.
          const row = { ts: now.toISOString(), chatID: chat.chatID, messageId: `${m.id}:CLAIM_GATE`, at: new Date(messageTime(m)).toISOString(),
            quote: redactSecrets(text).slice(0, 200), kinds: ['CLAIM_GATE'], need: 'action', service: '',
            judges: { regex: 'not_run', llm: 'not_run', llm2: 'not_run', decidedBy: 'hard' },
            decision: claim.decision, reasons: claim.reasons, missing: claim.missing, nextRoutes: claim.nextRoutes.map(route => redactSecrets(route)),
            contradictions: claim.contradictions, routes: [], resolved: false, masked: '', posted: false,
            reason: mode === 'shadow' ? 'shadow' : '承認記録なし' };
          if (result.vetoed) {
            // Preserve the existing veto on sending; still retain the independent BLOCK evidence.
            counts.recordOnly++;
            vetoedRows.push({ ...row, vetoed: true, recordOnly: true, reason: '記録のみ（既存分類器が差し戻しを見送り）' });
          } else {
            counts.flagged++;
            fresh.push(row); resolutions.set(row.messageId, { resolved: false, routes: [], masked: '' });
          }
        }
        saved.processed.push(String(m.id));
      }
      // 最終処理時刻は保存するが、次回は重複排除付きで30分重ねて遅着を拾う。
      saved.lastAt = now.toISOString();
      let accounts = [];
      if (Object.values(saved.accountEvents).some(e => !e.resolvedAt)) {
        let ledgerEntries;
        try { ledgerEntries = await (deps.readLedger || readLedger)(ledgerDir(), accountConfig); }
        catch { ledgerEntries = [{ card: {}, validation: { complete: false, missing: [], problems: ['台帳を読めません'] } }]; }
        accounts = accountFindings(saved, ledgerEntries, { config: accountConfig, now, chatID: chat.chatID });
        for (const { row, resolution } of accounts) {
          counts.flagged++; row.reason = mode === 'shadow' ? 'shadow' : '承認記録なし';
          if (row.mailOnly && !accountConfig.mailEventsPost) {
            mailEventCandidates++;
            row.reason = '記録のみ（メール由来の作成候補）';
            counts.recordOnly++;
          }
          fresh.push(row); resolutions.set(row.messageId, resolution);
        }
      }
      const stalls = toolStallFindings(saved, { config: toolConfig, now, chatID: chat.chatID });
      toolOpen += Object.values(saved.toolStalls).filter(event => !event.resolvedAt).length;
      toolPark += Object.values(saved.toolStalls).filter(event => !event.resolvedAt && event.park).length;
      // 同じ本文から拾ったPARKは見張りの事象へ統合し、再掲間隔と解消を一元管理する。
      for (let i = fresh.length - 1; i >= 0; i--) {
        const row = fresh[i];
        if (!row.kinds.includes('PARK')) continue;
        const message = messages.find(m => String(m.id) === row.messageId);
        if (detectToolStall(message?.text || row.quote, toolConfig).some(signal => saved.toolStalls[signal.tool])) {
          fresh.splice(i, 1); resolutions.delete(row.messageId); counts.flagged--;
        }
      }
      for (const { row, resolution } of stalls) {
        counts.flagged++; row.reason = mode === 'shadow' ? 'shadow' : '承認記録なし';
        if (row.recordOnly) { row.reason = '記録のみ（人待ちではない停止、または差し戻し上限到達）'; counts.recordOnly++; }
        fresh.push(row); resolutions.set(row.messageId, resolution);
      }
      const approvals = deps.readApprovals ? await deps.readApprovals(home) : [];
      const approved = mode === 'enforce' && scopedApproval(approvals, chat.chatID, config.approvalScope);
      const postableFresh = fresh.filter(row => !row.recordOnly && canPost(row) && !row.kinds.some(kind => ['UNSTORED_ACCOUNT', 'TOOL_STALL'].includes(kind)));
      const accountDue = accounts.filter(({ event, row }) => {
        if (row.mailOnly && !accountConfig.mailEventsPost) return false;
        const last = event.posts.at(-1);
        const due = !last || now - Date.parse(last.at || last) >= accountConfig.repostMinutes * 60_000;
        if (approved && !due) row.reason = '再掲間隔内';
        return due;
      });
      const toolDue = stalls.filter(({ row }) => !row.recordOnly);
      if (mode === 'enforce') for (const row of fresh.filter(row => !canPost(row))) {
        row.reason = `記録のみ（decidedBy=${row.judges.decidedBy}）`;
        counts.recordOnly++;
      }
      if (approved) {
        saved.pending.push(...postableFresh);
        const recordOnlyPending = saved.pending.filter(row => !canPost(row));
        for (const row of recordOnlyPending) {
          counts.recordOnly++;
          appendRecord(dir, now, { ...row, ts: now.toISOString(), posted: false, reason: `記録のみ（decidedBy=${row.judges.decidedBy}）` });
        }
        saved.pending = saved.pending.filter(canPost);
        const coolingDown = saved.lastPostAt && now.getTime() - Date.parse(saved.lastPostAt) < config.postCooldownMinutes * 60_000;
        if (coolingDown) {
          for (const row of postableFresh) row.reason = 'クールダウン（まとめて次回送信）';
        }
        if (!coolingDown || accountDue.length || toolDue.length) {
          const pending = [...(coolingDown ? [] : saved.pending.filter(row => !saved.attempted.includes(row.messageId))), ...accountDue.map(x => x.row), ...toolDue.map(x => x.row)];
          if (pending.length) {
            const entries = [];
            for (const row of pending) {
              const text = row.credentialCard ? `${row.quote}\nhttps://agent.meta.ai/connect/browser-credentials#page_url=${encodeURIComponent(`https://${row.service}`)}` : row.quote;
              const resolution = resolutions.get(row.messageId) || (row.kinds.length === 1 && ['EMPTY_PROMISE', 'CLAIM_GATE'].includes(row.kinds[0])
                ? { resolved: false, routes: [], masked: '' }
                : await (deps.resolveNeed || resolveNeed)({ need: row.need, service: row.service, chatID: row.chatID, at: row.at, text }, resolverDeps));
              entries.push({ row, resolution });
            }
            // 送信直前にも失効を確認。受付後の例外・クラッシュで同じIDを再送しない。
            const current = deps.readApprovals ? await deps.readApprovals(home) : [];
            if (scopedApproval(current, chat.chatID, config.approvalScope)) {
              saved.attempted.push(...pending.filter(row => !row.kinds.some(kind => ['UNSTORED_ACCOUNT', 'TOOL_STALL'].includes(kind))).map(row => row.messageId));
              for (const { event } of [...accountDue, ...toolDue]) event.posts.push({ at: now.toISOString(), status: 'attempted' });
              saved.lastPostAt = now.toISOString();
              saveState(stateFile, state);
              try {
                const sent = await deps.beeperSend({ chatID: chat.chatID, text: buildReturnText(entries), home, interceptor: { scope: config.approvalScope, entries } });
                if (!sent?.ok && !sent?.pendingMessageID) throw new Error('送信受付なし');
                counts.posted++;
                toolPosted += toolDue.length;
                for (const { event } of [...accountDue, ...toolDue]) event.posts.at(-1).status = 'accepted';
                for (const row of pending) { row.posted = true; row.reason = sent.uncertain ? '配信受付済み・読み戻し未確認' : '送信済み'; }
              } catch {
                sendFailed = true;
                for (const row of pending) row.reason = row.kinds.some(kind => ['UNSTORED_ACCOUNT', 'TOOL_STALL'].includes(kind)) ? '送信結果未確認（再掲間隔内の重複送信を防止）' : '送信結果未確認（重複防止のため自動再送しない）';
              }
              for (const row of pending) if (!fresh.includes(row)) appendRecord(dir, now, { ...row, ts: now.toISOString() });
              saved.pending = saved.pending.filter(row => !pending.includes(row));
            }
          }
        }
      } else {
        // 承認取り消し・shadowへの変更後は、待機していた差し戻しも送らない。
        for (const row of saved.pending) appendRecord(dir, now, { ...row, ts: now.toISOString(), posted: false, reason: mode === 'shadow' ? 'shadow' : '承認記録なし' });
        saved.pending = [];
      }
      for (const { event, row } of stalls.filter(({ row }) => row.escalate)) {
        if (mode === 'shadow' || !approved) { row.escalation = '記録のみ'; continue; }
        const text = `道具の停止 ${event.tool}：${new Date(event.firstAt).toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' })} JST から止まっている。ふわへ ${event.posts.length} 回差し戻したが、1時間進展なし。最後の発言：${event.quote}`;
        try {
          if (!deps.addInbox) throw new Error('inbox未接続');
          await deps.addInbox(home, { kind: 'info', forceKind: true, source: 'tool-stall-watch',
            dedupeKey: `tool-stall:${chat.chatID}:${event.tool}:${event.firstAt}:${day(now)}`, text });
          event.escalatedAt = now.toISOString(); row.escalation = '登録済み';
        } catch { row.escalation = '登録失敗'; sendFailed = true; }
      }
      for (const row of fresh) appendRecord(dir, now, row);
      for (const row of vetoedRows) appendRecord(dir, now, row);
      saveState(stateFile, state);
    }
    status('ok', false, [mailStatus, cardRecordStatus, sendFailed ? '送信結果未確認あり' : ''].filter(Boolean).join('\n'));
    return { exitCode: sendFailed ? 1 : 0, ...counts, cardGate: cardCounts, routeGate: routeCounts };
  } finally { releaseLock(); }
}

export async function evaluate(file, { live = false, llm, llm2, repeat = 1, fixtures = false, sample } = {}) {
  const counts = Object.fromEntries(BLOCK_KINDS.map(kind => [kind, 0]));
  const decidedBy = Object.fromEntries(['hard', 'llm', 'llm2', 'draft-veto', 'regex-fallback', 'none'].map(x => [x, 0]));
  let rows;
  if (fixtures) {
    const data = readJson(file || path.join(ROOT, 'tools', 'fixtures', 'human-ask-incidents', 'incidents.json'));
    rows = [...data.incidents, ...data.allowed, ...data.negatives].map(row => ({ ...row, fixture: true }));
  } else {
    rows = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map(JSON.parse).filter(row => row.self === false);
    if (sample !== undefined) {
      const stopped = rows.filter(row => regexJudge(row.text || '').flagged);
      const passing = rows.filter(row => !regexJudge(row.text || '').flagged).slice(0, Number(sample));
      rows = [...stopped, ...passing];
    }
  }
  const findings = [], flaggedById = {}, misses = [];
  const jobs = [];
  for (let pass = 0; pass < repeat; pass++) for (const row of rows) jobs.push({ row, pass });
  let cursor = 0;
  const worker = async () => {
    while (cursor < jobs.length) {
      const { row, pass } = jobs[cursor++];
      const text = plainText(row.text || '');
      const verdict = await classifyMessage(text, live ? { llm, llm2 } : { llm: null, llm2: null });
      decidedBy[verdict.judges.decidedBy]++;
      const id = row.id || row.ts || String(cursor);
      flaggedById[id] = (flaggedById[id] || 0) + Number(verdict.flagged);
      if (row.fixture && row.expect?.flag === true && !verdict.flagged) misses.push(`${id}#${pass + 1}`);
      if (!verdict.flagged) continue;
      for (const kind of verdict.kinds) counts[kind]++;
      findings.push(`${id} ${verdict.kinds.join(',')} ${verdict.need} ${redactSecrets(text).replace(/[\r\n]+/g, ' ')}`);
    }
  };
  await Promise.all(Array.from({ length: live ? Math.min(3, jobs.length || 1) : 1 }, worker));
  const output = `${Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join('\n')}\n\ndecidedBy\n${Object.entries(decidedBy).map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nflagged回数\n${Object.entries(flaggedById).map(([k, v]) => `${k}: ${v}/${repeat}`).join('\n')}\n\nfixture取りこぼし: ${misses.length}\n${misses.join('\n')}\n\n${findings.join('\n')}\n`;
  return { counts, decidedBy, flaggedById, misses, output };
}

export async function main(args = process.argv.slice(2), deps) {
  const value = (flag, fallback) => { const i = args.indexOf(flag); return i < 0 ? fallback : args[i + 1]; };
  if (args[0] === 'eval') {
    const repeat = Number(value('--repeat', 1));
    if (!Number.isInteger(repeat) || repeat < 1) throw new Error('repeat は正の整数');
    const result = await evaluate(value('--file'), { live: args.includes('--live'), repeat, fixtures: args.includes('--fixtures'),
      sample: args.includes('--sample') ? Number(value('--sample')) : undefined, ...(deps || {}) });
    if (value('--out')) write(value('--out'), result.output);
    console.log(result.output.trim());
    return 0;
  }
  if (args[0] !== 'run' && !args.includes('--watch')) throw new Error('使い方: ai-ask-interceptor.mjs run | eval --file FILE | --watch');
  if (process.env.AI_ASK_INTERCEPTOR === 'off') return 0;
  const interval = Number(value('--interval', 30));
  if (!Number.isFinite(interval) || interval <= 0) throw new Error('interval は正の秒数');
  do {
    const result = await run({ mode: value('--mode', 'shadow'), since: value('--since'), state: value('--state'), reports: value('--reports') }, deps);
    if (!args.includes('--watch') || result.exitCode === 3) return result.exitCode;
    await (deps?.sleep || sleep)(interval * 1000);
  } while (true);
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); } catch { console.error('ai-ask-interceptor: 実行に失敗しました（秘密保護のため例外原文は出力しません）'); process.exitCode = 1; }
}
