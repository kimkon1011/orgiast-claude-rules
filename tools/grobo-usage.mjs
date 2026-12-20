#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { listMessages } from './beeper-api.mjs';
import { sendMessage } from './beeper-api.mjs';
import { writePreSendPass } from './lib/pre-send-marker.mjs';
import { gate, commit, fingerprint, recordRun } from './lib/change-gate.mjs';
import { loadUsageConfig, usageHome, usageDir, readJSON, readJSONL, writeJSON, prefixHash, isNullReport, weekWindow } from './lib/grobo-usage-guard.mjs';

export function safeMessage(m, chatID) {
  if (!m.id || !Number.isFinite(Date.parse(m.timestamp))) throw new Error('Beeper message metadata missing');
  return { key: `${chatID}/${m.id}`, messageID: m.id, chatID, ts: new Date(m.timestamp).toISOString(),
    sender: '共用アカウント（人・AI識別不可）', prefixHash: prefixHash(m.text || ''), textLength: (m.text || '').length, nullReport: isNullReport(m.text || '') };
}
export async function readWakeMessages(chatID, since, { read = listMessages, maxPages = 2000 } = {}) {
  const seen = new Set(), rows = [];
  let cursor;
  for (let page = 0; page < maxPages; page++) {
    const response = await read(chatID, { cursor, direction: 'before' });
    if (!Array.isArray(response.items) || typeof response.hasMore !== 'boolean') throw new Error('Invalid Beeper pagination response');
    let oldest = Infinity;
    for (const m of response.items) {
      const at = Date.parse(m.timestamp);
      if (!Number.isFinite(at)) throw new Error('Invalid Beeper timestamp');
      oldest = Math.min(oldest, at);
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      if (at >= since && m.isSender === true && !m.isDeleted && !['failed', 'error'].includes(m.sendStatus)) rows.push(safeMessage(m, chatID));
    }
    if (!response.hasMore || oldest < since) return rows;
    if (!response.oldestCursor || response.oldestCursor === cursor) throw new Error('Beeper cursor did not advance');
    cursor = response.oldestCursor;
  }
  throw new Error('Beeper history incomplete: page limit reached');
}

// Match one receipt to one message; never add both sides of the same send.
export function reconcileWakes(messages, receipts, config) {
  const rows = [...new Map(messages.map(m => [m.key, { ...m }])).values()];
  const matched = new Set();
  for (const receipt of receipts) {
    if (!config.chatIDs.includes(receipt.chatID)) continue;
    const exact = rows.findIndex(m => m.chatID === receipt.chatID && receipt.messageID && m.messageID === receipt.messageID);
    const candidates = rows.map((m, i) => ({ m, i })).filter(({ m, i }) => !matched.has(i) && m.chatID === receipt.chatID
      && Math.abs(Date.parse(m.ts) - Date.parse(receipt.ts)) <= 30_000
      && (receipt.prefixHash ? m.prefixHash === receipt.prefixHash : receipt.textLength != null && m.textLength === receipt.textLength));
    const index = exact >= 0 ? exact : candidates.length === 1 ? candidates[0].i : -1;
    const sender = receipt.sender || config.senderByAddress?.[receipt.ip] || (receipt.ip ? `中継:${receipt.ip}` : '送信元不明');
    if (index >= 0) {
      if (!matched.has(index)) rows[index].sender = sender;
      matched.add(index);
    } else {
      // Ambiguous receipts remain a conservative additional wake, disclosed in the report.
      rows.push({ key: `receipt/${receipt.chatID}/${receipt.messageID || receipt.ts}/${receipt.prefixHash || ''}`, ...receipt, sender, receiptOnly: true });
      matched.add(rows.length - 1);
    }
  }
  return [...new Map(rows.map(r => [r.key, r])).values()];
}
export function summarize(rows, suppressed, config, now) {
  const week = weekWindow(now, config), bySender = {}, holds = { null_report: 0, budget_hold: 0 };
  const current = rows.filter(r => r.ts >= week.start && r.ts < week.end && Date.parse(r.ts) <= now);
  for (const r of current) bySender[r.sender] = (bySender[r.sender] || 0) + 1;
  for (const r of suppressed) if (r.ts >= week.start && r.ts < week.end && Object.hasOwn(holds, r.reason)) holds[r.reason]++;
  const priorStart = new Date(Date.parse(week.start) - 7 * 86400_000).toISOString();
  const previousBudgetHolds = suppressed.filter(r => r.ts >= priorStart && r.ts < week.start && r.reason === 'budget_hold').length;
  return { week, count: current.length, usagePercent: current.length / config.weeklyBudget * 100, bySender, holds, previousBudgetHolds,
    receiptOnly: current.filter(r => r.receiptOnly).length, weeklyBudget: config.weeklyBudget, provisional: config.provisional };
}
export function renderReport(summary, now) {
  const percent = summary.usagePercent.toFixed(1);
  return `# グロボの週次起床予算\n\n集計確認: ${new Date(now).toISOString()}\n\n` +
    `起床候補 **${summary.count} / ${summary.weeklyBudget}回（${percent}%）**。APIの実使用率ではありません。${summary.provisional ? '週の境界・予算は仮。' : ''}\n\n` +
    `週: ${summary.week.start} 〜 ${summary.week.end}\nリセットまで: ${Math.max(0, (Date.parse(summary.week.end) - now) / 3600_000).toFixed(1)}時間（上記確認時点）。次のリセット時刻を正本とします。\n\n` +
    `段階: ${summary.usagePercent >= 95 ? '金さん・社員の依頼かつURGENTのみ' : summary.usagePercent >= 85 ? 'URGENTのみ' : summary.usagePercent >= 70 ? '注意' : '通常'}\n\n` +
    '|送り手（確認できた経路）|起床候補|\n|---|---:|\n' + Object.entries(summary.bySender).sort(([a], [b]) => a.localeCompare(b)).map(([s, n]) => `|${s.replace(/[|\r\n]/g, ' ')}|${n}|`).join('\n') +
    `\n\n中身なし抑止: ${summary.holds.null_report}件 / 予算保留: ${summary.holds.budget_hold}件。\n前週の予算保留: ${summary.previousBudgetHolds}件（リセット後に保留ファイルを順次再送）。\n` +
    `履歴と未照合の送信記録: ${summary.receiptOnly}件（安全側に加算）。共有送信者IDだけでは金さん・ふわ・各PCを区別できません。Beeper Desktop直接操作は関門を通りません。\n`;
}
export async function releaseHeld({ home = usageHome(), config = loadUsageConfig(), now = Date.now(), send = sendMessage, limit = 20 } = {}) {
  const heldDir = path.join(usageDir(home), 'held');
  let files;
  try { files = fs.readdirSync(heldDir).filter(name => name.endsWith('.json')).sort(); }
  catch (error) { if (error.code === 'ENOENT') return { sent: 0, suppressed: 0, pending: 0 }; throw error; }
  let sent = 0, suppressed = 0;
  for (const name of files) {
    if (sent >= limit) break;
    const file = path.join(heldDir, name), held = readJSON(file);
    if (!held || !config.chatIDs.includes(held.chatID) || !(Date.parse(held.resetAt) <= now)) continue;
    if (isNullReport(held.text)) { fs.unlinkSync(file); suppressed++; continue; }
    try {
      writePreSendPass({ chatID: held.chatID, text: held.text, home });
      await send(held.chatID, held.text, held.replyToMessageID ? { replyToMessageID: held.replyToMessageID } : {}, { env: { ...process.env, ORGIAST_HOME: home } });
      fs.unlinkSync(file); sent++;
    } catch (error) {
      if (error?.status === 429) break;
      throw error;
    }
  }
  const pending = fs.existsSync(heldDir) ? fs.readdirSync(heldDir).filter(name => name.endsWith('.json')).length : 0;
  return { sent, suppressed, pending };
}

export async function collectUsage({ home = usageHome(), config = loadUsageConfig(), now = Date.now(), read = listMessages,
  gatewayRows, notify, reportPath = path.join(home, 'gb-reports', 'grobo-usage', 'latest.md'), change = { gate, commit, fingerprint, recordRun } } = {}) {
  const dir = usageDir(home), old = readJSON(path.join(dir, 'state.json'));
  const week = weekWindow(now, config);
  const since = old?.complete && old.week?.start === week.start ? Math.max(Date.parse(week.start), Date.parse(old.observedAt) - 5 * 60_000) : Date.parse(week.start);
  // All reads must succeed before advancing the heartbeat or baseline.
  if (gatewayRows === undefined) {
    const file = path.join(home, '.claude', 'logs', 'beeper-gateway.jsonl');
    if (!fs.existsSync(file)) throw new Error('Gateway send log unavailable');
    gatewayRows = readJSONL(file);
  }
  const fresh = (await Promise.all(config.chatIDs.map(id => readWakeMessages(id, since, { read })))).flat();
  const messages = [...new Map([...(old?.messages || []).filter(r => r.ts >= week.start), ...fresh].map(r => [r.key, r])).values()];
  const accepted = readJSONL(path.join(dir, 'accepted.jsonl'));
  // New gateway sends are also in accepted.jsonl; merge those before matching chat history.
  const gateway = gatewayRows.filter(r => r.kind === 'send' && !r.suppressed && r.status >= 200 && r.status < 300)
    .filter(r => !accepted.some(a => a.chatID === r.chatID && ((r.messageID && r.messageID === a.messageID)
      || (r.prefixHash && r.prefixHash === a.prefixHash && Math.abs(Date.parse(r.ts) - Date.parse(a.ts)) < 1000))));
  const receipts = [...accepted, ...gateway].filter(r => r.ts >= week.start && Date.parse(r.ts) <= now);
  const summary = summarize(reconcileWakes(messages, receipts, config), readJSONL(path.join(dir, 'suppressed.jsonl')), config, now);
  const fp = change.fingerprint(summary), job = `grobo-usage-${prefixHash(home).slice(0, 12)}`;
  const result = change.gate(job, { fingerprint: fp });
  if (result.changed || !fs.existsSync(reportPath)) {
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, renderReport(summary, now), 'utf8');
    change.commit(job, { fingerprint: fp });
  }
  writeJSON(path.join(dir, 'state.json'), { ...summary, complete: true, observedAt: new Date(now).toISOString(), messages });
  writeJSON(path.join(dir, 'collector-heartbeat.json'), { ts: new Date(now).toISOString(), complete: true });
  if (old?.week?.start && old.week.start !== week.start) await releaseHeld({ home, config, now });
  change.recordRun(job, { changed: result.changed, llmInvoked: false, items: summary.count });
  const day = new Date(now + config.reset.offsetMinutes * 60_000).toISOString().slice(0, 10);
  const todayHeld = readJSONL(path.join(dir, 'suppressed.jsonl')).some(r => new Date(Date.parse(r.ts) + config.reset.offsetMinutes * 60_000).toISOString().slice(0, 10) === day);
  if (summary.usagePercent >= 70 || todayHeld) {
    const marker = path.join(dir, `notified-${day}.json`);
    if (!readJSON(marker)) {
      const text = `グロボ起床予算 ${summary.count}/${summary.weeklyBudget}回 (${summary.usagePercent.toFixed(1)}%)、今週の抑止 ${summary.holds.null_report + summary.holds.budget_hold}件。詳細: ${reportPath}。実API使用率とは異なります。`;
      const sendInfo = notify || (async options => { const { addItem } = await import('./kim-inbox.mjs'); return addItem(home, options, { localOnly: true }); });
      await sendInfo({ kind: 'info', source: 'grobo-usage', text, dedupeKey: `grobo-usage:${day}` });
      writeJSON(marker, { ts: new Date(now).toISOString() });
    }
  }
  return summary;
}
export function morningLine({ home = usageHome(), now = Date.now(), config = loadUsageConfig() } = {}) {
  const dir = usageDir(home), state = readJSON(path.join(dir, 'state.json'));
  const gateAt = readJSON(path.join(dir, 'gate-heartbeat.json'))?.ts;
  const collectAt = readJSON(path.join(dir, 'collector-heartbeat.json'))?.ts;
  const recent = (ts, hours) => Number.isFinite(Date.parse(ts)) && now >= Date.parse(ts) && now - Date.parse(ts) < hours * 3600_000;
  const events = readJSONL(path.join(dir, 'guard-events.jsonl')).filter(event => event.ts >= weekWindow(now, config).start && Date.parse(event.ts) <= now);
  const staleOpens = events.filter(event => event.event === 'stale_open').length;
  const urgentOpens = events.filter(event => event.event === 'urgent_open').length;
  const stopped = !recent(gateAt, 24) || !recent(collectAt, 26) || !state?.complete || state.week?.start !== weekWindow(now, config).start || staleOpens > 0;
  const holds = readJSONL(path.join(dir, 'suppressed.jsonl')).filter(r => r.reason === 'null_report' && r.ts >= weekWindow(now, config).start).length;
  return { code: stopped ? 2 : 0, line: `グロボ起床予算: ${state ? state.usagePercent.toFixed(1) + '%' : '未集計'} / 中身なし抑止${holds}件 / stale-open ${staleOpens}件 / 95%以上URGENT通過${urgentOpens}件 / 関門最終${gateAt || '未記録'}${stopped ? ' / 検知停止' : ''}` };
}
export async function main(args = process.argv.slice(2)) {
  if (args[0] === 'morning-line') { const r = morningLine(); console.log(r.line); return r.code; }
  if (args[0] === 'release-held') { console.log(JSON.stringify(await releaseHeld())); return 0; }
  if (args[0] !== 'collect') throw new Error('Usage: grobo-usage.mjs collect | morning-line | release-held');
  const result = await collectUsage();
  console.log(JSON.stringify({ count: result.count, usagePercent: result.usagePercent, holds: result.holds }));
  return 0;
}
if (isEntry(import.meta.url)) { try { process.exitCode = await main(); } catch (e) { console.error(e.message); process.exitCode = 2; } }
