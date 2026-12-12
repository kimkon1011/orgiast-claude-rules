#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

const STATUS = [
  /どうなった(?!ら)/, /どうなって(?:る|ます)/, /進捗(?:は|どう|[？?])/, /進んでる[？?]?/,
  /終わった[？?]?/, /発注完了[？?]?/, /完了した[？?]?/, /間に合う(?:の|[？?])/, /まだ[？?]/,
  /状況(?:は|[？?])/, /返事(?:は|[？?])/, /で[、,]?どうするの/,
];
const COMPLAINT = [/放置/, /先延ばし/, /(?:すすめて|進めて)ない/, /検証したの/, /事故を起こさせたい/];
const WORK_REQUEST = /(?:どうなったら|どうなっているか).{0,40}(?:作って|調べて|まとめて|確認して)/s;
const NOUN_USE = /進捗(?:シート|表|報告を自動化)/;

function withoutCode(text) {
  return String(text).replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
}

export function classifyAsk(text) {
  const value = withoutCode(text);
  const compact = value.replace(/\s/g, '');
  if (compact.length > 200 || /^(?:あなたは|【共通ルール|【重要】|グロボからの依頼|Caveat:|<)/.test(value.trimStart())) return null;
  if (WORK_REQUEST.test(value) || NOUN_USE.test(value)) return null;
  if (COMPLAINT.some(pattern => pattern.test(value))) return 'complaint';
  const statusValue = value.replace(/(?:終わった|完了した|進んでる|発注完了|進捗)(?![^？?]{0,5}[？?])/g, ' ');
  if (STATUS.some(pattern => pattern.test(statusValue))) return 'status_ask';
  return null;
}

function argsOf(argv) {
  const args = { text: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--json') args.json = true;
    else if (key === '--text') args.text.push(argv[++i]);
    else if (key.startsWith('--')) args[key.slice(2)] = argv[++i];
  }
  return args;
}

function parseRelative(value, base) {
  const match = String(value || '').match(/^(\d+)(h|d)$/);
  if (match) return new Date(base.getTime() - Number(match[1]) * (match[2] === 'h' ? 3_600_000 : 86_400_000));
  return value ? new Date(value) : null;
}

async function walk(directory, since = null) {
  const result = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true }).catch(() => [])) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await walk(target, since));
    else if (entry.name.endsWith('.jsonl') && (!since || (await fs.stat(target)).mtime >= since)) result.push(target);
  }
  return result;
}

function extractUserText(record) {
  if (record.type !== 'user' || record.isMeta === true || record.isSidechain === true) return null;
  const message = record.message ?? record;
  const content = message.content ?? record.content;
  if (Array.isArray(content)) {
    const parts = content.filter(part => part?.type === 'text' || typeof part === 'string').map(part => typeof part === 'string' ? part : part.text);
    return parts.join('\n') || null;
  }
  return typeof content === 'string' ? content : typeof record.text === 'string' ? record.text : null;
}

function excluded(text) {
  return /<system-reminder>|<command-name>|<local-command|<task-notification>|指示ID:|<pasted_content/i.test(text) || text.startsWith('[SYSTEM NOTIFICATION');
}

async function readJsonl(file) {
  const messages = [];
  const lines = (await fs.readFile(file, 'utf8')).split(/\r?\n/).filter(Boolean);
  for (const line of lines) {
    try {
      const record = JSON.parse(line), text = extractUserText(record);
      if (!text || excluded(text)) continue;
      const timestamp = record.timestamp ?? record.createdAt ?? record.at;
      if (!timestamp) continue;
      messages.push({ at: new Date(timestamp), session: record.sessionId || file, text });
    } catch { /* Ignore malformed transcript lines. */ }
  }
  return messages;
}

function parseLocalTime(value, fallbackDate) {
  const full = value.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/);
  const short = value.match(/^(\d{2}:\d{2})$/);
  const source = full ? `${full[1]}T${full[2]}:00+09:00` : short ? `${fallbackDate}T${short[1]}:00+09:00` : value;
  return new Date(source);
}

async function readText(file, speaker) {
  const messages = [], fallbackDate = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
  for (const line of (await fs.readFile(file, 'utf8')).split(/\r?\n/)) {
    const match = line.match(/^(?:(\d{4}-\d{2}-\d{2}) )?(\d{2}:\d{2})\s+([^:：]+)[:：]\s*(.*)$/);
    if (!match || (speaker && match[3].trim() !== speaker)) continue;
    messages.push({ at: parseLocalTime(`${match[1] ? `${match[1]} ` : ''}${match[2]}`, fallbackDate), session: file, text: match[4] });
  }
  return messages;
}

export function summarize(messages, since, until) {
  const selected = messages.filter(message => message.at >= since && message.at <= until).sort((a, b) => a.at - b.at);
  const samples = [];
  for (const message of selected) {
    const kind = classifyAsk(message.text);
    if (kind) samples.push({ at: message.at.toISOString(), session: message.session, kind, text: message.text.slice(0, 80) });
  }
  let episodes = 0, previous = null;
  for (const sample of samples) {
    const current = new Date(sample.at).getTime();
    if (!previous || previous.session !== sample.session || current - previous.at > 15 * 60_000) episodes += 1;
    previous = { session: sample.session, at: current };
  }
  const byDay = {};
  for (const sample of samples) {
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date(sample.at));
    byDay[day] = (byDay[day] || 0) + 1;
  }
  return { since: since.toISOString(), until: until.toISOString(), messages: selected.length, asks: samples.length, complaints: samples.filter(sample => sample.kind === 'complaint').length, episodes, byDay, samples };
}

async function main(argv = process.argv.slice(2)) {
  const args = argsOf(argv), until = args.until ? new Date(args.until) : new Date(), since = parseRelative(args.since || '24h', until);
  const files = args.transcripts ? await walk(path.resolve(args.transcripts), since) : args.text.length ? [] : await walk(path.join(os.homedir(), '.claude', 'projects'), since);
  const messages = [];
  for (const file of files) messages.push(...await readJsonl(file));
  for (const file of args.text) messages.push(...await readText(path.resolve(file), args.speaker));
  const result = summarize(messages, since, until);
  if (args['append-metrics']) {
    const metric = { at: new Date().toISOString(), pc: process.env.ORGIAST_PC || os.hostname().match(/^\d{3}/)?.[0] || os.hostname(), since: result.since, until: result.until, asks: result.asks, complaints: result.complaints, episodes: result.episodes };
    await fs.appendFile(path.resolve(args['append-metrics']), `${JSON.stringify(metric)}\n`, 'utf8');
  }
  if (args.json) console.log(JSON.stringify(result));
  else console.log(`messages=${result.messages} asks=${result.asks} complaints=${result.complaints} episodes=${result.episodes}`);
}

if (isEntry(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
