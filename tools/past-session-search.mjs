#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { isEntry } from './is-entry.mjs';

const LOCATIONS = [
  ['projects', path.join('.claude', 'projects')],
  ['projects-archive', path.join('.claude', 'projects-archive')],
  ['_deleted-backup', path.join('.claude', 'projects', '_deleted-backup')],
];

export function parseArgs(argv) {
  const options = { terms: [], all: false, json: false, exclude: '' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') options.all = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--exclude') options.exclude = argv[++i] || '';
    else if (arg.startsWith('--')) throw new Error(`unknown option: ${arg}`);
    else options.terms.push(arg);
  }
  if (!options.terms.length) throw new Error('usage: node tools/past-session-search.mjs <語1> [<語2> ...] [--all] [--exclude <sessionId>] [--json]');
  return options;
}

async function *walkJsonl(root, { skip = new Set() } = {}) {
  let entries;
  try { entries = await fs.promises.readdir(root, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory() && !skip.has(path.resolve(file).toLowerCase())) yield *walkJsonl(file, { skip });
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) yield file;
  }
}

function textContent(value) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value.filter(block => block?.type === 'text').map(block => block.text || '').join(' ');
}

function userText(record) {
  if (record?.type !== 'user' || record.isMeta || record.isSidechain) return '';
  return textContent(record.message?.content).replace(/\s+/g, ' ').trim();
}

function excerpt(line, terms) {
  const lower = line.toLowerCase();
  const indexes = terms.map(term => lower.indexOf(term.toLowerCase())).filter(index => index >= 0);
  const center = indexes.length ? Math.min(...indexes) : 0;
  const start = Math.max(0, center - 80);
  return `${start ? '…' : ''}${line.slice(start, center + Math.max(...terms.map(term => term.length), 1) + 80)}${center + 80 < line.length ? '…' : ''}`.replace(/\s+/g, ' ');
}

async function inspectFile(file, location, options) {
  const sessionFromName = path.basename(file, '.jsonl');
  const found = new Set(), snippets = [];
  let sessionId = sessionFromName, aiTitle = '', customTitle = '', firstUser = '', firstTimestamp = '', lastTimestamp = '';
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of lines) {
    const lower = line.toLowerCase();
    const hits = options.terms.filter(term => lower.includes(term.toLowerCase()));
    const searchHit = options.all ? hits.length > 0 : hits.length === options.terms.length;
    for (const hit of hits) found.add(hit);
    if (searchHit && snippets.length < 2) snippets.push(excerpt(line, hits.length ? hits : options.terms));

    const timestamp = line.match(/"timestamp"\s*:\s*"([^"]+)"/)?.[1];
    if (timestamp) { if (!firstTimestamp || timestamp < firstTimestamp) firstTimestamp = timestamp; if (!lastTimestamp || timestamp > lastTimestamp) lastTimestamp = timestamp; }
    if (!searchHit && !/"(?:sessionId|aiTitle|customTitle|type|message)"/.test(line)) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    sessionId = record.sessionId || sessionId;
    if (record.type === 'ai-title' && record.aiTitle) aiTitle = record.aiTitle;
    if ((record.type === 'custom-title' || record.customTitle) && (record.customTitle || record.title)) customTitle = record.customTitle || record.title;
    if (!firstUser) firstUser = userText(record);
  }
  const matched = options.all ? options.terms.every(term => found.has(term)) : snippets.length > 0;
  if (!matched) return null;
  return {
    sessionId,
    location,
    childAgent: file.split(path.sep).some(part => part.toLowerCase() === 'subagents'),
    title: customTitle || aiTitle || firstUser.slice(0, 60) || '(題名なし)',
    firstTimestamp: firstTimestamp || null,
    lastTimestamp: lastTimestamp || null,
    snippets,
    file,
  };
}

export async function searchSessions(options, { home = process.env.ORGIAST_HOME || os.homedir() } = {}) {
  const counts = Object.fromEntries(LOCATIONS.map(([name]) => [name, 0]));
  const matches = [], excluded = new Set(), seenFiles = new Set();
  const candidates = [];
  const deletedRoot = path.resolve(home, '.claude', 'projects', '_deleted-backup').toLowerCase();
  for (const [location, relative] of LOCATIONS) {
    const skip = location === 'projects' ? new Set([deletedRoot]) : new Set();
    for await (const file of walkJsonl(path.join(home, relative), { skip })) {
      const resolved = path.resolve(file).toLowerCase();
      if (seenFiles.has(resolved)) continue;
      seenFiles.add(resolved); counts[location]++;
      const nameId = path.basename(file, '.jsonl');
      if (options.exclude && nameId === options.exclude) { excluded.add(nameId); continue; }
      candidates.push({ file, location });
    }
  }
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, candidates.length) }, async () => {
    while (next < candidates.length) {
      const { file, location } = candidates[next++];
      const match = await inspectFile(file, location, options);
      if (!match) continue;
      if (options.exclude && match.sessionId === options.exclude) excluded.add(match.sessionId);
      else matches.push(match);
    }
  }));
  matches.sort((a, b) => String(b.lastTimestamp || '').localeCompare(String(a.lastTimestamp || '')));
  return { terms: options.terms, mode: options.all ? 'file' : 'line', matches, scope: { ...counts, total: Object.values(counts).reduce((a, b) => a + b, 0) }, excluded: excluded.size };
}

export function formatResult(result) {
  const lines = [];
  for (const match of result.matches) {
    lines.push(`sessionId: ${match.sessionId}`);
    lines.push(`置き場所: ${match.location}${match.childAgent ? '（子エージェント）' : ''}`);
    lines.push(`題名: ${match.title}`);
    lines.push(`期間: ${match.firstTimestamp || '不明'} ～ ${match.lastTimestamp || '不明'}`);
    match.snippets.forEach((snippet, index) => lines.push(`抜粋${index + 1}: ${snippet}`));
    lines.push('');
  }
  if (!result.matches.length) lines.push('一致した会話: 0件', '');
  lines.push('検索範囲');
  lines.push(`- projects: ${result.scope.projects}ファイル`);
  lines.push(`- projects-archive: ${result.scope['projects-archive']}ファイル`);
  lines.push(`- _deleted-backup: ${result.scope['_deleted-backup']}ファイル`);
  lines.push(`- 合計: ${result.scope.total}ファイル`);
  if (result.excluded) lines.push(`- 除外（今の会話）: ${result.excluded}件`);
  return lines.join('\n');
}

async function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const result = await searchSessions(options);
    console.log(options.json ? JSON.stringify(result, null, 2) : formatResult(result));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
if (isEntry(import.meta.url)) await main();
