#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { evaluateSendTimingText, findApprovedUnsent, inboxIdsForSpec, parseSendTimeSource } from './lib/send-timing.mjs';
import { specOf } from './lib/conditional-next.mjs';

const policy = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../config/send-timing-policy.json', import.meta.url)), 'utf8'));
export function readInboxForItems(items, dir) {
  const inbox = {};
  for (const id of new Set(items.flatMap(row => inboxIdsForSpec(specOf(row))))) {
    try { inbox[id] = JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8').replace(/^\uFEFF/, '')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return inbox;
}
export function main(argv = process.argv.slice(2)) {
  const [command, ...args] = argv;
  const value = flag => { const i = args.indexOf(flag); if (i < 0) return undefined; if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`${flag} needs a value`); return args[i + 1]; };
  if (command === 'scan-text') {
    const file = value('--file'); const text = fs.readFileSync(file || 0, 'utf8');
    console.log(JSON.stringify(evaluateSendTimingText(text), null, 2)); return;
  }
  if (command !== 'scan') throw new Error('usage: scan [--json] [--write] [--now ISO] [--ledger path] [--inbox-dir dir] | scan-text [--file path]');
  const home = process.env.ORGIAST_HOME || os.homedir();
  const ledger = value('--ledger') || process.env.FOLLOWUP_LEDGER_PATH || path.join(home, '.claude', 'followup-ledger', 'ledger.json');
  const dir = value('--inbox-dir') || process.env.KIM_INBOX_DIR || path.join(home, '.claude', 'kim-inbox');
  const now = value('--now') || new Date().toISOString();
  if (!Number.isFinite(Date.parse(now))) throw new Error('invalid --now');
  const data = JSON.parse(fs.readFileSync(ledger, 'utf8').replace(/^\uFEFF/, ''));
  const items = Array.isArray(data) ? data : data.items;
  if (!Array.isArray(items)) throw new Error('ledger items must be an array');
  const findings = findApprovedUnsent({ items, inbox: readInboxForItems(items, dir), now, maxLatencyHours: policy.maxLatencyHours });
  const rows = [...new Set(findings.map(f => f.id))].map(id => ({ id, timeSources: parseSendTimeSource(specOf(items.find(row => row.id === id))?.thenAction), findings: findings.filter(f => f.id === id) }));
  const report = `# 承認済み送信の見張り\n\n確認時刻: ${now}\n${rows.length}件\n` + rows.flatMap(row => row.findings.map(f => `- ${f.kind}: ${f.id}（${f.inboxId}、${f.hours.toFixed(1)}時間）${row.timeSources.length ? ` 時刻指定あり: ${row.timeSources.map(s => `${s.source}「${s.quote}」`).join('、')}（予約と原文を確認）` : ''}`)).join('\n') + '\n';
  if (args.includes('--write')) { const out = path.join(home, 'gb-reports', 'approved-send-watch', 'ALERT.md'); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, report); }
  console.log(args.includes('--json') ? JSON.stringify(rows, null, 2) : report);
}
if (isEntry(import.meta.url)) { try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; } }
