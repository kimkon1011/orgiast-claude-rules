#!/usr/bin/env node
// Shared input for Fuwa/Grobo and PC patrols. Gmail is read-only; inbox is local-only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { searchGmail } from './gmail-search.mjs';
import { addItem } from './kim-inbox.mjs';
import { isEntry } from './is-entry.mjs';
import { estimateConfig, estimateQuery, classifyEstimate, businessElapsed, handledEstimate } from './lib/estimate-sites.mjs';

const read = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return fallback; throw error; } };
export async function patrolEstimates({ home = os.homedir(), now = Date.now(), dryRun = false,
  mailboxes = estimateConfig.mailboxes, search = searchGmail, inbox = addItem, maxPages = 5, signal } = {}) {
  const dir = path.join(home, '.claude', 'estimate-site-patrol');
  const file = path.join(dir, 'state.json'), previous = read(file, { items: {}, cursors: {} });
  const state = { ...previous, items: { ...previous.items }, cursors: { ...previous.cursors }, generatedAt: new Date(now).toISOString(), sources: {} };
  const records = read(path.join(dir, 'handling.json'), []);
  for (const mailbox of mailboxes) {
    let pageToken = state.cursors[mailbox] || undefined, pages = 0;
    try {
      // A historical backfill cursor must not delay today's customer message until the old pages finish.
      if (pageToken) {
        const latest = await search({ user: mailbox, query: estimateQuery(), max: 100, withBody: true, bodyLimit: 30000, concurrency: 5, signal });
        for (const m of latest.messages) {
          const item = classifyEstimate(m);
          if (item && item.receivedAt >= (state.items[item.id]?.receivedAt || 0)) state.items[item.id] = { ...state.items[item.id], ...item, mailbox };
        }
      }
      do {
        const r = await search({ user: mailbox, query: estimateQuery(), max: 100, pageToken, withBody: true, bodyLimit: 30000, concurrency: 5, signal });
        for (const m of r.messages) {
          const item = classifyEstimate(m);
          if (item && item.receivedAt >= (state.items[item.id]?.receivedAt || 0)) {
            state.items[item.id] = { ...state.items[item.id], ...item, mailbox };
          }
        }
        pageToken = r.nextPageToken || null;
        state.cursors[mailbox] = pageToken;
        // Checkpoint only after the complete page. An error never becomes an empty/complete scan.
        if (!dryRun) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(state, null, 2)); }
      } while (pageToken && ++pages < maxPages);
      state.sources[mailbox] = { ok: true, partial: !!pageToken };
    } catch (error) { state.sources[mailbox] = { ok: false, error: error.message, partial: true }; }
  }
  const overdue = [];
  let inboxError = null;
  let inboxDeferred = 0;
  for (const item of Object.values(state.items)) {
    if (handledEstimate(item, records)) { item.status = '対応記録あり'; continue; }
    item.status = '対応記録未確認';
    // New opportunities are visible in the scan; the four-hour reply SLA applies to customer messages/progress requests.
    if (item.kind === 'lead') continue;
    if (!item.receivedAt || businessElapsed(item.receivedAt, now) < estimateConfig.businessHours.responseHours * 3600_000) continue;
    overdue.push(item);
    if (!dryRun && item.notifiedMessageId !== item.messageId) {
      if (inboxError) {
        // すでにエラーが発生している場合は、これ以上のinbox呼び出しを避ける
        inboxDeferred++;
        continue;
      }
      try {
        const result = await inbox(home, { kind: 'info', source: 'estimate-site-patrol', dedupeKey: `${item.id}:${item.messageId}`,
          text: `見積サイト通知: ${item.site}／${item.company || item.subject}。4営業時間を経過し、返信・対応記録は未確認。未読だけで未対応とは断定しない。本文を確認して追跡する。\n案件: ${item.caseNo || item.threadId}\n${item.portalUrl || `https://mail.google.com/mail/?authuser=${encodeURIComponent(item.mailbox)}#all/${item.threadId}`}\n通知ID: ${item.messageId}` }, { drain: false, localOnly: true });
        if (result?.id) item.notifiedMessageId = item.messageId;
      } catch (error) {
        inboxError = error.message || String(error);
        inboxDeferred++;
        // このエラー以降のアイテムは処理しない
        continue;
      }
    }
  }
  if (!dryRun) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(state, null, 2)); }
  const result = { ...state, overdue };
  if (inboxError) result.inboxError = inboxError;
  if (inboxDeferred) result.inboxDeferred = inboxDeferred;
  return result;
}
if (isEntry(import.meta.url)) patrolEstimates({ dryRun: process.argv.includes('--dry-run') }).then(r => {
  console.log(JSON.stringify(r, null, 2));
  if (r.inboxError) process.exitCode = 2;
  else if (Object.values(r.sources).some(s => !s.ok || s.partial)) process.exitCode = 2;
}).catch(e => { console.error(e.message); process.exitCode = 2; });
