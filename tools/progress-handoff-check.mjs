#!/usr/bin/env node
export const GATE_CONTRACT = {"name":"progress-handoff-check","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"progress-handoff-check"}]};
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { currentTurnEntries, blocks } from './state-claim-evidence.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { readTranscriptContext } from './lib/assistant-text.mjs';

const failure = /403|止まった|停止(?:中|した|しています)|失敗|起動でき(?:ない|ません)/;
const resume = /再開|再試行|リセット|次の見回り/;
const clean = t => String(t || '').replace(/```[\s\S]*?```/g, '');
export function checkProgressHandoff({ reportText = '', finalText = '', inboxRecords = [], internalActions = [], pacePlan, userText = '' } = {}) {
  const report = clean(reportText), final = clean(finalText), text = `${report}\n${final}`, reasons = [];
  if (failure.test(text) && resume.test(text)) {
    const ids = [...text.matchAll(/\bki-[\w-]+/g)].map(m => m[0]);
    const recorded = inboxRecords.some(r => ids.includes(r.id) && failure.test(r.text || '') && resume.test(r.text || ''));
    const completeNotice = s => failure.test(s) && resume.test(s) && /原因|権限|認証|上限|エラー/.test(s)
      && /それまで|別経路|代替|並行/.test(s) && /\d{1,2}(?:時|:\d{2})|\d{4}-\d\d-\d\dT/.test(s);
    if (!recorded || !completeNotice(final) || !inboxRecords.some(r => ids.includes(r.id) && completeNotice(r.text || ''))) reasons.push('停止・原因・再開時刻・代替経路をkim-inboxへ記録し、同じセッションの最終メッセージにも明記する（再開時刻だけで終了不可）。');
  }
  // Explicit task prohibition outranks standing permission. It must come from the user, never a report's self-exemption.
  const sendProhibited = /(?:社内(?:への|へ|宛て?の)?送信(?:も|は)|社内(?:外)?(?:への)?連絡(?:も|は)|送信は一切)(?:しない|禁止|行わない)|(?:do not|never) send/i.test(userText);
  const pendingInternal = /(?:佐藤|白川|社内)[^\n。]{0,100}(?:未送信|下書き|送る予定|送信予定)|(?:未送信|下書き)[^\n。]{0,100}(?:佐藤|白川|社内)/.test(text);
  const sent = a => a.status === 'sent' && a.readback?.messageId && a.readback?.chatId;
  const requiredPeople = new Set(text.match(/佐藤|白川/g) || []).size || 1;
  const resolved = new Set(internalActions.filter(sent).map(a => `${a.readback.chatId}:${a.readback.messageId}`)).size >= requiredPeople && internalActions.every(sent);
  const realFailure = internalActions.length > 0 && internalActions.every(a => a.status === 'blocked' && a.error && a.retryAt && a.attemptEvidence);
  if (!sendProhibited && !realFailure && (pendingInternal && !resolved || internalActions.some(a => a.internal && a.channelAvailable && !sent(a)))) {
    reasons.push('送信経路のある決定済み社内連絡が未完了。その回に送信・読み戻しする。明示の送信禁止や実際の送信障害は理由と再開条件を記録する。');
  }
  if (pacePlan) {
    const reset = Date.parse(pacePlan.resetAt), at = Date.parse(pacePlan.resumeAt);
    if (pacePlan.delegationAvailable && pacePlan.targetEligible && pacePlan.targetAccount && pacePlan.targetAccount !== pacePlan.account && pacePlan.action !== 'delegate-now') reasons.push('別アカウントの担当PCへ委譲可能な作業をholdで待たせている。今すぐ委譲する。');
    if (Number.isFinite(reset) && (!Number.isFinite(at) || at > reset)) reasons.push('再開確認がリセット時刻より後。次の見回りへ後ろ倒ししない。');
  }
  if (/(?:PC|ＰＣ).{0,30}(?:委譲可能|回せる|委譲できる)/i.test(text) && /次の見回り.{0,20}(?:待|再開)|hold.{0,30}待/i.test(text)) reasons.push('PC委譲可能な作業を次の見回りまで待たせる計画。');
  const time = m => m ? Number(m[1]) * 60 + Number(m[2] || 0) : NaN;
  const resetTime = time(text.match(/(?:リセット|使用量が戻る)[^\n。\d]{0,16}(\d{1,2})(?::|時)(\d{2})?/));
  const restartTime = time(text.match(/(?:次の見回り|再開)[^\n。\d]{0,16}(\d{1,2})(?::|時)(\d{2})?/)
    || text.match(/(\d{1,2})(?::|時)(\d{2})?[^\n。\d]{0,12}(?:の見回りで再開|に再開)/));
  if (Number.isFinite(resetTime) && restartTime > resetTime && !/翌日|翌々日/.test(text)) reasons.push('再開時刻がリセットより後ろ。リセット以前の最早時刻に再開確認する。');
  return { decision: reasons.length ? 'block' : 'pass', code: 'PROGRESS-HANDOFF', reasons, reason: reasons.join('\n') };
}

export function evaluateProgressHandoff(ctx, { home = os.homedir() } = {}) {
  const entries = currentTurnEntries(ctx.transcriptRaw || '');
  const writes = blocks(entries, 'tool_use').filter(b => /Write|Edit|write_file|apply_patch/i.test(b.name || '') && /(?:REPORT|STATUS|PROGRESS)\.(?:md|txt)/i.test(JSON.stringify(b.input || {})));
  const reports = writes.map(b => b.input?.content || b.input?.new_string || '').join('\n');
  const finalText = ctx.assistantText || '', inboxRecords = [];
  const ids = [...`${reports}\n${finalText}`.matchAll(/\bki-[\w-]+/g)].map(m => m[0]);
  for (const id of new Set(ids)) {
    try { inboxRecords.push(JSON.parse(fs.readFileSync(path.join(home, '.claude', 'kim-inbox', `${id}.json`), 'utf8'))); } catch { /* missing evidence blocks */ }
  }
  // A completed readback must occur in an actual tool result, not merely in assistant prose.
  const internalActions = [];
  const uses = blocks(entries, 'tool_use');
  for (const result of blocks(entries, 'tool_result')) {
    const use = uses.find(u => u.id === result.tool_use_id);
    if (!use || !/list.?messages|get.?message|read.?message|readback/i.test(`${use.name} ${JSON.stringify(use.input)}`) || result.is_error) continue;
    const visit = value => {
      if (!value || typeof value !== 'object') return;
      const id = value.messageId || value.id;
      const chatId = value.chatId || use.input?.chatId || use.input?.chat_id;
      if (id && chatId && (value.isSender === true || value.isFromMe === true || value.side === 'self') && finalText.includes(String(id))) {
        internalActions.push({ status: 'sent', readback: { messageId: String(id), chatId: String(chatId) } });
      }
      for (const child of Object.values(value)) {
        if (typeof child === 'object') visit(child);
        else if (typeof child === 'string') { try { visit(JSON.parse(child)); } catch {} }
      }
    };
    visit(result.content);
    if (typeof result.content === 'string') { try { visit(JSON.parse(result.content)); } catch {} }
  }
  return checkProgressHandoff({ reportText: reports, finalText, inboxRecords, internalActions, userText: ctx.humanText || ctx.lastUserPrompt || '' });
}
if (isEntry(import.meta.url)) {
  try {
    const fileAt = process.argv.indexOf('--file');
    if (fileAt >= 0) {
      const raw = fs.readFileSync(process.argv[fileAt + 1], 'utf8');
      let input; try { input = JSON.parse(raw); } catch { input = { reportText: raw, finalText: raw }; }
      const result = checkProgressHandoff(input);
      console.log(JSON.stringify(result, null, 2)); process.exitCode = result.decision === 'pass' ? 0 : 2;
    } else {
      const input = JSON.parse(await readStdinWithTimeout() || '{}');
      if (input.hook_event_name === 'Stop') {
        const ctx = readTranscriptContext(input.transcript_path);
        const result = evaluateProgressHandoff({ ...ctx, transcriptRaw: ctx.raw }, { home: process.env.ORGIAST_HOME || os.homedir() });
        if (result.decision === 'block') console.log(JSON.stringify({ decision: 'block', reason: result.reason }));
      }
    }
  } catch (e) { console.error(e.message); process.exitCode = 2; }
}
