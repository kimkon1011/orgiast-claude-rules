import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { human, textOf } from './approval-evidence.mjs';

// 無人実行(claude -p)向け: 最初の人のメッセージ内の [KIM-DELETE-APPROVED ...] ブロックだけが委任として有効。
export const DAY_MS = 24 * 60 * 60 * 1000;
const HEAD = /^\[KIM-DELETE-APPROVED\s+at=(\S+)\s+quote="([^"\n]+)"\s+source=(\S+)\]\s*$/;
const AT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:[+-]\d\d:\d\d|Z)$/;
const usedLog = () => process.env.DELETE_APPROVALS_USED_LOG || path.join(os.homedir(), '.claude', 'delete-approvals-used.jsonl');

export function parseBlocks(text) {
  const blocks = [];
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = HEAD.exec(lines[i].trim());
    if (!m) continue;
    const listed = [];
    let j = i + 1;
    for (; j < lines.length && lines[j].trim() && !HEAD.test(lines[j].trim()); j++) {
      const p = lines[j].trim().replace(/^[-*・]\s+/, '').replace(/^(["'`])([\s\S]*)\1$/, '$2').trim();
      if (p && !/[$`*?\[\]{}]/.test(p)) listed.push(p);
    }
    blocks.push({ at: m[1], quote: m[2], source: m[3], listed, hash: crypto.createHash('sha256').update(lines.slice(i, j).map(l => l.trim()).join('\n')).digest('hex') });
    i = j - 1;
  }
  return blocks;
}

export const firstHumanText = rows => { const r = rows.find(human); return r ? textOf(r) : ''; };

function readUsed() {
  try { return fs.readFileSync(usedLog(), 'utf8').split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}

// targets: [{ key }] (key は正規化済みの対象)。全件が1つのブロックの一覧に含まれ、期限内・未使用のときだけ記録して true。
export function consumeDelegation(rows, targets, { now = Date.now(), toolUseId = null } = {}) {
  const used = readUsed();
  for (const b of parseBlocks(firstHumanText(rows))) {
    const at = AT.test(b.at) ? Date.parse(b.at) : NaN;
    if (!(at <= now && now - at <= DAY_MS) || !b.quote.trim() || !b.listed.length) continue;
    const listedKeys = new Set(b.listed.flatMap(p => targets.map(t => t.match(p)).filter(Boolean)));
    if (!targets.every(t => listedKeys.has(t.key))) continue;
    const prior = used.filter(u => u.hash === b.hash && targets.some(t => t.key === u.target));
    if (prior.length) { if (toolUseId && targets.every(t => prior.some(u => u.target === t.key && u.toolUseId === toolUseId))) return true; continue; }
    fs.mkdirSync(path.dirname(usedLog()), { recursive: true });
    fs.appendFileSync(usedLog(), targets.map(t => JSON.stringify({ usedAt: new Date(now).toISOString(), hash: b.hash, target: t.key, at: b.at, quote: b.quote, source: b.source, toolUseId })).join('\n') + '\n');
    return true;
  }
  return false;
}
