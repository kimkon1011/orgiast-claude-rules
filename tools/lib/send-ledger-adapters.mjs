// Production dependencies are loaded only by the live CLI. Replay/tests never import this module.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listMessages, listChats, searchMessages } from '../beeper-api.mjs';
import { beeperSend } from '../beeper-send.mjs';
import { discoverChats } from '../ai-ask-interceptor.mjs';
import { searchGmail } from '../gmail-search.mjs';
import { createDraft, buildRawMessage, sendDraft, fullDraftText, mintDwdToken, probeScopes } from '../gmail-draft.mjs';
import { decodeMimeSubject, attachmentParts } from './confidential-attachment-gmail.mjs';
import { gwsFetch } from './gws-proxy.mjs';
import { judge } from '../mail-send-approval-gate.mjs';
import { driveDeps } from '../order-pickup-watch.mjs';
import { appendDriveOrder } from './drive-order-append.mjs';
import { addItem } from '../kim-inbox.mjs';
import { appendMobilePush } from './mobile-push-queue.mjs';
import { assertLedgerHost } from './send-ledger-host.mjs';
import { extractWithLlm } from './send-ledger-extraction.mjs';
import { renderStatus, hashBody, messageText, matchChat } from './send-ledger.mjs';
import { writeAtomic } from './send-ledger-reserve.mjs';
import { startTicket as startTicketPure, runSweep } from './send-unblock.mjs';
import { withTicketLock } from '../send-unblock.mjs';
import { redactSecrets } from '../redact-secrets.mjs';
import { readAiSendLogs } from './ai-send-evidence.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const json = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
export function discoverChatsFailureMessage(result) {
  const raw = [result?.reason, result?.error?.message, result?.error, result?.message]
    .find(value => typeof value === 'string' && value.trim());
  const reason = raw ? redactSecrets(raw)
    .replace(/\bBearer\s+\S+/gi, 'Bearer ***REDACTED***')
    .replace(/\b((?:access|refresh|id)[_-]?token)(\s*[:=]\s*)[^\s&;,}"']+/gi, '$1$2***REDACTED***')
    .slice(0, 500) : '';
  const counts = [Number.isFinite(result?.fixedCount) ? `固定${result.fixedCount}件` : '',
    Number.isFinite(result?.discoveredCount) ? `発見${result.discoveredCount}件` : ''].filter(Boolean).join('・');
  const detail = [reason, counts].filter(Boolean).join('（') + (reason && counts ? '）' : '');
  return `Beeperチャット探索に失敗しました${detail ? `: ${detail}` : ''}`;
}
// The existing Drive-for-Desktop shared shortcut is the working gb-reports write path.
const defaultReports = path.join('G:', '.shortcut-targets-by-id', '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi', 'gb-reports');
export async function liveDependencies({ home, dir, cfg, dryRun = false }, {
  reports = defaultReports, checkHost = assertLedgerHost, drive = driveDeps,
} = {}) {
  const shared = name => {
    if (!fs.existsSync(reports)) throw Error('Drive共有gb-reportsが利用できません');
    const resolved = path.resolve(reports, ...name.split('/'));
    if (!resolved.startsWith(path.resolve(reports) + path.sep)) throw Error('共有パス範囲外');
    return resolved;
  };
  async function writeShared(host, name, text, order) {
    const fallback = host !== cfg.hostPC;
    if (fallback) {
      if (name.split('/').some(part => !part || /[. ]$/.test(part) || /[\\:]/.test(part))) throw Error('共有パス範囲外');
      if (name.toLowerCase() === `${cfg.folderName}/state.json`.toLowerCase()) name = `${cfg.folderName}/state-${host}.json`;
      if (name.toLowerCase() === `${cfg.folderName}/status.md`.toLowerCase()) name = `${cfg.folderName}/status-${host}.md`;
    }
    const api = fallback && !fs.existsSync(reports) ? await drive() : null;
    const file = api ? null : shared(name);
    if (!order) {
      if (api) return api.write(name, text, name.endsWith('.json') ? 'application/json' : 'text/markdown');
      return writeAtomic(file, text);
    }
    // Retry after a crash is idempotent even if the remote append already succeeded.
    const before = api ? (await api.read(name)).text : fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (before.includes(`指示ID: ${order.orderId}`)) return order;
    return api ? api.append(order.pc, text) : appendDriveOrder({ pc: order.pc, block: text });
  }
  const ticketsDirPath = () => process.env.SEND_UNBLOCK_HOME || path.join(home, '.claude', 'send-unblock');
  const ticketsFilePath = () => path.join(ticketsDirPath(), 'tickets.json');
  const loadTicketsState = () => {
    try {
      const state = json(ticketsFilePath());
      if (!state.items || state.version !== 1) throw Error('チケット形式不正');
      return state;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      return { version: 1, items: {} };
    }
  };
  const getToken = options => mintDwdToken(options);
  const gmailGet = async (user, route) => {
    const token = await getToken({ user, scope: 'https://www.googleapis.com/auth/gmail.readonly' });
    const response = await gwsFetch(`https://gmail.googleapis.com/gmail/v1/users/me/${route}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw Error(`Gmail読取失敗 HTTP ${response.status}`);
    return response.json();
  };
  return {
    readAiSendLogs: paths => readAiSendLogs(paths, { home }),
    emit: console.log, listMessages, searchMessages, clock: () => new Date().toISOString(), waitReadback: () => new Promise(resolve => setTimeout(resolve, 1000)),
    async searchGmail(args) {
      const result = await searchGmail(args);
      // gmail-search's display body collapses whitespace. Read the MIME body for
      // exact verification; never compare that lossy display representation.
      for (const message of result.messages) {
        const raw = await gmailGet(result.user, `messages/${encodeURIComponent(message.id)}?format=full`);
        message.body = messageText({ text: fullDraftText(raw.payload) });
        message.subject = decodeMimeSubject(message.subject);
      }
      return result;
    },
    async findChat(toName) {
      const all = [], cursors = new Set();
      let cursor;
      for (let page = 0; page < cfg.scan.maxPages; page++) {
        const result = await listChats({ limit: cfg.scan.pageSize, ...(cursor ? { cursor } : {}) });
        all.push(...(result.items || []));
        const next = result.oldestCursor || result.nextCursor;
        if (!result.hasMore) return matchChat(toName, all);
        if (!next || cursors.has(next)) throw Error('送り先チャット探索が完了していません');
        cursors.add(next); cursor = next;
      }
      throw Error('送り先チャット探索ページ上限');
    },
    async discoverChats(now) {
      const result = await discoverChats(json(path.join(root, 'config', 'ai-ask-interceptor.json')), { listChats, listMessages }, new Date(now));
      if (result.status === '失敗') throw Error(discoverChatsFailureMessage(result));
      return result.chats;
    },
    reloadEntry: id => json(path.join(dir, 'state.json')).items[id],
    async save(state, now) {
      if (dryRun) return;
      const { host } = await checkHost(home, cfg);
      const text = JSON.stringify(state, null, 2) + '\n', status = renderStatus(state, now);
      writeAtomic(path.join(dir, 'state.json'), text); writeAtomic(path.join(dir, 'status.md'), status);
      await writeShared(host, `${cfg.folderName}/state.json`, text);
      await writeShared(host, `${cfg.folderName}/status.md`, status);
    },
    async readInbox() {
      const inbox = shared(`${cfg.folderName}/inbox`);
      if (!fs.existsSync(inbox)) return [];
      return fs.readdirSync(inbox).filter(n => n.endsWith('.json')).map(n => {
        try { return { id: n, input: json(path.join(inbox, n)) }; } catch (error) { return { id: n, error: error.message }; }
      });
    },
    async request(input) {
      const control = ['hold', 'release'].includes(input.command);
      if (!control && input.command !== 'set-address' && (!input.approval?.chatID || !input.approval?.approvalMessageID)) throw Error('requestにはapproval.chatIDとapproval.approvalMessageIDが必要です');
      if (dryRun) return;
      const name = `${control ? Date.now() + '-' : ''}${hashBody(JSON.stringify(input)).slice(0, 24)}.json`;
      writeAtomic(shared(`${cfg.folderName}/inbox/${name}`), JSON.stringify(input, null, 2) + '\n');
    },
    async write(name, text) {
      if (dryRun) return;
      const { host } = await checkHost(home, cfg);
      await writeShared(host, name, text);
    },
    async appendOrder(pc, block) {
      const orderId = block.match(/^指示ID: (.+)$/m)?.[1];
      if (dryRun) return { orderId, pc };
      const { host } = await checkHost(home, cfg);
      return writeShared(host, `order-${pc}.md`, block, { orderId, pc });
    },
    async addInbox(item) {
      if (dryRun) return;
      await assertLedgerHost(home, cfg);
      // Status notices are info; only a "判断が要る1点" line asks Kim for a reply.
      const asks = /判断が要る1点：/.test(item.text);
      await addItem(home, { kind: asks ? 'ask' : 'info', ...(asks ? {} : { forceKind: true }), source: 'send-ledger', dedupeKey: item.dedupeKey, text: item.text, priority: 'high' });
      // The inbox is immediate; quiet-hour chat notifications are handled by decide.
      // Queue a mobile notice only when the chat notice becomes due (post below).
    },
    async post(options) {
      if (dryRun) return { ok: true, pendingMessageID: 'dry-run' };
      await assertLedgerHost(home, cfg);
      try { return await beeperSend({ ...options, home, env: { ...process.env, SEND_LEDGER_HOME: dir } }); }
      catch (error) {
        appendMobilePush(home, { owner: 'kim', title: '送信台帳の通知', body: options.text });
        throw error;
      }
    },
    async checkRoute() {
      await assertLedgerHost(home, cfg);
      const route = json(path.join(root, 'config', 'route-registry.json')).entries?.['mail-seisaku'];
      if (route?.current?.route !== 'dwd') throw Object.assign(Error('正本の現行メール経路がDWDではありません'), { code: 'GATE_BLOCKED' });
    },
    async createDraft(entry) {
      if (dryRun) throw Error('dry-run cannot create a draft');
      await assertLedgerHost(home, cfg);
      let reply = {};
      if (entry.threadId) {
        const thread = await gmailGet(entry.from, `threads/${encodeURIComponent(entry.threadId)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References`);
        const headers = thread.messages?.findLast(message => !message.labelIds?.includes('DRAFT'))?.payload?.headers || [];
        const header = name => headers.find(h => h.name.toLowerCase() === name)?.value;
        const id = header('message-id');
        if (!id) throw Error('返信先Message-IDがありません');
        reply = { inReplyTo: id, references: [header('references'), id].filter(Boolean).join(' ') };
      }
      return createDraft({ user: entry.from, raw: buildRawMessage({ from: entry.from, to: entry.to, cc: entry.cc, subject: entry.subject, body: entry.bodyText, ...reply }),
        threadId: entry.threadId || undefined, getToken, home });
    },
    async loadDraft(entry) {
      const raw = await gmailGet(entry.from, `drafts/${encodeURIComponent(entry.draftId)}?format=full`);
      const payload = raw.message?.payload, headers = payload?.headers || [];
      const header = name => headers.filter(h => h.name.toLowerCase() === name).map(h => h.value).join(', ');
      return { raw, readAt: new Date().toISOString(), body: fullDraftText(payload), to: header('to'), cc: header('cc'), bcc: header('bcc'), from: header('from'),
        subject: decodeMimeSubject(header('subject')), hasAttachments: attachmentParts(payload).length > 0 };
    },
    async judge(entry) {
      return judge({ tool_name: 'Bash', tool_input: { command: `node tools/send-ledger.mjs execute ${entry.id}` } },
        { home, env: { ...process.env, SEND_LEDGER_HOME: dir } });
    },
    async sendDraft(entry, draft, beforeDispatch) {
      if (dryRun) throw Error('dry-run cannot send');
      await assertLedgerHost(home, cfg);
      return sendDraft({ user: entry.from, id: entry.draftId, draft: draft.raw, draftReadAt: draft.readAt, getToken, home, beforeDispatch });
    },
    async extract(batch, provider) {
      if (dryRun) throw Error('dry-runではLLMを呼びません');
      return extractWithLlm(batch, provider);
    },
    async startTicket(input) {
      if (dryRun) return null;
      return withTicketLock(ticketsDirPath(), async () => {
        const tickets = loadTicketsState();
        const { ticket } = startTicketPure(tickets, input);
        writeAtomic(ticketsFilePath(), JSON.stringify(tickets, null, 2) + '\n');
        return ticket;
      });
    },
    async sweepTickets({ ledger, now }) {
      if (dryRun) return [];
      return withTicketLock(ticketsDirPath(), async () => {
        const tickets = loadTicketsState();
        const outboxDir = path.join(ticketsDirPath(), 'outbox');
        return runSweep({
          tickets, ledger, now, cfg: { staleMinutes: 30, routeCheckMinutes: 10, claimTtlMinutes: 10 },
          writeOutbox: async (name, text) => {
            fs.mkdirSync(outboxDir, { recursive: true });
            writeAtomic(path.join(outboxDir, name), text);
          },
          saveTickets: async t => writeAtomic(ticketsFilePath(), JSON.stringify(t, null, 2) + '\n'),
        });
      });
    },
    async canary() {
      const results = {};
      for (const [name, fn] of Object.entries({ beeper: () => listChats({ limit: 1 }), drive: () => fs.readdirSync(shared(cfg.folderName)),
        route: () => json(path.join(root, 'config', 'route-registry.json')).entries['mail-seisaku'].current.route,
        gmail: () => probeScopes({ user: cfg.mailboxes[0] }) })) {
        try {
          const result = await fn();
          results[name] = name === 'gmail' ? { ok: result.every(scope => scope.ok), scopes: result }
            : { ok: name !== 'route' || result === 'dwd', ...(name === 'route' ? { route: result } : {}) };
        }
        catch (error) { results[name] = { ok: false, error: error.message }; }
      }
      return results;
    },
  };
}
