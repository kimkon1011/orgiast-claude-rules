#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { searchMessages, listMessages, sendMessage } from './beeper-api.mjs';
import { searchGmail } from './gmail-search.mjs';
import { isOtpAsk, askHints, extractOtp, pickOtp, buildReply, maskCode, alreadyAnswered, activeScopedApproval } from './lib/otp-relay.mjs';
import { checkPreSendReply, normalizeHistory, assertReplyCheck } from './lib/pre-send-reply-check.mjs';
import { checkFirstSentenceAnswer } from './lib/first-sentence-answer.mjs';
import { judge } from './unverified-claim-check.mjs';
import { writePreSendPass } from './lib/pre-send-marker.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.dirname(scriptDir);
const defaultConfigPath = path.join(repoDir, 'config', 'otp-relay.json');
const arrayOf = value => Array.isArray(value) ? value : value?.messages || value?.items || value?.data || [];
const messageText = message => message?.text || message?.content?.text || message?.body || '';
const messageTime = message => new Date(message?.timestamp || message?.date || message?.createdAt).getTime();
const safeError = error => String(error?.message || error || 'unknown error');
const readJson = (io, file, fallback) => { try { return JSON.parse(io.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; } };
const ensureDir = (io, dir) => io.mkdirSync(dir, { recursive: true });

function normalizeMessage(message) {
  return {
    ...message,
    id: String(message.id || message.messageID || message.eventID || ''),
    chatID: String(message.chatID || message.chatId || message.roomID || ''),
    senderName: String(message.senderName || message.sender?.name || message.sender?.displayName || ''),
    senderID: String(message.senderID || message.senderId || message.sender?.id || ''),
    timestamp: message.timestamp || message.date || message.createdAt,
    text: messageText(message),
  };
}

function cleanRecord(record) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

function writeRecord(io, gbReports, now, record) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const dir = path.join(gbReports, 'otp-relay');
  ensureDir(io, dir);
  io.appendFileSync(path.join(dir, `${day}.jsonl`), `${JSON.stringify(cleanRecord(record))}\n`, 'utf8');
}

export async function runTick(deps = {}) {
  const io = deps.fs || fs;
  const now = new Date(deps.now || new Date());
  const home = deps.home || process.env.ORGIAST_HOME || os.homedir();
  const gbReports = deps.gbReports || path.join(home, 'gb-reports');
  const config = deps.config || readJson(io, deps.configPath || defaultConfigPath, null);
  if (!config) throw Object.assign(new Error('config を読めません'), { inputError: true });
  const stateFile = deps.stateFile || path.join(home, '.claude', 'otp-relay', 'state.json');
  const approvalFile = deps.approvalFile || path.join(home, '.claude', 'kim-ai-handoff-approvals.json');
  const state = readJson(io, stateFile, { asks: {} });
  state.asks ||= {};
  const approvals = deps.approvals || readJson(io, approvalFile, []);
  const search = deps.searchMessages || searchMessages;
  const list = deps.listMessages || listMessages;
  const send = deps.sendMessage || sendMessage;
  const prepareSend = deps.prepareSend || (async ({ chatID, reply, messages }) => {
    const history = normalizeHistory(messages, { chatID });
    const result = checkPreSendReply({ draft: reply, messages: history, now });
    const claim = judge(reply);
    if (claim.verdict === 'rejected') {
      result.ok = false;
      result.findings = [...(result.findings || []), ...claim.reasons.map(reason => ({ code: 'UNVERIFIED_CLAIM', sentence: reason, fix: claim.note }))];
    }
    const first = checkFirstSentenceAnswer({ draft: reply, messages: history, targetChatID: chatID });
    if (!first.ok) { result.ok = false; result.findings = [...(result.findings || []), ...first.findings]; }
    assertReplyCheck(result);
    writePreSendPass({ chatID, text: reply, home, now });
  });
  const gmail = deps.gmailSearch || (async (mailbox, options) => {
    const query = `after:${options.after} {code コード 認証 確認 verification OTP ワンタイム パスワード セキュリティ}`;
    return (await searchGmail({ user: mailbox, query, max: 30, withBody: true })).messages;
  });
  const env = deps.env || process.env;
  const dryRun = Boolean(deps.dryRun);
  const discovered = new Map();

  try {
    for (const term of config.askSearchTerms) {
      const result = await search(term, { limit: 20 });
      for (const raw of arrayOf(result)) {
        const message = normalizeMessage(raw);
        const timestamp = messageTime(message);
        if (config.aiSenderNames.includes(message.senderName) && timestamp >= now.getTime() - config.lookbackMinutes * 60_000 && timestamp <= now.getTime() && isOtpAsk(message.text)) discovered.set(message.id, message);
      }
    }
  } catch (error) {
    const record = { at: now.toISOString(), askId: null, chatID: null, askAt: null, decision: 'error', latencySec: null, routes: [{ id: 'beeper', status: 'error', error: safeError(error) }] };
    writeRecord(io, gbReports, now, record);
    return [record];
  }

  const results = [];
  for (const ask of [...discovered.values()].sort((a, b) => messageTime(a) - messageTime(b))) {
    const previous = state.asks[ask.id];
    if (previous && previous.status !== 'pending') continue;
    const askAt = new Date(ask.timestamp);
    const deadline = askAt.getTime() + config.pendingRetryMinutes * 60_000;
    const routes = [];
    let decision = 'pending', selected = null, reply;
    try {
      const chatMessages = arrayOf(await list(ask.chatID, { limit: 30 })).map(normalizeMessage);
      const after = chatMessages.filter(message => messageTime(message) > askAt.getTime() && messageTime(message) <= now.getTime());
      if (alreadyAnswered(after, config.kimSenderIDs) || after.some(message => config.aiSenderNames.includes(message.senderName) && /(?:受け取り|受け取った|入力しました|入力画面へ渡し)/.test(message.text))) {
        decision = 'answered_by_kim';
      } else {
        const extracted = [];
        for (const mailbox of config.mailboxes) {
          try {
            const mails = arrayOf(await gmail(mailbox, { after: Math.floor((askAt.getTime() - config.lookbackMinutes * 60_000) / 1000), now }));
            let mailboxFound = 0;
            for (const mail of mails) {
              const receivedAt = new Date(Number(mail.internalDate) || mail.internalDate).getTime();
              if (!Number.isFinite(receivedAt) || receivedAt > now.getTime()) continue;
              const otp = extractOtp(mail, config.senders, { allowUnknownSenders: config.allowUnknownSenders });
              if (otp) { extracted.push(otp); mailboxFound++; }
            }
            routes.push({ id: mailbox, status: mailboxFound ? 'found' : 'not_found' });
          } catch (error) {
            routes.push({ id: mailbox, status: 'error', error: safeError(error) });
          }
        }
        selected = pickOtp(extracted, { askAt, now, hints: askHints(ask.text, config.senders), lookbackMinutes: config.lookbackMinutes });
        if (selected) {
          const sender = config.senders.find(item => item.id === selected.senderId);
          reply = buildReply({ code: selected.code, senderLabel: sender?.label || 'メール', receivedAt: selected.receivedAt });
          const approved = activeScopedApproval(approvals, config.approvalScope, now);
          if (approved && env.OTP_RELAY !== 'off' && !dryRun) {
            await prepareSend({ chatID: ask.chatID, reply, messages: chatMessages });
            await send(ask.chatID, reply, { replyToMessageID: ask.id }, { env: { ...env, ORGIAST_HOME: home } });
            decision = 'sent';
          } else decision = 'would_send';
        } else if (routes.some(route => route.status === 'error')) decision = 'error';
        else if (now.getTime() >= deadline) decision = 'not_found';
      }
    } catch (error) {
      routes.push({ id: 'beeper', status: 'error', error: safeError(error) });
      decision = 'error';
    }
    const record = cleanRecord({
      at: now.toISOString(), askId: ask.id, chatID: ask.chatID, askAt: askAt.toISOString(), decision,
      senderId: selected?.senderId, receivedAt: selected?.receivedAt, codeMasked: selected ? maskCode(selected.code) : undefined,
      latencySec: Math.max(0, Math.round((now.getTime() - askAt.getTime()) / 1000)), routes,
    });
    writeRecord(io, gbReports, now, record);
    state.asks[ask.id] = { status: decision, updatedAt: now.toISOString(), askAt: askAt.toISOString(), ...(selected ? { senderId: selected.senderId, receivedAt: selected.receivedAt, codeMasked: maskCode(selected.code) } : {}) };
    results.push(deps.includeReply ? { ...record, reply } : record);
  }
  ensureDir(io, path.dirname(stateFile));
  io.writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return results;
}

export async function runReplay(input, { config, env = process.env } = {}) {
  const now = new Date(input.now);
  const asks = input.messages.map(normalizeMessage).filter(message => config.aiSenderNames.includes(message.senderName) && isOtpAsk(message.text));
  const results = [];
  for (const ask of asks) {
    const after = input.messages.map(normalizeMessage).filter(message => message.chatID === ask.chatID && messageTime(message) > messageTime(ask));
    if (alreadyAnswered(after, config.kimSenderIDs) || after.some(message => config.aiSenderNames.includes(message.senderName) && /(?:受け取り|受け取った|入力しました|入力画面へ渡し)/.test(message.text))) {
      results.push({ askId: ask.id, decision: 'answered_by_kim', routes: [] }); continue;
    }
    const extracted = input.mails.flatMap(mail => { const otp = extractOtp(mail, config.senders, { allowUnknownSenders: config.allowUnknownSenders }); return otp ? [otp] : []; });
    const routes = config.mailboxes.map(mailbox => ({ id: mailbox, status: input.mails.some(mail => (!mail.mailbox || mail.mailbox === mailbox) && extractOtp(mail, config.senders, { allowUnknownSenders: config.allowUnknownSenders })) ? 'found' : 'not_found' }));
    const selected = pickOtp(extracted, { askAt: ask.timestamp, now, hints: askHints(ask.text, config.senders), lookbackMinutes: config.lookbackMinutes });
    if (!selected) {
      results.push({ askId: ask.id, decision: now.getTime() >= messageTime(ask) + config.pendingRetryMinutes * 60_000 ? 'not_found' : 'pending', routes }); continue;
    }
    const sender = config.senders.find(item => item.id === selected.senderId);
    const reply = buildReply({ code: selected.code, senderLabel: sender?.label || 'メール', receivedAt: selected.receivedAt });
    const canSend = activeScopedApproval(input.approvals || [], config.approvalScope, now) && env.OTP_RELAY !== 'off';
    results.push({ askId: ask.id, decision: canSend ? 'sent' : 'would_send', senderId: selected.senderId, receivedAt: selected.receivedAt, codeMasked: maskCode(selected.code), reply, routes });
  }
  return results.length === 1 ? results[0] : results;
}

function parseArgs(argv) {
  const command = argv[0] && !argv[0].startsWith('--') ? argv.shift() : 'tick';
  const options = { command };
  const values = new Set(['--file', '--ask', '--at', '--home', '--gb-reports', '--config', '--now']);
  while (argv.length) {
    const flag = argv.shift();
    if (flag === '--dry-run') options.dryRun = true;
    else if (values.has(flag) && argv.length) options[flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv.shift();
    else throw Object.assign(new Error(`不明または値なしの引数: ${flag}`), { inputError: true });
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const configPath = options.config ? path.resolve(options.config) : defaultConfigPath;
  let config;
  try { config = JSON.parse(fs.readFileSync(configPath, 'utf8')); }
  catch (error) { throw Object.assign(new Error(`config を読めません: ${error.message}`), { inputError: true }); }
  if (options.now && !Number.isFinite(Date.parse(options.now))) throw Object.assign(new Error('--now は有効な ISO 日時が必要です'), { inputError: true });
  if (options.command === 'replay') {
    if (!options.file) throw Object.assign(new Error('replay には --file が必要です'), { inputError: true });
    let input;
    try { input = JSON.parse(fs.readFileSync(options.file, 'utf8')); }
    catch (error) { throw Object.assign(new Error(`replay 入力を読めません: ${error.message}`), { inputError: true }); }
    if (!input.now || !Array.isArray(input.messages) || !Array.isArray(input.mails)) throw Object.assign(new Error('replay 入力には now, messages[], mails[] が必要です'), { inputError: true });
    console.log(JSON.stringify(await runReplay(input, { config }), null, 2));
    return;
  }
  if (options.command === 'probe') {
    if (!options.ask || !options.at || !Number.isFinite(Date.parse(options.at))) throw Object.assign(new Error('probe には --ask と有効な --at が必要です'), { inputError: true });
    const now = new Date(options.now || new Date());
    const found = [];
    for (const mailbox of config.mailboxes) {
      const query = `after:${Math.floor((Date.parse(options.at) - config.lookbackMinutes * 60_000) / 1000)} {code コード 認証 確認 verification OTP ワンタイム パスワード セキュリティ}`;
      const result = await searchGmail({ user: mailbox, query, max: 30, withBody: true });
      for (const mail of result.messages) { const otp = extractOtp(mail, config.senders, { allowUnknownSenders: config.allowUnknownSenders }); if (otp) found.push(otp); }
    }
    const selected = pickOtp(found, { askAt: options.at, now, hints: askHints(options.ask, config.senders), lookbackMinutes: config.lookbackMinutes });
    console.log(selected ? `probe: found ${selected.senderId} ${maskCode(selected.code)} ${selected.receivedAt}` : 'probe: not found');
    return;
  }
  if (options.command !== 'tick') throw Object.assign(new Error(`不明なサブコマンド: ${options.command}`), { inputError: true });
  const results = await runTick({ config, configPath, home: options.home, gbReports: options.gbReports, dryRun: options.dryRun, now: options.now });
  console.log(results.length ? results.map(item => `${item.decision} ask=${item.askId || '-'} code=${item.codeMasked || '-'}`).join('; ') : 'no matching asks');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(error => { console.error(safeError(error)); process.exitCode = error.inputError ? 2 : 0; });
}
