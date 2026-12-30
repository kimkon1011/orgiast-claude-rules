#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseOrders } from './lib/order-parse.mjs';
import { isEntry } from './is-entry.mjs';
import { reissuedFrom } from './lib/order-reissue.mjs';

const ladderConfig = JSON.parse(fs.readFileSync(new URL('../config/remedy-ladder.json', import.meta.url), 'utf8'));
const pcs = new Set(['000', '004', '008', '011', '014', '015', '018', '019', '999']);
const patterns = Object.entries(ladderConfig.keywords).map(([kind, words]) => [kind, new RegExp(words.join('|'), 'i')]);

function firstKind(text) {
  let first = Infinity;
  let result;
  for (const [kind, pattern] of patterns) {
    const index = text.search(pattern);
    if (index >= 0 && index < first) {
      first = index;
      result = kind;
    }
  }
  return result;
}

export function isInboundOrder({ id, body }) {
  return id.includes('-inbound-') || body.includes('inbound-router 自動振り分け');
}

export function remedySignature(orderId, body) {
  const recipient = orderId.split('-')[2];
  const numbers = (orderId + '\n' + body).match(/(?<!\d)\d{3}(?!\d)/g) ?? [];
  const targets = [...new Set(numbers.filter(n => pcs.has(n) && n !== recipient))];
  const heading = /^[ \t]*(?:#{1,6}[ \t]+依頼(?:内容)?[ \t]*[:：]?|-[ \t]*依頼[:：])/m.exec(body);
  const request = heading ? body.slice(heading.index + heading[0].length).split(/^#{1,6}\s|^- [^\s：:]+[:：]/m, 1)[0] : '';
  const kind = reissuedFrom(body) !== null ? 'other'
    : isInboundOrder({ id: orderId, body }) ? 'other'
    : firstKind(request) ?? firstKind(body) ?? firstKind(orderId) ?? 'other';
  return { recipient, targets, kind, isRepushId: /repush\d*|-again|-retry/i.test(orderId) };
}

export function nextRungs(kind, triedKinds, ladder = ladderConfig) {
  const tried = new Set([kind, ...triedKinds]);
  return ladder.order.filter(k => !tried.has(k)).slice(0, 3).map(k => ({ kind: k, description: ladder.describe[k] }));
}

export function placedAtFromId(id) {
  const m = id.match(/^(20\d\d)(\d\d)(\d\d)-(\d\d)(\d\d)-/);
  return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) : NaN;
}

const ms = value => typeof value === 'string' ? Date.parse(value) : Number(value);

export function findRepeats(entries, options) {
  return collectRepeats(entries, options);
}

// 新指示の判定では、過去の指示同士の組み合わせは出力しない。
function collectRepeats(entries, { now, windowHours = 24, resolved = [], ladder = ladderConfig }, onlyId) {
  const end = ms(now);
  const start = end - windowHours * 3600000;
  const history = new Map();
  const repeats = [];
  const sorted = entries.map(e => ({ ...e, placedAt: ms(e.placedAt ?? placedAtFromId(e.id)) }))
    .filter(e => e.placedAt >= start && e.placedAt <= end).sort((a, b) => a.placedAt - b.placedAt);
  for (const { id, body, placedAt } of sorted) {
    const { kind, targets } = remedySignature(id, body);
    if (kind === 'other') continue;
    for (const target of targets) {
      if (resolved.some(r => r.target === target && r.kind === kind && placedAt <= ms(r.at))) continue;
      if (!history.has(target)) history.set(target, new Map());
      const tried = history.get(target);
      const ids = tried.get(kind) ?? new Set();
      if (ids.has(id)) continue;
      if (ids.size && (onlyId === undefined || onlyId === id)) {
        const priorIds = [...ids];
        repeats.push({ id, firstId: priorIds[0], priorIds, kind, target, count: ids.size + 1,
          nextRungs: nextRungs(kind, tried.keys(), ladder) });
      }
      ids.add(id);
      tried.set(kind, ids);
    }
  }
  return repeats;
}

export function checkNewOrder({ orderId, body, existingEntries, now, ladder, resolved }) {
  const { kind: incomingKind, targets } = remedySignature(orderId, body);
  const pass = { ok: true, repeat: null, message: '同じ対策の繰り返しなし' };
  if (incomingKind === 'other' || !targets.length) return pass;
  const entries = existingEntries.filter(e => e.id !== orderId);
  entries.push({ id: orderId, body, placedAt: now });
  const [repeat] = collectRepeats(entries, { now, ladder, resolved }, orderId);
  if (!repeat) return pass;
  const { kind, target, count, priorIds, nextRungs } = repeat;
  const choices = nextRungs.map((r, i) => `${i + 1})${r.description}`).join(' ') || '未試行の対策なし。担当者に状況確認を依頼する';
  return { ok: false, repeat, message: `同じ対策（${kind}）を ${target} に ${count} 回目。前回: ${priorIds.join(', ')}。違う対策を選ぶ: ${choices}` };
}

function stateFile() {
  return path.join(process.env.REMEDY_REPEAT_STATE_DIR || path.join(os.homedir(), '.claude', 'state'), 'remedy-repeat-resolved.json');
}

export function readResolved() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

function table(repeats) {
  const lines = ['| 指示ID | 宛先PC | 対象PC | 対策の種類 | 何回目 | 前回ID | 次に試す対策 |', '|---|---|---|---|---:|---|---|'];
  for (const r of repeats) {
    lines.push(`| ${r.id} | ${r.id.split('-')[2]} | ${r.target} | ${r.kind} | ${r.count} | ${r.priorIds.join(', ')} | ${r.nextRungs.map(v => v.kind).join(' → ')} |`);
  }
  return lines.join('\n') + '\n';
}

async function main([command, ...args]) {
  const string = { type: 'string' };
  const { values: v } = parseArgs({ args, options: {
    'order-file': string, 'body-file': string, now: string, dir: string, out: string, json: { type: 'boolean' },
    target: string, kind: string, evidence: string,
  } });
  const resolved = readResolved();
  if (command === 'resolve') {
    const { target, kind, evidence } = v;
    if (!pcs.has(target) || !ladderConfig.order.includes(kind) || !evidence?.trim() || v.now !== undefined) {
      throw new Error('resolve には有効な --target --kind --evidence が必要です（時刻指定不可）');
    }
    resolved.push({ target, kind, evidence, at: new Date().toISOString() });
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify(resolved, null, 2) + '\n');
    return 0;
  }
  const now = v.now === undefined ? Date.now() : Date.parse(v.now);
  if (!Number.isFinite(now)) throw new Error('--now が不正です');
  // parseOrders は lib/order-parse.mjs から静的 import 済み
  const read = file => parseOrders(fs.readFileSync(file, 'utf8'));
  if (command === 'check') {
    const incoming = read(v['body-file']);
    if (incoming.length !== 1) throw new Error('新指示には指示IDを1件指定してください');
    const [{ id: orderId, body }] = incoming;
    const result = checkNewOrder({ orderId, body, existingEntries: read(v['order-file']), now, resolved });
    console.log(result.message);
    return result.ok ? 0 : 2;
  }
  if (command !== 'scan' || !v.dir) throw new Error('check / scan --dir / resolve を指定してください');
  const entries = fs.readdirSync(v.dir, { withFileTypes: true })
    .filter(f => f.isFile() && /^order-.*\.md$/.test(f.name)).flatMap(f => read(path.join(v.dir, f.name)));
  const repeats = findRepeats(entries, { now, resolved });
  if (v.out) fs.writeFileSync(v.out, table(repeats));
  process.stdout.write(v.json ? JSON.stringify(repeats) + '\n' : table(repeats));
  return repeats.length ? 1 : 0;
}

if (isEntry(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; })
    .catch(error => { console.error(error.message); process.exitCode = 3; });
}
