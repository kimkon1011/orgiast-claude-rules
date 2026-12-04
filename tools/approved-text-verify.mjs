#!/usr/bin/env node
/**
 * 承認版文面の照合専用（送信機能・ネットワークアクセスなし）。
 * 送信前に必ず verify を通す。どの版か判断できないとき（collect の最新が
 * exact でない）は、止めずに金さんへ「はい・いいえ（その他付き）」で聞く。
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const allowedExtensions = new Set(['.txt', '.md', '.log', '.json']);
const MAX_SIZE = 1024 * 1024;
const MAX_FILES = 5000;
const beginMarker = '-----BEGIN-SEND-TEXT-----';
const endMarker = '-----END-SEND-TEXT-----';

function lf(text) { return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n'); }
function digest(text) { return createHash('sha256').update(lf(text), 'utf8').digest('hex').slice(0, 12); }
function normalized(text) { return lf(text).replace(/[\s\u3000]+/gu, ''); }
function argsOf(argv) {
  const [command, ...rest] = argv;
  const args = {};
  for (let i = 0; i < rest.length; i++) {
    const item = rest[i];
    if (!item.startsWith('--')) throw new Error(`不明な引数: ${item}`);
    const key = item.slice(2);
    if (key === 'json') args[key] = true;
    else if (i + 1 >= rest.length || rest[i + 1].startsWith('--')) throw new Error(`値が必要です: ${item}`);
    else args[key] = rest[++i];
  }
  return { command, args };
}
function requireArgs(args, names) {
  for (const name of names) if (!args[name]) throw new Error(`--${name} が必要です`);
}
async function read(file) { return fs.readFile(file, 'utf8'); }
function kind(candidate, send) {
  if (lf(candidate) === lf(send)) return 'exact';
  return normalized(candidate) === normalized(send) ? 'normalized' : 'different';
}
function firstDifference(a, b) {
  const aa = [...a]; const bb = [...b];
  let i = 0;
  while (i < aa.length && i < bb.length && aa[i] === bb[i]) i++;
  return i + 1;
}
function diffText(approved, send) {
  const a = lf(approved).split('\n'); const b = lf(send).split('\n');
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    const pos = firstDifference(a[i] ?? '', b[i] ?? '');
    out.push(`行${i + 1} 文字${pos}`);
    out.push(`- 承認版: ${a[i] ?? '<行なし>'}`);
    out.push(`+ 送る文面: ${b[i] ?? '<行なし>'}`);
  }
  return out.join('\n');
}
async function walk(dirs, since) {
  const found = []; let examined = 0;
  async function visit(dir) {
    if (examined >= MAX_FILES) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (examined >= MAX_FILES) return;
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = path.resolve(dir, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile() && allowedExtensions.has(path.extname(entry.name).toLowerCase())) {
        examined++;
        const stat = await fs.stat(full);
        if (stat.size <= MAX_SIZE && (!since || stat.mtimeMs >= since)) found.push({ path: full, stat });
      }
    }
  }
  for (const dir of dirs) await visit(path.resolve(dir));
  return found;
}
async function collect(args) {
  requireArgs(args, ['send', 'dirs']);
  const send = await read(args.send);
  const nonempty = lf(send).split('\n').filter(line => line.trim() !== '');
  if (!nonempty.length) throw new Error('送る文面に非空行がありません');
  const since = args.since ? Date.parse(args.since) : undefined;
  if (args.since && Number.isNaN(since)) throw new Error('--since は有効な ISO 日時にしてください');
  const files = await walk(args.dirs.split(',').map(x => x.trim()).filter(Boolean), since);
  const candidates = [];
  for (const file of files) {
    const text = await read(file.path);
    if (text.includes(nonempty[0]) && text.includes(nonempty.at(-1))) {
      candidates.push({ path: file.path, updatedAt: file.stat.mtime.toISOString(), sha256: digest(text), match: kind(text, send), mtimeMs: file.stat.mtimeMs });
    }
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path));
  const output = candidates.map(({ mtimeMs, ...x }) => x);
  if (args.json) console.log(JSON.stringify(output, null, 2));
  else for (const x of output) console.log(`${x.match}\t${x.updatedAt}\t${x.sha256}\t${x.path}`);
  if (!candidates.length || candidates[0].match !== 'exact') process.exitCode = 2;
}
async function verify(args) {
  requireArgs(args, ['send', 'approved']);
  if (args['approved-time'] && Number.isNaN(Date.parse(args['approved-time']))) throw new Error('--approved-time は有効な ISO 日時にしてください');
  const [send, approved] = await Promise.all([read(args.send), read(args.approved)]);
  if (lf(send) === lf(approved)) console.log(`一致 sha256=${digest(approved)}`);
  else { console.error(diffText(approved, send)); process.exitCode = 2; }
}
async function stamp(args) {
  requireArgs(args, ['text', 'approved-at', 'approved-by']);
  const text = lf(await read(args.text));
  console.log(`[APPROVED-VERSION: ${args['approved-at']} by ${args['approved-by']} sha256=${digest(text)}]`);
  console.log(beginMarker);
  process.stdout.write(text);
  if (!text.endsWith('\n')) process.stdout.write('\n');
  console.log(endMarker);
}
async function checkStamp(args) {
  requireArgs(args, ['file']);
  const text = lf(await read(args.file));
  const stampMatch = text.match(/^\[APPROVED-VERSION:\s*(.+?)\s+by\s+(.+?)\s+sha256=([0-9a-f]{12})\]$/m);
  const begin = text.indexOf(beginMarker); const end = text.indexOf(endMarker, begin + beginMarker.length);
  if (!stampMatch || !stampMatch[1].trim() || begin < 0 || end < 0 || end < begin) {
    console.error('不一致: 有効なスタンプ・承認時刻・本文ブロックがありません'); process.exitCode = 2; return;
  }
  let body = text.slice(begin + beginMarker.length, end);
  if (body.startsWith('\n')) body = body.slice(1);
  if (body.endsWith('\n')) body = body.slice(0, -1);
  const actual = digest(body);
  if (actual !== stampMatch[3]) { console.error(`不一致: stamp=${stampMatch[3]} body=${actual}`); process.exitCode = 2; }
  else console.log(`一致 sha256=${actual}`);
}

try {
  const { command, args } = argsOf(process.argv.slice(2));
  if (command === 'collect') await collect(args);
  else if (command === 'verify') await verify(args);
  else if (command === 'stamp') await stamp(args);
  else if (command === 'check-stamp') await checkStamp(args);
  else throw new Error('コマンドは collect / verify / stamp / check-stamp のいずれかです');
} catch (error) {
  console.error(`エラー: ${error.message}`);
  process.exitCode = 2;
}
