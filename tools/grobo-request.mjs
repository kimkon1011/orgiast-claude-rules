#!/usr/bin/env node
/**
 * 前田建設の件で代理実行の依頼を取り下げた再発を防ぐ。Claude Code が実行できないと判明した時点で直ちに --send する。
 * node tools/grobo-request.mjs --send --case <案件ID> --body-file <本文> [--from <席>]
 * node tools/grobo-request.mjs --list [--open]
 * node tools/grobo-request.mjs --check-reply <id>
 * node tools/grobo-request.mjs --record-reply <id> --status stopped|done --note "止まった段・理由または完了内容"
 * 秘密は本文にもメモにも含めない。停止を確認したら棚卸しの evidence に grobo-request:<id> を記す。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { readRequest, resolveGroboRequestDir } from './lib/grobo-request-store.mjs';
import { redactAll } from './lib/redact.mjs';
import { scanSecret } from './lib/secret-scan.mjs';

const hour = 60 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest('hex');
const bodyHash = text => digest(text.trim().replace(/\r\n/g, '\n'));
const open = r => ['sent', 'relayed'].includes(r.status);
class RequestError extends Error {}
function requireValue(ok, message) {
  if (!ok) throw new RequestError(message);
}

function sensitive(text, identifier = false) {
  return redactAll(text) !== text || scanSecret({ content: text }).length > 0
    || /(?:token|secret|password|api[_ -]?key|暗証番号|(?:銀行|バンク|振込|取引)(?:の)?(?:キー|暗証|パスコード)|ワンタイムパスワード|認証コード|パスワード|トークン|銀行PIN|\bPIN\b|OTP)["']?\s*(?:[=:：]|は|が|\s)\s*["']?[a-z0-9+/_-]+/i.test(text)
    || (!identifier && /^\s*\d{4,8}\s*$/.test(text));
}

function records(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(name => /^[\w-]+\.json$/.test(name))
    .map(name => readRequest(name.slice(0, -5), dir));
}

function save(dir, record) {
  const tmp = path.join(dir, randomUUID() + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  fs.renameSync(tmp, path.join(dir, record.id + '.json'));
  return record;
}

async function* pages(fetchPage) {
  const seen = new Set();
  let cursor;
  do {
    const page = await fetchPage({ limit: 200, ...(cursor && { cursor, direction: 'before' }) });
    requireValue(Array.isArray(page?.items), 'Beeper の一覧を確認できません');
    yield page.items;
    if (!page.hasMore) return;
    cursor = page.oldestCursor;
    requireValue(cursor && !seen.has(cursor), 'Beeper の一覧が不完全です');
    seen.add(cursor);
  } while (cursor);
}

async function resolveChat(api, configured) {
  if (configured) return configured;
  const ids = new Set();
  for await (const chats of pages(opts => api.listChats(opts))) {
    for (const chat of chats) {
      if ([chat.network, chat.accountID].includes('Grok Bot')) {
        const id = chat.id || chat.chatID;
        requireValue(id, 'Grok Bot のチャットIDが不明です');
        ids.add(id);
      }
    }
  }
  requireValue(ids.size === 1, 'Grok Bot のチャットを1件に特定できないため送信しません');
  return [...ids][0];
}

async function preflight(chatID, file) {
  const { main } = await import('./pre-send-reply-check.mjs');
  const code = await main(['--channel', 'beeper', '--chat', chatID, '--text-file', file, '--write-pass'],
    { stdout() {}, stderr() {} });
  requireValue(code === 0, '送信前照合で停止。pre-send-reply-check.mjs で照合してください');
}

async function relay(record, text, { spawn, dir, seat }) {
  const { isFleetHub, resolveFleetLabel } = await import('./fleet-mail.mjs');
  const label = seat ?? (process.env.REPORTER_LABEL || resolveFleetLabel(os.homedir()));
  // --from は依頼元の表示用。実行席の判定には使わない。
  if (!isFleetHub(label, process.env)) {
    const jst = new Date(Date.parse(record.createdAt) + 9 * hour).toISOString();
    const stamp = jst.slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    const stem = `order-fuwa-from-${record.from}-${stamp}-grobo-${record.case}`;
    let relayFile = stem + '.md';
    const body = 'ふわへ：次の本文をグロボ本体（Grok Bot チャット）へそのまま送り、送った時刻とグロボの返答（できた／止まった段）を、このファイルの末尾に `送信: <ISO時刻>` `返答: <done|stopped> <内容>` の形で書いてください。送る前に Grok Bot チャットの直近を見て、同じ依頼が届いていれば送らないでください。送信前照合と承認のルールを守ってください。\n\n---\n\n' + text + '\n';
    const write = name => fs.writeFileSync(path.join(path.dirname(dir), name), body, { flag: 'wx', mode: 0o600 });
    try { write(relayFile); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // 同じ分に同一案件の別依頼が来ても先の依頼・返答を上書きしない。
      relayFile = stem + '-' + record.id + '.md';
      write(relayFile);
    }
    return { ...record, route: 'fuwa-file', relayFile, status: 'relayed', relayLines: body.split('\n').length - 1 };
  }
  const file = path.join(os.tmpdir(), record.id + '.txt');
  const body = '次の本文を Grok Bot チャットへ送り、messageID と返答を gb-reports/grobo-requests/' + record.id + '.json に書く\n'
    + '000 のローカル Beeper で宛先を一意に特定し、送信前照合・承認・重複確認を行う。既存の記録に chatID も追記し、秘密は残さない。\n\n' + text;
  requireValue(body.length <= 20000, '代理送信の本文が長すぎます');
  fs.writeFileSync(file, body, { flag: 'wx', mode: 0o600 });
  try {
    const result = spawn(process.execPath, [
      fileURLToPath(new URL('./fleet-mail.mjs', import.meta.url)), '--send', '--to', 'kim-PC',
      '--kind', 'prompt', '--priority', 'urgent', '--kim-pc-only-resource', 'Beeper 中継不通のため000のローカル Beeper が必要',
      '--why', '[作業依頼] グロボ依頼の代理送信 ' + record.case, '--body-file', file,
    ], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
    const id = /^送信済み:\s*(mail-[\w-]+)\s*$/m.exec(result.stdout)?.[1];
    requireValue(result.status === 0 && id, 'fleet-mail で代理送信の受付を確認できません');
    return { ...record, route: 'fleet-mail', fleetMailId: id, status: 'relayed' };
  } finally {
    fs.unlinkSync(file);
  }
}

async function send(opts, deps) {
  const { dir, api, config, now, check } = deps;
  const from = opts.from ?? process.env.REPORTER_LABEL ?? process.env.COMPUTERNAME ?? os.hostname();
  requireValue(/^[\w-]+$/.test(opts.case || '') && opts['body-file'] && /^[\w.-]+$/.test(from),
    '--case <案件ID> --body-file <本文> [--from <席>] が必要です');
  const file = opts['body-file'];
  const text = fs.readFileSync(file, 'utf8');
  requireValue(text.trim() && !sensitive(text) && !sensitive(opts.case, true) && !sensitive(from, true),
    '空の本文や秘密を含む依頼は送信できません');
  const record = { id: randomUUID(), case: opts.case, from, createdAt: new Date(now).toISOString(),
    bodyHash: bodyHash(text), chatID: null, reply: null };
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, digest(record.case + '\n' + record.bodyHash) + '.lock');
  if (fs.existsSync(lock) && now - fs.statSync(lock).mtimeMs >= hour) fs.unlinkSync(lock);
  try { fs.writeFileSync(lock, record.id, { flag: 'wx' }); }
  catch { throw new RequestError('同じ依頼が送信中または送達未確認です'); }

  // 送信済みで記録だけ失敗した場合も、次回の二重送信を防ぐ。
  let uncertain = false;
  try {
    const duplicate = records(dir).find(r => r.case === record.case && r.bodyHash === record.bodyHash
      && now - Date.parse(r.createdAt) < hour);
    if (duplicate) return { ...duplicate, duplicate: true };

    let result;
    try {
      record.chatID = await resolveChat(api, config.groboChat.trim());
      await check(record.chatID, file);
    } catch (error) {
      if (!offline(error) && !(error.code === 'BEEPER_ERROR' && (!error.status || error.status >= 500))) throw error;
      result = await relay(record, text, deps);
    }
    if (!result) {
      let receipt;
      try {
        receipt = await api.sendMessage(record.chatID, text);
      } catch (error) {
        if (offline(error)) result = await relay(record, text, deps);
        else if ((error.code === 'BEEPER_ERROR' && (!error.status || error.status >= 500)) || error instanceof SyntaxError) {
          uncertain = true;
          const history = await api.listMessages(record.chatID, { limit: 50 });
          receipt = history.items.find(m => m.isSender === true && m.text === text
            && new Date(m.timestamp).getTime() >= now && (!m.chatID || m.chatID === record.chatID));
        } else throw error;
      }
      if (!result) {
        uncertain = true;
        const messageID = receipt?.messageID || receipt?.pendingMessageID || receipt?.id;
        requireValue(messageID, 'Beeper の送達未確認。重複を避けるため代理送信を保留しました');
        result = { ...record, route: 'beeper', messageID, status: 'sent' };
      }
    }
    uncertain = true;
    save(dir, result);
    uncertain = false;
    return result;
  } finally {
    if (!uncertain) fs.unlinkSync(lock);
  }
}

function offline(error) {
  return ['BEEPER_DOWN', 'BEEPER_UNAUTHORIZED', 'ECONNREFUSED', 'ENOTFOUND', 'ENETUNREACH'].includes(error.code);
}

async function checkReply(record, api, dir) {
  if (open(record) && record.route === 'fuwa-file') {
    requireValue(/^order-fuwa-from-[\w.-]+\.md$/.test(record.relayFile), '不正な中継ファイル名');
    const lines = fs.readFileSync(path.join(path.dirname(dir), record.relayFile), 'utf8').split(/\r?\n/);
    // 本文中の書式例を返答として扱わない。
    for (const line of lines.slice(record.relayLines).reverse()) {
      const match = /^返答:\s*(done|stopped)\s+(.+)$/.exec(line.trim());
      if (!match) continue;
      const current = readRequest(record.id, dir);
      if (!open(current)) return current;
      const note = sensitive(match[2]) ? '[非表示]' : match[2];
      return save(dir, { ...current, status: match[1], reply: { note } });
    }
    return record;
  }
  if (!open(record) || !record.chatID || !record.messageID) return record;
  const messages = [];
  for await (const items of pages(opts => api.listMessages(record.chatID, opts))) {
    messages.push(...items.filter(m => !m.chatID || m.chatID === record.chatID));
    if (items.some(m => new Date(m.timestamp).getTime() <= Date.parse(record.createdAt))) break;
  }
  const timestamp = m => new Date(m.timestamp).getTime();
  const id = m => m.id || m.messageID;
  const sorted = messages.sort((a, b) => timestamp(a) - timestamp(b));
  const sent = sorted.find(m => m.isSender && id(m) === record.messageID)
    ?? sorted.find(m => m.isSender && timestamp(m) >= Date.parse(record.createdAt) && m.text && bodyHash(m.text) === record.bodyHash);
  const after = Math.max(sent ? timestamp(sent) : 0, Date.parse(record.createdAt));
  // 同じチャットで別の依頼を送った後は、返信先が明示されたものだけを採用。
  let intervening = false;
  for (const m of sorted) {
    if (!(timestamp(m) > after)) continue;
    if (m.isSender) { intervening = true; continue; }
    if (m.isSender !== false || !m.text?.trim() || !id(m)) continue;
    const target = m.replyToMessageID || m.linkedMessageID;
    if (target ? target !== record.messageID && target !== sent?.id : intervening) continue;
    const current = readRequest(record.id, dir);
    if (!open(current)) return current;
    const text = sensitive(m.text) ? '[非表示]' : Array.from(m.text).slice(0, 200).join('');
    return save(dir, { ...current, status: 'replied', reply: { text, messageID: id(m) } });
  }
  return record;
}

export async function main(args, deps = {}) {
  const flag = { type: 'boolean' }, value = { type: 'string' };
  const { values: opts } = parseArgs({ args, options: {
    send: flag, case: value, 'body-file': value, from: value, list: flag, open: flag,
    'check-reply': value, 'record-reply': value, status: value, note: value,
  } });
  const dir = deps.dir ?? resolveGroboRequestDir();
  requireValue([opts.send, opts.list, opts['check-reply'], opts['record-reply']].filter(Boolean).length === 1,
    '--send / --list / --check-reply / --record-reply を1つ指定してください');
  requireValue(!opts.open || opts.list, '--open は --list と一緒に指定してください');
  if (opts.list) return records(dir).filter(r => !opts.open || open(r));
  if (opts['record-reply']) {
    const record = readRequest(opts['record-reply'], dir);
    requireValue(['done', 'stopped'].includes(opts.status) && opts.note?.trim() && !sensitive(opts.note),
      '--status done|stopped と秘密を含まない --note が必要です');
    return save(dir, { ...record, status: opts.status, reply: { ...record.reply, note: opts.note } });
  }
  const api = deps.api ?? await import('./beeper-api.mjs');
  if (opts['check-reply']) return checkReply(readRequest(opts['check-reply'], dir), api, dir);
  const config = deps.config ?? JSON.parse(fs.readFileSync(new URL('../config/grobo-request.json', import.meta.url), 'utf8'));
  return send(opts, { dir, api, config, seat: deps.seat, now: deps.now ?? Date.now(), spawn: deps.spawn ?? spawnSync, check: deps.check ?? preflight });
}

if (isEntry(import.meta.url)) {
  main(process.argv.slice(2)).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error instanceof RequestError ? error.message : 'グロボ依頼の処理に失敗しました。引数・記録・通信・送信前照合を確認してください');
    process.exitCode = 1;
  });
}
