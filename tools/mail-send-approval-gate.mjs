#!/usr/bin/env node
export const GATE_CONTRACT = {"name":"mail-send-approval-gate","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"mail-send-approval-gate"}]};
import { registerCard } from './lib/approval-cards.mjs';
import fs from 'node:fs';
import { queueBlockedSend } from './lib/blocked-send-followup.mjs';
import path from 'node:path';
import os from 'node:os';
import { findLedgerApproval, findLedgerApprovalByBody, hashBody, addresses as ledgerAddresses } from './lib/send-ledger.mjs';
import { reserveApprovals, ledgerDirectory } from './lib/send-ledger-reserve.mjs';
import { readEvidence, approved, approvedAfter, human, textOf, shellSegments, option, outputDecision } from './lib/approval-evidence.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { detectPlaceholders, PLACEHOLDER_REASON } from './lib/placeholder-detect.mjs';
import { isEntry } from './is-entry.mjs';
import { validApprovalMarker, salutationHints } from './lib/send-approval.mjs';
import { findSignedApproval, consumeSignedApproval, signedApprovalActive } from './lib/signed-approval.mjs';
import { hasActiveHandoffApproval } from './lib/kim-ai-handoff-approval.mjs';
import { readContextMarker, MAX_MARKER_AGE_MS } from './lib/send-context.mjs';
import { findSecretaryBookingUrls, SECRETARY_BOOKING_URL_REASON } from './lib/secretary-booking-url.mjs';
import { stripHumanOnly } from './lib/handback-guard.mjs';
import { assertSendConsistency, gmailRow } from './send-consistency-check.mjs';
import { isInternalBeeperChat } from './lib/internal-senders.mjs';
export const HOOK_MATCHER = 'mcp__claude_ai_Gmail(?:_\\d+)?__(send_message|reply|forward)|Bash|PowerShell';
export const BLOCK_REASON = '本文の全文をチャットに表示し、kim の『送ってよい』を得てから送信してください（組織指示11）。多数宛は mail-bulk-approve を使う\n止めたAIの次の手: node tools/send-unblock.mjs start --key <台帳IDか下書きID> --gate mail-send-approval-gate --code <理由コード> --reason "<理由>" で手順を始め、送信まで担う（R-024 の4）';
export const ORDER_SEND_REASON = 'order 経由の送信は `node tools/send-ledger.mjs from-order --file <この指示の prompt.txt>` で、台帳の承認（Beeper の金さんの発言をメッセージIDで照合）を使う。それでも止まったら `send-ledger.mjs block <id> --reason …` で振り替える。金さんに操作（セッションを開く・別の場所で返事をする等）を求める選択肢は書かない（事故48）。';
export const APPROVAL_MISSING_REASON = 'kim の最新の発言が送信承認として読めません（例: 送って／おくって／OK）。本文の全文を表示したうえで送信承認を得てください。' + ORDER_SEND_REASON;
export const BODY_NOT_SHOWN_REASON = '下書き本文の全文が、kim の最新の承認の前の Claude の発言に見つかりません。本文を記号なし（コードブロック可）で全文表示してから承認を得てください。';
export const HEADLESS_REASON = '無人の自動進行からの社外送信は拒否しました。本文ハッシュと一致する ~/.claude/send-approvals/<sha256>.json（approvedAt・kimQuote・bodyHash）が必要です。' + ORDER_SEND_REASON;
export const CONTEXT_REASON = '送信前に宛先の履歴整合性チェックが必要です。node tools/send-context-check.mjs --channel <line|gmail|discord|beeper> --target <宛先> --text-file <送る本文> を実行してください。';
const normalize = s => typeof s === 'string' ? s.replace(/\r\n/g, '\n')
  .split('\n').map(line => line.replace(/^(?:>[ \t]?)+/, '').trimEnd())
  .filter(line => !/^[ \t]*```[^`]*$/.test(line)).join('\n')
  .replace(/\n{3,}/g, '\n\n').trim() : '';
const block = (reason = BLOCK_REASON) => ({ decision: 'block', reason });
function executedScript(args, pattern) {
  const base = value => String(value ?? '').split(/[\\/]/).at(-1).replace(/\.exe$/i, '');
  if (pattern.test(base(args[0]))) return true;
  if (!/^node(?:js)?$/i.test(base(args[0]))) return false;
  // Only Node's entry script can send. A matching string in grep arguments,
  // comments, heredoc contents, or an imported module is data, not execution.
  const entry = args.slice(1).find(arg => arg === '--' || !arg.startsWith('-'));
  return entry !== '--' && pattern.test(base(entry));
}
function workflowInput(args, name) {
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    const value = ['-f', '--field', '-F', '--raw-field'].includes(token) ? args[++i] : token.match(/^(?:-f|--field|-F|--raw-field)=(.*)$/u)?.[1];
    if (value?.startsWith(`${name}=`)) return value.slice(name.length + 1);
  }
}
export function sendTargets(input, { home = process.env.ORGIAST_HOME } = {}) {
  if (/^mcp__claude_ai_Gmail(?:_\d+)?__(send_message|reply|forward)$/.test(input?.tool_name)) {
    const a = input.tool_input ?? {};
    return [{ channel:'gmail', to:a.to, cc:a.cc, subject:a.subject, body: a.body ?? a.content ?? a.message ?? a.html_body ?? a.text ?? a.message_body }];
  }
  if (!/^(Bash|PowerShell)$/.test(input?.tool_name)) return [];
  const targets = [];
  for (const args of shellSegments(input.tool_input?.command ?? '')) {
    if (executedScript(args, /^send-ledger\.mjs$/i) && args.includes('execute')) {
      if (!args.includes('--dry-run')) targets.push({ ledgerEntryId: args[args.indexOf('execute') + 1] || '', channel: 'gmail' });
    }
    else if (executedScript(args, /^gmail-draft\.mjs$/i) && option(args, '--send')) targets.push({ draftId: option(args, '--send'), user: option(args, '--user') ?? 'seisaku-team@orgiast.jp', ackConsistency: option(args, '--ack-consistency') });
    else if (executedScript(args, /^seisaku-mail\.mjs$/i) && args.includes('send')) {
      const file = option(args, '--body-file');
      targets.push({ to:option(args,'--to'),cc:option(args,'--cc'),subject:option(args,'--subject'), body: file ? fs.readFileSync(path.resolve(input.cwd ?? process.cwd(), file), 'utf8') : '' });
    }
    else if (/^gh$/iu.test(String(args[0] ?? '').split(/[\\/]/u).at(-1).replace(/\.exe$/iu, ''))
      && args[1] === 'workflow' && args[2] === 'run' && /(?:^|[\\/])seisaku-mail\.yml$/iu.test(args[3] ?? '')
      && workflowInput(args, 'mode') === 'send') {
      const encoded = workflowInput(args, 'body_b64');
      targets.push({ to:workflowInput(args,'to'),cc:workflowInput(args,'cc'),subject:workflowInput(args,'subject'), body: encoded ? Buffer.from(encoded, 'base64').toString('utf8') : '' });
    }
    else if (executedScript(args, /^line-group-send\.mjs$/i)) {
      if (args.includes('--dry-run')) continue;
      const file = option(args, '--text-file');
      targets.push({ to:option(args,'--group'), body: file ? fs.readFileSync(path.resolve(input.cwd ?? process.cwd(), file), 'utf8') : '', channel: 'line' });
    }
    else if (executedScript(args, /^line-channel\.mjs$/i) && args.includes('--send')) {
      if (args.includes('--dry-run')) continue;
      const file = option(args, '--body-file');
      targets.push({ to:option(args,'--to'), body: file ? fs.readFileSync(path.resolve(input.cwd ?? process.cwd(), file), 'utf8') : '', channel: 'line' });
    }
    else if (executedScript(args, /^beeper-send\.mjs$/i)) {
      if (args.includes('--dry-run')) continue;
      const file = option(args, '--body-file');
      const to = option(args, '--chat');
      targets.push({ to,draftId:option(args,'--queue-id'), body: file ? fs.readFileSync(path.resolve(input.cwd ?? process.cwd(), file), 'utf8') : option(args, '--body') ?? '', channel: 'beeper', ...(args.includes('--internal-opt-in') && isInternalBeeperChat(to, { home }) ? { internalOptIn: true } : {}) });
    }
    // Repository inventory: gmail-draft --send is the sending CLI. Never exempt a
    // whole compound command just because a notification tool also appears in it.
    else if (executedScript(args, /^gmail-send\.mjs$/i)) {
      const file = option(args, '--body-file');
      targets.push({ to:option(args,'--to'),cc:option(args,'--cc'),subject:option(args,'--subject'), body: file ? fs.readFileSync(path.resolve(input.cwd ?? process.cwd(), file), 'utf8') : option(args, '--body') });
    }
  }
  return targets;
}
export function judge(input, { targets, env = process.env, home = env.ORGIAST_HOME, requireContext = false, lockProbe } = {}) {
  try {
    targets ??= sendTargets(input, { home });
    if (!targets.length) return { decision: 'pass' };
    if (targets.some(target => findSecretaryBookingUrls(target.body).length)) return block(SECRETARY_BOOKING_URL_REASON);
    let ledger;
    try { ledger = JSON.parse(fs.readFileSync(path.join(env.SEND_LEDGER_HOME || path.join(home || os.homedir(), '.claude', 'send-ledger'), 'state.json'), 'utf8')); }
    catch { /* Missing/corrupt ledger does not replace existing approval paths. */ }
    const ledgerApprovals = targets.map(target => Object.hasOwn(target, 'ledgerEntryId')
      ? findLedgerApproval({ ledger, entryId: target.ledgerEntryId })
      : target.body && !ledgerAddresses(target.bcc).length && !target.hasAttachments && (!target.channel || ['gmail', 'mail'].includes(target.channel))
        ? findLedgerApprovalByBody({ ledger, to: target.to, cc: target.cc || [], from: target.from || target.sender || target.user, subject: target.subject, bodyHash: hashBody(target.body) }) : null);
    if (ledgerApprovals.some(e => e && findSecretaryBookingUrls(e.bodyText).length)) return block(SECRETARY_BOOKING_URL_REASON);
    if (targets.some((target, i) => detectPlaceholders(target.body ?? ledgerApprovals[i]?.bodyText).hasPlaceholder)) {
      return block(PLACEHOLDER_REASON);
    }
    const ledgerIds = ledgerApprovals.filter(Boolean).map(e => e.id);
    if (new Set(ledgerIds).size !== ledgerIds.length) return block('1つの台帳承認を複数の送信には使用できません');
    if (targets.some((target, i) => Object.hasOwn(target, 'ledgerEntryId') && !ledgerApprovals[i])) return block('送信台帳の approved・verified な未使用承認がありません');
    if (ledgerApprovals.every(Boolean)) return { decision: 'pass', reason: `送信台帳の承認: ${ledgerApprovals.map(e => e.id).join(', ')}`,
      ledgerEntryIds: ledgerApprovals.filter((_e, i) => !targets[i].ledgerEntryId).map(e => e.id) };
    if (requireContext) for (const target of targets) {
        const marker = readContextMarker(normalize(target.body), home);
        if (!marker || Date.now() - Date.parse(marker.checkedAt) > MAX_MARKER_AGE_MS) return block(CONTEXT_REASON);
      }
    if (targets.every(target => target.internalOptIn === true)) return { decision: 'pass', internalOptIn: true };
    // 金さんのスマホで署名された承認（WebAuthn）。宛先・本文SHA256・期限・未使用を満たすときだけ承認。
    const signed = targets.map(target => findSignedApproval(target, { ...(home ? { home } : {}) }));
    if (signed.every(result => result.ok)) return { decision: 'pass', signedNonces: signed.map(result => result.payload.nonce) };
    const unattended = env.CLAUDE_HEADLESS === '1' || /^(?:auto-progress|auto-session)(?::|$)/.test(String(env.ORGIAST_HEADLESS_JOB || ''));
    // 署名承認が実運用に乗った（公開鍵登録済み＋管理者ロック済み）後は、AIが書けるこの2ファイルを承認として数えない。
    const aiWritableApprovals = !signedApprovalActive(home, { isLocked: lockProbe });
    if (aiWritableApprovals) {
      const markerResults = targets.map(target => validApprovalMarker(normalize(target.body), { ...(home ? { home } : {}) }));
      if (markerResults.every(result => result.ok)) return { decision: 'pass' };
      if (targets.length && targets.every(target => hasActiveHandoffApproval(target, { home }))) return { decision: 'pass' };
    }
    if (unattended) return block(HEADLESS_REASON);
    const rows = readEvidence(input);
    const latestHuman = rows.findLast(human);
    if (!latestHuman) return block(APPROVAL_MISSING_REASON);
    for (const target of targets) {
      // HUMAN-ONLY タグは送信前に外れるので、表示照合も除去後本文で行う（ハッシュ計算は触らない）。
      const body = normalize(stripHumanOnly(target.body));
      const hints = [...ledgerAddresses(target.to), ...salutationHints(body)];
      if (!approved(textOf(latestHuman), 'mail', hints)) return block(APPROVAL_MISSING_REASON);
      // Exact containment also catches edits in the middle of a long message.
      if (!body || !approvedAfter(rows, text => normalize(text).includes(body), 'mail', hints)) return block(BODY_NOT_SHOWN_REASON);
      if (target.draftId || (target.to && target.subject)) registerCard({ ...target, channel: target.channel || 'gmail', shownTo: 'user' }, { home });
    }
    return { decision: 'pass' };
  } catch { return block(); }
}
// Approval covers forwarded/quoted text too; consistency-check's mimeText strips
// quotes and must not be reused here. Ignore attachment MIME parts.
export function draftBody(payload) {
  const plain = [], html = [];
  function walk(part) {
    if (!part || part.filename) return;
    if (part.body?.data) {
      const decoded = Buffer.from(part.body.data, 'base64url').toString('utf8');
      if (part.mimeType === 'text/plain') plain.push(decoded);
      else if (part.mimeType === 'text/html') html.push(decoded);
    }
    for (const child of part.parts ?? []) walk(child);
  }
  walk(payload);
  return (plain.length ? plain : html).join('\n');
}
export async function judgeLive(input, { loadDraft, requireContext = true, consistencyCheck = assertSendConsistency, consistencyDeps = {}, appendLedger, reserveLedger, env = process.env, home = env.ORGIAST_HOME } = {}) {
  try {
    const targets = sendTargets(input, { home });
    for (const t of targets) if (t.draftId && (!t.channel || t.channel==='gmail')) {
      if (!loadDraft) {
        const { getDriveToken, driveApi } = await import('./lib/drive-auth.mjs');
        loadDraft = async ({ draftId, user }) => {
          const token = await getDriveToken({ impersonate: user, scope: 'https://www.googleapis.com/auth/gmail.readonly', signal: AbortSignal.timeout(10000) });
          const response = await driveApi(token, `https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(draftId)}?format=full`, { signal: AbortSignal.timeout(10000) });
          if(!response.ok) throw Error('下書き取得失敗');
          const draft=await response.json();
          const headers = draft.message?.payload?.headers || [];
          const bcc = headers.filter(h => h.name.toLowerCase() === 'bcc').map(h => h.value).join(', ');
          const attachment = part => Boolean(part?.filename || part?.body?.attachmentId && !/^text\//.test(part.mimeType || '') || part?.parts?.some(attachment));
          return {...gmailRow(draft.message),body:draftBody(draft.message?.payload),bcc,hasAttachments:attachment(draft.message?.payload)};
        };
      }
      const loaded=await loadDraft(t);
      if(typeof loaded==='string')t.body=loaded;else Object.assign(t,loaded);
    }
    // Missing approval/context already forbids the send. Return that decision
    // before collecting remote history so the hook cannot time out into silence.
    const approval = judge(input, { targets, requireContext, env, home });
    if (approval.decision !== 'pass') return approval;
    for(const t of targets) {
      if (t.ledgerEntryId) continue; // execute performs its own readback, exact draft check and existing Gmail send checks.
      await consistencyCheck({channel:t.channel || 'gmail',to:t.to,cc:t.cc,subject:t.subject,text:t.body,draftId:t.draftId,account:t.user,threadId:t.threadId,ackConsistency:t.ackConsistency}, {...consistencyDeps, ...(appendLedger ? {appendLedger} : {})});
    }
    for (const nonce of approval.signedNonces ?? []) consumeSignedApproval(nonce, { ...(process.env.ORGIAST_HOME ? { home: process.env.ORGIAST_HOME } : {}) });
    if (approval.ledgerEntryIds?.length) {
      if (reserveLedger) await reserveLedger(approval.ledgerEntryIds);
      else await reserveApprovals(approval.ledgerEntryIds, { home: home || os.homedir(), dir: ledgerDirectory({ home: home || os.homedir(), env }) });
    }
    return approval;
  } catch (error) { return block(error.message); }
}
export async function judgeAndTrack(input, { evaluate = judgeLive, record = queueBlockedSend } = {}) {
  const decision = await evaluate(input);
  if (decision.decision === 'block') {
    let targets = [];
    try { targets = sendTargets(input); } catch { /* retain unresolved attempt */ }
    try { record(input, targets); }
    catch { return { ...decision, reason: `${decision.reason}／送信拒否の追跡記録失敗（送信禁止のまま）` }; }
  }
  return decision;
}
if (isEntry(import.meta.url)) {
  try { const raw = await readStdinWithTimeout(4000); if (raw.trim()) outputDecision(await judgeAndTrack(JSON.parse(raw))); }
  catch { outputDecision(block()); }
}
