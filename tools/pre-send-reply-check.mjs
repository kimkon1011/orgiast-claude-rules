#!/usr/bin/env node
import { track } from './lib/send-hold.mjs';
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { checkRecipientReply, normalizeHistory, checkBeeperReply } from './lib/pre-send-reply-check.mjs';
import { checkFiles } from './guest-message-gate.mjs';
import { judge } from './unverified-claim-check.mjs';
import { needsDeliveryCheck, runGate } from './recurring-delivery-gate.mjs';
import { writePreSendPass } from './lib/pre-send-marker.mjs';

// 確かめずに断定しない（kim 2026-11-30 GB-239）: 根拠のない否定・肯定は差し戻す。AI 宛てでも止める。
export function claimFindings(draft) {
  const claim = judge(draft);
  return claim.verdict === 'rejected' ? claim.reasons.map(r => ({ code: 'UNVERIFIED_CLAIM', sentence: r, fix: claim.note })) : [];
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const val = flag => { const i = argv.indexOf(flag); return i < 0 ? undefined : argv[i + 1]; };
  const channel = val('--channel'), target = val('--chat') || val('--target'), file = val('--text-file');
  if (!['beeper','line','discord','gmail'].includes(channel) || !target || !file) throw new Error('--channel、--chat、--text-file が必要です');
  const draft = fs.readFileSync(file, 'utf8'), now = val('--now') ?? deps.now ?? Date.now();
  if (!Number.isFinite(new Date(now).getTime())) throw new Error('--now は有効なISO日時を指定してください');
  const windowHours = Number(val('--window-hours') || 24);
  if (!Number.isFinite(windowHours) || windowHours <= 0) throw new Error('--window-hours は正の数を指定してください');
  const imageNotes = val('--image-notes') ? JSON.parse(fs.readFileSync(val('--image-notes'), 'utf8')) : {};
  const extraFindings = claimFindings(draft);
  if (needsDeliveryCheck(draft)) {
    const deliveryIds = argv.flatMap((arg, i) => arg === '--delivery' ? [argv[i + 1]] : []);
    let verdict;
    try {
      verdict = await (deps.recurringGate ?? runGate)(draft, { deliveryIds, now, recipient: target });
    } catch (error) {
      verdict = { ok: false, reason: '定期配送の確認に失敗しました。' + error.message };
    }
    if (!verdict.ok) extraFindings.push({ code: 'RECURRING_DELIVERY_SCOPE', sentence: verdict.reason,
      fix: /直接リンク|見本|修正依頼/.test(verdict.reason) ? verdict.reason : '台帳の起点と根拠を確認し、欠けを補って --delivery <台帳ID>（複数可）を付けて再確認してください。' });
  }
  if (argv.includes('--facts') || argv.includes('--guest')) extraFindings.push(...checkFiles(draft, argv).findings);
  let result;
  if (channel === 'beeper') {
    result = await checkBeeperReply({ chatID: target, draft, now, windowHours, api: deps.api,
      collectBeeperContext: deps.collectBeeperContext, routesConfig: deps.routesConfig,
      saveDir: val('--save-dir'), imageNotes, direct: false, extraFindings });
  } else {
    const { fetchHistory } = await import('./send-context-check.mjs');
    const history = await (deps.fetchHistory || fetchHistory)(channel, target, { home: deps.home, readOnly: true });
    let messages = normalizeHistory(history.messages, { chatID: history.target });
    messages = messages.map(m => ({ ...m, attachments: m.attachments.map((a, i) => ({ ...a, description: imageNotes[`${m.id}:${i}`] ?? imageNotes[m.id] ?? a.description })) }));
    result = checkRecipientReply({ channel, chatID: messages[0]?.chatID ?? target, draft, messages, now, windowHours, extraFindings });
  }
  if (result.ok && argv.includes('--write-pass') && channel === 'beeper') writePreSendPass({ chatID: target, text: draft, home: deps.home, now });
  const format = rows => rows.map(f => `${f.code}: ${f.sentence}\n${f.fix}`).join('\n');
  let output = '送信前照合: 合格';
  if (argv.includes('--json')) output = JSON.stringify(result);
  else if (!result.ok) output = format(result.findings);
  else if (result.warnings?.length) output += `（AI宛て・注意 ${result.warnings.length} 件）\n${format(result.warnings)}`;
  (deps.stdout || console.log)(output);
  const claimsOnly = !result.ok && result.findings.length && result.findings.every(f => f.code === 'UNVERIFIED_CLAIM');
  track({ repairOf:deps.repairOf, channel, to:target, text:draft, home:deps.home, routesConfig:deps.routesConfig, holdId:val('--hold-id'),
    sourceCheck:'pre-send-reply-check', check:claimsOnly ? 'unverified-claim-check' : 'pre-send-reply-check', reasons:result.findings }, result.ok, deps.stderr);
  return result.ok ? 0 : 2;
}
if (isEntry(import.meta.url)) main().then(code => { process.exitCode = code; }).catch(error => { console.error(error.message); process.exitCode = 2; });
