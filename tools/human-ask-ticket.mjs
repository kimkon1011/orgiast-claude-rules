#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import { listChats, listMessages } from './beeper-api.mjs';
import { detectAsks, formatViolations, loadRoutes, loadTickets, resolveTicketDir, validateAsk } from './lib/human-ask.mjs';

const AI_SIGNATURE_RE = /AI.{0,6}(?:代理|送信)/i;
const CANARY_TEXT = 'おはようございます。2点お願いです。①浄化槽ブロワーの交換購入を進めています。現行機（安永エアポンプ）の銘板の写真を、もう一度こちらへ送っていただけますか。型番と電源（単相100Vか三相200Vか）を確認してから発注します。（AIが代理で送信しています）';
const value = (args, flag, fallback) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; };
const values = (args, flag) => args.flatMap((arg, index) => arg === flag && args[index + 1] ? [args[index + 1]] : []);
const ymd = date => date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }).replaceAll('-', '');
const hm = date => date.toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false }).replace(':', '');

function defaultReportsDir(options = {}) {
  return path.dirname(resolveTicketDir(options));
}
function readAllTickets(dir) {
  try { return fs.readdirSync(dir).filter(name => name.endsWith('.json')).flatMap(name => { try { return [JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))]; } catch { return []; } }); }
  catch { return []; }
}
function append(file, content) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, content, 'utf8'); }
function write(file, content) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content, 'utf8'); }
function safeId(id) { return String(id || crypto.randomUUID()).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || crypto.randomUUID(); }

export function createTicket({ needType, chatID, recipient, askText, dir, routesConfig = loadRoutes(), now = new Date(), createdBy = os.hostname() }) {
  if (!routesConfig[needType]) throw new Error(`needType が不正です: ${needType}`);
  const id = `ha-${now.toISOString().replace(/\D/g, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex')}`;
  const ticket = {
    id, createdAt: now.toISOString(), createdBy, chatID, recipient, needType, askText,
    purpose: '', unblocks: { decision: '', source: '', quote: '' }, preconditionOrigin: '', canProceedWithout: null,
    routes: routesConfig[needType].map(route => ({ route: route.id, status: 'todo', evidence: '', at: '' })),
  };
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.json`);
  fs.writeFileSync(file, JSON.stringify(ticket, null, 2) + '\n', 'utf8');
  return { ticket, file };
}

export async function runAudit({ hours = 24, gbReports = defaultReportsDir(), ticketDir = path.join(gbReports, 'human-ask-tickets'), routesConfig = loadRoutes(), now = new Date(), listChatsFn = listChats, listMessagesFn = listMessages, hostname = os.hostname(), home, isInternalChat } = {}) {
  const auditDir = path.join(gbReports, 'human-ask-audit');
  const statusFile = path.join(auditDir, `status-${hostname}.md`);
  const seenFile = path.join(auditDir, 'seen.json');
  const canary = validateAsk({ text: CANARY_TEXT, chatID: '!canary:local', tickets: [], routesConfig, now, env: {}, home, ...(isInternalChat ? { isInternalChat } : {}) });
  const canaryOk = canary.violations.some(item => item.code === 'NO_TICKET');
  let seen = [];
  try { seen = JSON.parse(fs.readFileSync(seenFile, 'utf8')); if (!Array.isArray(seen)) seen = []; } catch { /* 初回 */ }
  try {
    const cutoff = now.getTime() - Number(hours) * 3_600_000;
    let chats = [];
    let chatCursor;
    for (let page = 0; page < 10; page += 1) {
      const params = { limit: 100 };
      if (chatCursor) Object.assign(params, { cursor: chatCursor, direction: 'before' });
      const chatsResult = await listChatsFn(params);
      const items = chatsResult.items || chatsResult || [];
      chats.push(...items.filter(chat =>
        !(routesConfig.aiChats || []).includes(chat.id) &&
        (!chat.lastActivity || Date.parse(chat.lastActivity) >= cutoff)
      ));
      const last = items.at(-1);
      if (!last || (last.lastActivity && Date.parse(last.lastActivity) < cutoff) || !chatsResult.hasMore) break;
      const nextCursor = chatsResult.oldestCursor || last.sortKey;
      if (!nextCursor || nextCursor === chatCursor) break;
      chatCursor = nextCursor;
    }
    
    let readCount = 0;
    const findings = [];
    const allTickets = readAllTickets(ticketDir);
    for (const chat of chats) {
      let messages = [];
      let messageCursor;
      for (let page = 0; page < 5; page += 1) {
        const params = { limit: 100 };
        if (messageCursor) Object.assign(params, { cursor: messageCursor, direction: 'before' });
        const messagesResult = await listMessagesFn(chat.id, params);
        const items = messagesResult.items || messagesResult || [];
        messages.push(...items);
        const last = items.at(-1);
        if (!last || (last.timestamp && Date.parse(last.timestamp) < cutoff) || !messagesResult.hasMore) break;
        const nextCursor = messagesResult.oldestCursor || last.sortKey;
        if (!nextCursor || nextCursor === messageCursor) break;
        messageCursor = nextCursor;
      }
      
      // Process messages (filter out empty askText tickets)
      for (const message of messages) {
        if (!message.isSender || !AI_SIGNATURE_RE.test(message.text || '') || (message.timestamp && Date.parse(message.timestamp) < cutoff)) continue;
        readCount += 1;
        const tickets = allTickets.filter(ticket =>
          ticket.chatID === chat.id &&
          String(ticket.askText || '').trim() &&
          String(message.text || '').includes(ticket.askText)
        );
        const result = validateAsk({ text: message.text, chatID: chat.id, tickets, routesConfig, now, env: {}, home, ...(isInternalChat ? { isInternalChat } : {}) });
        if (result.decision === 'block') findings.push({ chat, message, result });
      }
    }
    const daily = path.join(auditDir, `${ymd(now)}.md`);
    for (const item of findings) {
      const id = String(item.message.id || crypto.createHash('sha256').update(`${item.chat.id}\n${item.message.text}`).digest('hex'));
      if (seen.includes(id)) continue;
      const codes = [...new Set(item.result.violations.map(v => v.code))];
      append(daily, `\n## ${item.message.timestamp || now.toISOString()} ${item.chat.title || item.chat.id}\n\n${item.message.text}\n\n違反: ${codes.join('、')}\n`);
      const outbox = path.join(gbReports, 'push-outbox', `${ymd(now)}${hm(now)}-human-ask-${safeId(id).slice(0, 8)}.md`);
      write(outbox, `# human-ask 違反\n\n## 起きたこと\n\n宛先: ${item.chat.title || item.chat.id}\n\n${item.message.text}\n\n## 違反の内容\n\n${formatViolations(item.result)}\n\n## 取り消し文の案\n\n先ほどのお願いは取り消します。こちらで進めますので、対応は不要です。\n\n※この案は送っていません。送るかは金さんの判断です。\n`);
      seen.push(id);
    }
    write(seenFile, JSON.stringify(seen, null, 2) + '\n');
    write(statusFile, `# human-ask audit status\n\n- 最終実行時刻: ${now.toISOString()}\n- 読んだ件数: ${readCount}\n- 違反件数: ${findings.length}\n- カナリア: ${canaryOk ? 'ok' : 'NG'}\n`);
    return { measured: true, readCount, violationCount: findings.length, canaryOk, findings };
  } catch (error) {
    write(statusFile, `# human-ask audit status\n\n- 最終実行時刻: ${now.toISOString()}\n- 計測: 未計測（${error.message}）\n- カナリア: ${canaryOk ? 'ok' : 'NG'}\n`);
    return { measured: false, reason: error.message, canaryOk, findings: [] };
  }
}

export function evaluateJsonl(file) {
  const rows = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const items = rows.filter(row => AI_SIGNATURE_RE.test(row.text || '')).map(row => ({ ...row, ...detectAsks(row.text) }));
  return { items, hard: items.reduce((sum, row) => sum + row.hard.length, 0), soft: items.reduce((sum, row) => sum + row.soft.length, 0) };
}

export async function main(args = process.argv.slice(2), deps = {}) {
  const routesConfig = deps.routesConfig || loadRoutes(value(args, '--config'));
  if (args[0] === 'ticket' && args[1] === 'new') {
    const dir = value(args, '--dir', resolveTicketDir());
    const result = createTicket({ needType: value(args, '--need'), chatID: value(args, '--chat'), recipient: value(args, '--recipient'), askText: value(args, '--ask'), dir, routesConfig });
    console.log(result.file); return 0;
  }
  if (args[0] === 'ticket' && args[1] === 'validate') {
    const file = args[2];
    const ticket = loadTickets([file], path.dirname(file))[0];
    const result = validateAsk({ text: ticket.askText, chatID: ticket.chatID, tickets: [ticket], routesConfig });
    console.log(formatViolations(result)); return result.decision === 'block' ? 1 : 0;
  }
  if (args[0] === 'check') {
    const text = fs.readFileSync(value(args, '--text-file'), 'utf8');
    const ticketDir = value(args, '--dir', resolveTicketDir());
    let tickets = [];
    try { tickets = loadTickets(values(args, '--ticket'), ticketDir); }
    catch (error) { const result = { decision: 'block', asks: detectAsks(text), violations: [{ code: error.code, message: error.message, ticketId: error.ticketId }] }; console.log(args.includes('--json') ? JSON.stringify(result) : formatViolations(result)); return 1; }
    const result = validateAsk({ text, chatID: value(args, '--chat'), tickets, routesConfig });
    console.log(args.includes('--json') ? JSON.stringify(result) : formatViolations(result)); return result.decision === 'block' ? 1 : 0;
  }
  if (args[0] === 'audit') {
    const result = await runAudit({ hours: Number(value(args, '--hours', 24)), gbReports: value(args, '--gb-reports', defaultReportsDir()), routesConfig, ...deps });
    console.log(args.includes('--json') ? JSON.stringify(result) : `読取 ${result.readCount ?? '未計測'} / 違反 ${result.violationCount ?? '未計測'} / カナリア ${result.canaryOk ? 'ok' : 'NG'}`); return 0;
  }
  if (args[0] === 'eval') {
    const result = evaluateJsonl(value(args, '--jsonl'));
    console.log(JSON.stringify(result, null, 2)); return 0;
  }
  console.error('使い方: human-ask-ticket.mjs ticket new|validate / check / audit / eval'); return 1;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
