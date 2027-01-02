#!/usr/bin/env node
export const GATE_CONTRACT = {"name": "stop-gate-runner", "remedies": [{"kind": "repo-file", "ref": "tools/gate-remedies.md", "section": "stop-gate-runner"}]};
// 2026-09-06: Stop 304回中198回が再Stop、handoff-quality 78件中71件が誤爆だった。
// 9プロセスの逐次差し戻しを1回の評価・1つのblockへまとめ、userの再読を最大1回にする。
import { evaluateKimInboxRelay, commitKimInboxDelivery } from './kim-inbox-relay.mjs';
import { evaluatePastLogSearch, listPlaybookNames, classifyHandoff } from './past-log-search-gate.mjs';
import { evaluatePastSessionAbsence } from './past-session-absence-gate.mjs';
import { judgeDeliverableDriveLink, registerDeliverableCheck } from './deliverable-drive-link-gate.mjs';
import { evaluateInvitePermissions } from './hooks/discord-invite-permission-gate.mjs';
import { evaluateNoResponse } from './no-response-gate.mjs';
import { evaluateGroboRoute } from './lib/grobo-route-check.mjs';
import { applyNamedGatePolicy } from './gate-runtime.mjs';
import os from 'node:os';
import { evaluateProgressCron } from './progress-cron-gate.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addCheck } from './auto-progress.mjs';
import { isEntry } from './is-entry.mjs';
import { currentTurnAssistantText, readTranscriptContext } from './lib/assistant-text.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { runGate as evaluateQuality } from './handoff-quality-gate.mjs';
import { evaluateHandoffActionFromRaw } from './handoff-action-gate.mjs';
import { judge as judgeFullSteps } from './manual-request-fullsteps-gate.mjs';
import { judge as judgeScreenEvidence } from './manual-request-evidence-gate.mjs';
import { judge as judgeLaunchTarget } from './session-close-target-gate.mjs';
import { check as checkBranchCoverage, formatReason as branchCoverageReason } from './handoff-branch-coverage-gate.mjs';
import { evaluateInvestigation, failureReason } from './handoff-investigation-gate.mjs';
import { evaluateRecurrenceProcedure } from './recurrence-procedure-gate.mjs';
import { evaluateKaizenParallel } from './kaizen-parallel-gate.mjs';
import { evaluateHandoffRegret } from './handoff-regret-gate.mjs';
import { findHandoffWithoutInfo, formatViolationMessage as formatHandoffInfo } from './handoff-info-guard.mjs';
import { judge as judgeGhHandoff, formatReason as ghHandoffReason } from './gh-handoff-gate.mjs';
import { judge as judgeUrlAccount, formatReason as urlAccountReason } from './url-account-gate.mjs';
import { judge as judgeMessageLocator, formatReason as messageLocatorReason } from './message-locator-gate.mjs';
import { judge as judgeDecisionResearch, formatReason as decisionResearchReason } from './decision-research-gate.mjs';
import { evaluate as evaluateUnverifiedCheckable } from './unverified-checkable-fact-gate.mjs';
import { judge as judgeUserTaskDelegation, formatReason as userTaskDelegationReason } from './user-task-delegation-stop-gate.mjs';
import { configuredMode, evaluateNegativeClaimFromRaw } from './negative-claim-gate.mjs';
import { configuredMode as externalStateMode, evaluateExternalStateClaimFromRaw } from './external-state-claim-gate.mjs';
import { evaluateReportedSymptomFromRaw } from './reported-symptom-gate.mjs';
import { evaluateLaneClaimEvidence } from './lane-claim-evidence-gate.mjs';
import { evaluateLaneAbandonment } from './lane-abandonment-gate.mjs';
import { evaluateCourseCorrections } from './course-correction-gate.mjs';
import { evaluateAudit } from './handoff-audit-gate.mjs';
import { enabled as reportLengthEnabled, judgeReportLengthWithLlm } from './report-length-gate.mjs';
import { hasRequiredFooter, judgeNextAction, reportsCloseSteps, hasOpenSessionCheck, hasSessionWakeup, WATCH_REGISTRATION_CODES, footerValues, openDeadline, WAIT_CHECK_CODES } from './next-action-gate.mjs';
import { judgeSubstituteCapability } from './substitute-capability-gate.mjs';
import { judgeUserCodeInput } from './user-code-input-gate.mjs';
import { judgeUserBurden, desktopLauncherPattern } from './user-burden-gate.mjs';
import { findOutsourcedInvestigation, formatViolationMessage as formatSelfCheck, scanToolUsesFromRaw } from './self-check-before-asking-guard.mjs';
import { findLocalDocLinks, findBareLocalDocPaths, formatBarePathMessage, formatViolationMessage as formatDocLink } from './doc-link-drive-guard.mjs';
import { enabled as stopGateEnabled, progressQuestionReason, reasonFor, remainingItems, shouldBlock, shouldBlockProgressQuestion } from './stop-gate.mjs';
import { runControlGroup } from './control-group-stop-gate.mjs';
import { evaluatePrHandoff } from './pr-handoff-gate.mjs';
import { evaluateMergeHandoff } from './merge-handoff-gate.mjs';
import { currentTurnEntries, blocks } from './state-claim-evidence.mjs';
import { judgeSideEffectLeft } from './side-effect-left-gate.mjs';
import { evaluateToolStallPark } from './tool-stall-park-gate.mjs';
import { evaluateAccountLedger } from './account-ledger-gate.mjs';
import { judgeAnswerCanonical } from './answer-canonical-gate.mjs';
import { judge as judgeDeferralWait } from './deferral-wait-gate.mjs';
import { judge as judgeUrgentBlockerWait } from './urgent-blocker-wait-gate.mjs';
import { judge as judgeThirdPartyNudge } from './third-party-nudge-gate.mjs';
import { evaluateShallowAnswer } from './shallow-answer-gate.mjs';
import { judgeTurnLanguage } from './response-language-gate.mjs';
import { evaluateUnregisteredPromise } from './unregistered-promise-gate.mjs';
import { evaluateWarningWithoutLedger } from './warning-without-ledger-gate.mjs';
import { evaluateHumanInputText } from './lib/human-input-inventory.mjs';
import { evaluateSendTimingText } from './lib/send-timing.mjs';
import { appendStopLedger, registerStopViolation, CAP_CONTEXT, splitRepeatedGateBlocks } from './lib/stop-recheck.mjs';
import { stripInboxSection } from './lib/inbox-section-filter.mjs';
import { stripTrailingJournalAnswers } from './lib/strip-trailing-journal.mjs';
import { STOP_RETRY_INSTRUCTION, withStopRetryInstruction } from './lib/stop-retry-message.mjs';
import { evaluateClaudeFallbackReport } from './claude-fallback-report-gate.mjs';
import { evaluateDelegationReadback } from './delegation-readback-gate.mjs';
import { evaluatePendingDecision } from './pending-decision-ask-gate.mjs';
import { evaluateSilentCheckFailure } from './silent-check-failure-gate.mjs';
import { evaluateExternalChannelPromise } from './external-channel-unmonitored-gate.mjs';
import { buildRecord, extractPromise, ledgerFile as progressLedgerFile, readLedger, writeLedger, applyPromise, latestOpenPromises, rollingSessionFields } from './auto-progress-ledger.mjs';
import { appendInbox } from './lib/auto-progress-inbox.mjs';
import { isUnchangedPeriodicReport } from './lib/unchanged-periodic-report.mjs';
import { checkUnread } from './unread-shortcut-check.mjs';
import { evaluateProgressHandoff } from './progress-handoff-check.mjs';


const home = () => process.env.ORGIAST_HOME || process.env.USERPROFILE || process.cwd().match(/^(\/mnt\/[a-z]\/Users\/[^/]+)/i)?.[1] || os.homedir();
// 2026-11-15 kim 指示「軽い指摘は差し戻さず警告に留める」: 書式・後押し文・長さ等の軽いゲートは block せず警告だけ返す。
// 共通の再試行上限（1ターン2回）を迂回していた専用ゲート（kim-inbox-relay・成果物リンク）にも同じターン内の上限を掛ける。
export const SPECIAL_GATE_MAX_BLOCKS_PER_TURN = 2;
// Warning-only: report-length, url-account, message-locator, third-party-nudge,
// seat-name, shallow-answer, unregistered-promise, warning-without-ledger,
// silent-check-failure; piggyback hints and the retry
// preface are never independent blocking reasons. Keep permission guards and
// separately registered mail-send-approval/delete-approval/api-billing/
// app-llm-cost/lane-repair-first gates blocking, outside this rewrite budget.
export const LIGHT_GATES = ['report-length-gate', 'url-account-gate', 'message-locator-gate', 'third-party-nudge-gate', 'seat-name-gate', 'shallow-answer-gate', 'unregistered-promise-gate', 'silent-check-failure-gate', 'warning-without-ledger-gate'];
export const FORM_GATES = ['handoff-quality-gate', 'manual-request-fullsteps-gate', 'manual-request-evidence-gate', 'handoff-info-guard', 'handoff-branch-coverage-gate', 'user-burden-gate', 'handoff-investigation-gate'];
// Exempt presentation/repetition only. Permission, evidence, outstanding work and
// other operational checks must still run on automatic periodic turns.
const PERIODIC_REPORT_GATES = new Set([...FORM_GATES,
  'past-log-search-gate', 'message-locator-gate', 'handoff-regret-gate',
  'handoff-audit-gate', 'report-length-gate', 'next-action-gate', 'third-party-nudge-gate',
]);
export const RETRY_INSTRUCTION = STOP_RETRY_INSTRUCTION;
const HANDOFF_HINT = "末尾に『次に kim がすること』『この後の自動進行』『このセッション: /session-close は終わっているので、このセッションを閉じてよい / /session-close は不要なので、このセッションを閉じてよい / まだ閉じない（作業中・YYYY-MM-DD HH:MM まで待つ）』の定型文を3行で入れること。作業が終わったら /session-close は kim に頼まず自分で実行する(user が『この先はどうしたらいいの？』と聞き返した回数: 7日で9回)";

function fullStepsReason(missing) {
  return `[FULL-STEPS] 人に手作業を頼んでいますが、次が足りません: ${missing.join('・')}（§1.5.1 絶対ルール）`;
}

function screenEvidenceReason(missing) {
  return `[SCREEN-EVIDENCE] 人に手作業を頼んでいますが、画面を見た根拠（${missing.join('・')}）が不足しています。確認済み: または 未確認: の行を入れてください`;
}

export async function evaluateGates(ctx, auditOptions = {}) {
  const unchangedPeriodicReport = isUnchangedPeriodicReport({ lastUserPrompt: ctx.lastUserPrompt ?? ctx.humanText, assistantText: ctx.assistantText });
  // Meta cron turns can share currentTurnAssistantText with an older handoff.
  // This exemption concerns the final status report, not that historical text.
  const reportText = unchangedPeriodicReport ? ctx.assistantText : ctx.turnText;
  const gates = [
    ['progress-handoff-check', () => evaluateProgressHandoff(ctx, { home: home() })],
    ['response-language-gate', () => judgeTurnLanguage([...currentTurnEntries(ctx.transcriptRaw).filter(e => e.type === 'assistant').flatMap(e => blocks([e], 'text').map(b => b.text || '')), ctx.assistantText], ctx.humanText)],
    ['past-log-search-gate', () => evaluatePastLogSearch({ text: ctx.assistantText, humanText: ctx.humanText, transcriptRaw: ctx.transcriptRaw, playbookNames: listPlaybookNames(home()) })],
    ['past-session-absence-gate', () => evaluatePastSessionAbsence({ text: ctx.assistantText, humanText: ctx.humanText, transcriptRaw: ctx.transcriptRaw })],
    ['handoff-quality-gate', () => evaluateQuality({ ...ctx.input, assistant_text: ctx.assistantText, transcript_raw: ctx.transcriptRaw })],
    ['handoff-action-gate', () => evaluateHandoffActionFromRaw({ text: ctx.assistantText, transcriptRaw: ctx.transcriptRaw })],
    ['manual-request-fullsteps-gate', () => { if (desktopLauncherPattern.test(ctx.assistantText) && judgeUserBurden(ctx.assistantText, ctx.humanText).decision === 'pass') return { decision: 'pass' }; const result = judgeFullSteps(ctx.assistantText); return result.triggered && result.missing.length ? { decision: 'block', reason: fullStepsReason(result.missing), code: 'FULL-STEPS' } : { decision: 'pass' }; }],
    ['manual-request-evidence-gate', () => { const result = judgeScreenEvidence(ctx.assistantText); return result.triggered && result.missing.length ? { decision: 'block', reason: screenEvidenceReason(result.missing), code: 'SCREEN-EVIDENCE' } : { decision: 'pass' }; }],
    ['handoff-branch-coverage-gate', () => { const result = checkBranchCoverage(ctx.assistantText); return result.triggered && result.missing.length ? { decision: 'block', reason: branchCoverageReason(result.missing), code: 'BRANCH-COVERAGE' } : { decision: 'pass' }; }],
    ['handoff-investigation-gate', () => { const result = evaluateInvestigation(ctx.assistantText, { transcriptRaw: ctx.transcriptRaw }); return result.decision === 'block' ? { ...result, reason: failureReason(result.missing, result.reason), code: result.code || 'INVESTIGATION' } : result; }],
    ['shallow-answer-gate', () => evaluateShallowAnswer({ text: ctx.assistantText, transcriptRaw: ctx.transcriptRaw })],
    ['kaizen-parallel-gate', () => evaluateKaizenParallel({ humanText: ctx.humanText, assistantText: ctx.assistantText })],
    ['recurrence-procedure-gate', () => evaluateRecurrenceProcedure(ctx.assistantText)],
    ['handoff-regret-gate', () => evaluateHandoffRegret(ctx.transcriptRaw, ctx.assistantText)],
    ['handoff-info-guard', () => { const found = findHandoffWithoutInfo(ctx.assistantText); return found ? { decision: 'block', reason: formatHandoffInfo(found), code: 'HANDOFF-INFO' } : { decision: 'pass' }; }],
    ['gh-handoff-gate', () => { const result = judgeGhHandoff(ctx.assistantText); return result.triggered && result.missing.length ? { decision: 'block', reason: ghHandoffReason(), code: 'GH-HANDOFF' } : { decision: 'pass' }; }],
    ['url-account-gate', () => { const result = judgeUrlAccount(reportText); return result.triggered && result.missing.length ? { decision: 'block', reason: urlAccountReason(result.missing), code: 'URL-ACCOUNT' } : { decision: 'pass' }; }],
    ['message-locator-gate', () => { const result = judgeMessageLocator(ctx.assistantText); return result.triggered ? { decision: 'block', reason: messageLocatorReason(result.missing, result.line), code: 'MSG-LOCATOR' } : { decision: 'pass' }; }],
    ['decision-research-gate', () => { const result = judgeDecisionResearch(ctx.assistantText); return result.triggered ? { decision: 'block', reason: decisionResearchReason(result.missing), code: 'RESEARCH-FIRST' } : { decision: 'pass' }; }],
    ['unverified-checkable-fact-gate', () => evaluateUnverifiedCheckable({ text: ctx.assistantText, transcriptRaw: ctx.transcriptRaw })],
    ['grobo-route-stop', () => {
      // 受信箱も対象。途中経過や書き直し前の依頼は含めない。
      const rejects = evaluateGroboRoute(ctx.finalText ?? ctx.assistantText).findings.filter(f => f.severity === 'reject');
      if (!rejects.length) return { decision: 'pass' };
      return {
        decision: 'block', reasonCodes: rejects.map(f => f.code),
        reason: rejects.map(f => `${f.message}\n該当文: ${[...f.sentence].slice(0, 80).join('')}`).join('\n')
      };
    }],
    ['user-task-delegation', () => { const result = judgeUserTaskDelegation(ctx.assistantText); return result.triggered ? { decision: 'block', reason: userTaskDelegationReason(result.missing), code: 'USER-TASK-DELEGATION' } : { decision: 'pass' }; }],
    ['negative-claim-gate', () => { const result = evaluateNegativeClaimFromRaw({ text: ctx.assistantText, transcriptRaw: ctx.transcriptRaw }); return result.decision === 'block' && configuredMode() !== 'block' ? { ...result, decision: 'warn' } : result; }],
    ['external-state-claim-gate', () => { const result = evaluateExternalStateClaimFromRaw({ text: ctx.assistantText, transcriptRaw: ctx.transcriptRaw }); return result.decision === 'block' && externalStateMode() !== 'block' ? { ...result, decision: 'warn' } : result; }],
    ['silent-check-failure-gate', () => evaluateSilentCheckFailure(ctx.assistantText)],
    ['claude-fallback-report-gate', () => evaluateClaudeFallbackReport(ctx.assistantText)],
    ['delegation-readback-gate', () => evaluateDelegationReadback(ctx.assistantText)],
    ['control-group-gate', () => runControlGroup({ cwd: ctx.input?.cwd })],
    ['pr-handoff-gate', () => evaluatePrHandoff(ctx.assistantText)],
    ['merge-handoff-gate', () => evaluateMergeHandoff(ctx.assistantText, blocks(currentTurnEntries(ctx.transcriptRaw), 'tool_use'))],
    ['reported-symptom-gate', () => evaluateReportedSymptomFromRaw({ text: ctx.assistantText, transcriptRaw: ctx.transcriptRaw })],
    ['lane-claim-evidence-gate', () => evaluateLaneClaimEvidence(ctx, { home: home(), ...auditOptions })],
    ['lane-abandonment-gate', () => evaluateLaneAbandonment(ctx, { home: home(), ...auditOptions })],
    ['course-correction-gate', () => evaluateCourseCorrections(ctx, { home: home(), ...auditOptions })],
    // 第2段は全regexの結果確定後に評価する。
    ['handoff-audit-gate', () => evaluateAudit({ text: ctx.assistantText, transcriptRaw: ctx.transcriptRaw, sessionId: ctx.sessionId, regexBlocked: results.length > 0 }, { home: home(), ...auditOptions })],
    ['self-check-before-asking-guard', () => { const found = findOutsourcedInvestigation(reportText, scanToolUsesFromRaw(ctx.transcriptRaw)); return found ? { decision: 'block', reason: formatSelfCheck(found), code: 'SELF-CHECK' } : { decision: 'pass' }; }],
    ['pending-decision-ask-gate', () => evaluatePendingDecision(reportText)],
    ['stop-gate', () => { if (!stopGateEnabled()) return { decision: 'pass' }; const todo = shouldBlock(ctx.assistantText); const question = !todo && shouldBlockProgressQuestion(ctx.assistantText); return todo ? { decision: 'block', reason: reasonFor(remainingItems(ctx.assistantText)), code: 'remaining-todo' } : question ? { decision: 'block', reason: progressQuestionReason(), code: 'progress-question' } : { decision: 'pass' }; }],
    ['report-length-gate', () => reportLengthEnabled() ? judgeReportLengthWithLlm(ctx.assistantText, ctx.humanText) : { decision: 'pass' }],
    ['side-effect-left-gate', () => judgeSideEffectLeft(ctx.assistantText, blocks(currentTurnEntries(ctx.transcriptRaw), 'tool_use'))],
    ['tool-stall-park-gate', () => evaluateToolStallPark({ assistantText: ctx.assistantText, now: auditOptions.now })],
    ['account-ledger-gate', () => evaluateAccountLedger({ assistantText: ctx.assistantText, toolUses: blocks(currentTurnEntries(ctx.transcriptRaw), 'tool_use'), home: home() })],
    ['answer-canonical-gate', () => judgeAnswerCanonical(ctx.assistantText)],
    ['deferral-wait-gate', () => judgeDeferralWait(ctx.assistantText)],
    ['urgent-blocker-wait-gate', () => judgeUrgentBlockerWait(ctx.assistantText, { sessionId: ctx.sessionId, home: home() })],
    ['third-party-nudge-gate', () => judgeThirdPartyNudge(ctx.assistantText)],
    ['unregistered-promise-gate', () => evaluateUnregisteredPromise(ctx.assistantText, { sessionId: ctx.sessionId, transcriptRaw: ctx.transcriptRaw, home: home() })],
    ['warning-without-ledger-gate', () => evaluateWarningWithoutLedger(ctx.assistantText)],
    ['external-channel-unmonitored-gate', () => evaluateExternalChannelPromise(ctx.assistantText)],
    ['progress-cron-gate', () => evaluateProgressCron(ctx.input, { home: home() })],
    ['next-action-gate', () => judgeNextAction(ctx.assistantText, ctx.transcriptRaw, { ...ctx.input, session_id: ctx.sessionId }, { turnText: ctx.turnText })],
    ['user-code-input-gate', () => judgeUserCodeInput(ctx.assistantText)],
    ['user-burden-gate', () => judgeUserBurden(ctx.assistantText, ctx.humanText)],
    ['substitute-capability-gate', () => judgeSubstituteCapability(ctx.assistantText)],
    ['session-close-target-gate', () => judgeLaunchTarget(ctx.assistantText, blocks(currentTurnEntries(ctx.transcriptRaw), 'tool_use'))],
    ['doc-link-drive-guard', () => { const hits = findLocalDocLinks(ctx.assistantText); if (hits.length) return { decision: 'block', reason: formatDocLink(hits), code: 'DOC-LINK' }; const bare = findBareLocalDocPaths(ctx.assistantText); return bare.length ? { decision: 'block', reason: formatBarePathMessage(bare), code: 'DOC-LINK' } : { decision: 'pass' }; }],
    ['approved-send-timing-gate', () => {
      if (process.env.APPROVED_SEND_TIMING_GATE === 'off' || !evaluateSendTimingText(ctx.finalText ?? ctx.assistantText).violations.length) return { decision: 'pass' };
      return { decision: 'block', code: 'APPROVED-SEND-TIMING', reason: '承認済みの社外送信を先の日時に回していないか。承認を受けたらその場で送る。時刻を決めたのが金さん・先方なら [送信時刻: 金さん指定「原文」] / [送信時刻: 先方指定「原文」] を付ける' };
    }],
    ['human-input-inventory-gate', () => {
      if (process.env.HUMAN_INPUT_INVENTORY_GATE === 'off') return { decision: 'pass' };
      const text = ctx.finalText ?? ctx.assistantText;
      const result = evaluateHumanInputText(text);
      if (!result.detected || !result.violations.length) return { decision: 'pass' };
      const routes = result.violations.find(v => v.routes)?.routes;
      return {
        decision: 'block',
        reason: (routes ? routes + '\n' : '') + `実行できないと判明した時点で node tools/grobo-request.mjs --send --case <案件ID> --body-file <本文> を実行。送信済みなら --check-reply <id> で返答を確認。本人入力の棚卸しは node tools/human-input-inventory.mjs new … → check。棚卸し済みなら [棚卸し: case#item] を付ける`,
        code: 'HUMAN-INPUT-INVENTORY',
      };
    }],
  ];
  const results = [];
  const errors = [];
  for (const [name, evaluate] of gates) {
    if (name === 'handoff-audit-gate' || (unchangedPeriodicReport && PERIODIC_REPORT_GATES.has(name))) continue;
    try { const result = await evaluate(); if (['block', 'warn'].includes(result?.decision)) results.push({ name, ...result }); }
    catch (error) {
      errors.push(`error:${name}`);
      if (name === 'grobo-route-stop') process.stderr.write(`[${name}] ${String(error.message || error).replace(/[\r\n]+/g, ' ')}\n`);
    }
  }
  const audit = unchangedPeriodicReport
    ? { decision: 'pass', record: { skipped: 'unchanged-periodic-report', evidence: 'unchanged-periodic-report' } }
    : await gates.find(([name]) => name === 'handoff-audit-gate')[1]();
  if (['block', 'warn'].includes(audit.decision)) results.push({ name: 'handoff-audit-gate', ...audit });
  results.sort((a, b) => gates.findIndex(([name]) => name === a.name) - gates.findIndex(([name]) => name === b.name));
  return { results, errors, audit, unchangedPeriodicReport, retry: async name => ({ name, ...await gates.find(([gate]) => gate === name)[1]() }) };
}

function ledger(record) {
  appendStopLedger(record, home());
}

// A concrete completion check takes precedence over the generic session wakeup.
export function hasFutureOpenCheck(sessionId, { home: progressHome = home(), now = Date.now() } = {}) {
  return Boolean(sessionId) && readLedger(progressLedgerFile(progressHome)).some(row =>
    row.sessionId === sessionId && row.status === 'open'
    && typeof row.check === 'string' && row.check.trim()
    && Date.parse(row.deadlineAt) > now);
}

// No invented shell predicate: auto-progress-watch evaluates evidence for open rows without check.
export function ensureAutopilotCheck(input, assistantText, transcriptRaw, now = Date.now()) {
  const promise = extractPromise(assistantText);
  if (!promise) return false;
  if (hasOpenSessionCheck(input, home())) {
    const file = progressLedgerFile(home()), rows = readLedger(file);
    const active = new Set(latestOpenPromises(rows).filter(row => row.sessionId === input.session_id));
    const refreshed = rows.map(row => active.has(row) ? { ...row, ...rollingSessionFields(row, now) } : row);
    if (refreshed.some((row, i) => row.deadlineAt !== rows[i].deadlineAt || row.checkTimeoutMs !== rows[i].checkTimeoutMs)) writeLedger(file, refreshed);
    return false;
  }
  const wakeup = hasSessionWakeup(transcriptRaw, input);
  if (wakeup.cron || wakeup.scheduled) return false;
  const row = buildRecord(input, assistantText, { now });
  if (!row) throw new Error('自動進行の登録に session_id が必要です');
  Object.assign(row, { autoRegisteredCheck: true, label: [...promise].slice(0, 60).join(''),
    nextClaude: promise, deadlineAt: new Date(now + 2 * 86400000).toISOString() });
  const file = progressLedgerFile(home());
  writeLedger(file, applyPromise(readLedger(file), row));
  appendInbox(home(), row.sessionId, { source: 'stop-gate-runner',
    text: `自動進行の見張りを自動登録した: ${row.label}（期限: ${row.deadlineAt}）` });
  return true;
}

function protectAutopilot(input, text, raw, record) {
  try { record.autoRegisteredCheck = ensureAutopilotCheck(input, text, raw); }
  catch (error) {
    record.verdict = 'block'; record.reasonCodes.push('AUTOPILOT-REGISTRATION-FAILED');
    ledger(record);
    return { decision: 'block', reason: `自動進行の見張り登録に失敗しました: ${error.message}`, record };
  }
  return null;
}

export function advisoryOnlyReason(reason) {
  return typeof reason === 'string' && !reason.replace(STOP_RETRY_INSTRUCTION, '')
    .replace(/### ピギーバック・ヒント[\s\S]*$/, '').trim();
}

export async function run(input, context, auditOptions = {}) {
  // Permission failures must be checked even when the inbox has consumed the
  // rewrite budget. Never demote these or a failed watch registration.
  const finalText = input?.last_assistant_message ?? input?.assistant_text ?? context.assistantText;
  const unread = checkUnread(finalText);
  if (unread) return { decision: 'block', reason: unread, code: 'SKIPPED-VERIFICATION' };
  const invite = evaluateInvitePermissions(finalText);
  if (invite.decision === 'block') return invite;
  const result = await runWithRelay(input, context, auditOptions);
  if (result.decision !== 'block' || result.record?.reasonCodes?.includes('AUTOPILOT-REGISTRATION-FAILED')) return result;
  if (advisoryOnlyReason(result.reason)) return { record: result.record, systemMessage: result.reason };
  // One budget across inbox, deliverable and ordinary gates, even if successive
  // rewrites trigger different gates. Reuse the existing real-user turn identity.
  const capped = splitRepeatedGateBlocks({ input, gates: ['stop-gate-runner:all'], home: home(), now: auditOptions.now ?? Date.now(), max: 2 }).repeated.length;
  if (!capped) return result;
  const record = { sessionId: input?.session_id || input?.sessionId, blockedBy: [], reasonCodes: [], ...result.record, verdict: 'pass_after_cap' };
  const failure = protectAutopilot(input, input?.last_assistant_message ?? input?.assistant_text ?? context.assistantText, context.raw, record);
  if (failure) return failure;
  ledger(record);
  return { record, systemMessage: [CAP_CONTEXT, result.reason, result.systemMessage].filter(Boolean).join('\n') };
}

// 束ね処理の早期 return・例外・監視登録失敗を含め、Stop の全 block を最後に
// 共通 rollout へ通す。子ゲートで既に判定済みの block は blockedBy の名前を
// 再利用するため、KEEP_DENY の判定を失わない。
export async function applyStopRunnerPolicy(result, auditOptions = {}) {
  if (result?.decision !== 'block' || result.code === 'SKIPPED-VERIFICATION') return result;
  const names = result.record?.blockedBy?.length ? result.record.blockedBy : [result.gateName || 'stop-gate-runner'];
  const policies = await Promise.all(names.map(name => applyNamedGatePolicy(name, {
    decision: 'block', reason: result.reason,
  }, { home: home(), ...auditOptions.policyOptions })));
  if (policies.some(policy => policy.decision === 'block')) return result;
  return {
    ...result,
    decision: 'warn',
    systemMessage: [result.systemMessage, ...policies.map((policy, index) => `${names[index]}: ${policy.reason}`)].filter(Boolean).join('\n'),
  };
}

async function runWithRelay(input, context, auditOptions = {}) {
  const sessionId = input?.session_id || input?.sessionId || path.basename(input?.transcript_path || '', '.jsonl');
  input = { ...input, session_id: sessionId };
  const text = input.last_assistant_message ?? input.assistant_text ?? context.assistantText;
  try {
    const relay = evaluateKimInboxRelay(input, { home: home(), raw: context.raw, text, now: auditOptions.now ?? Date.now() });
    let relayRepeated = false;
    if (relay.decision === 'block') {
      relayRepeated = splitRepeatedGateBlocks({ input, gates: ['kim-inbox-relay'], home: home(), now: auditOptions.now ?? Date.now(), max: SPECIAL_GATE_MAX_BLOCKS_PER_TURN }).repeated.length > 0;
      if (!relayRepeated) {
        const record = { sessionId, verdict: 'block', blockedBy: ['kim-inbox-relay'], reasonCodes: [relay.code] };
        ledger(record);
        return { ...relay, record };
      }
      ledger({ sessionId, verdict: 'warn_repeat', blockedBy: [], warned: ['kim-inbox-relay'], reasonCodes: [relay.code] });
    }
    const noResponse = evaluateNoResponse({
      transcriptRaw: context.raw,
      stopHookActive: input.stop_hook_active,
      lastAssistantMessage: input.last_assistant_message ?? input.assistant_text,
    });
    const name = 'no-response-gate';
    const policy = noResponse.decision === 'block'
      ? await applyNamedGatePolicy(name, noResponse, { home: home(), ...auditOptions.policyOptions })
      : noResponse;
    if (policy.decision === 'block') {
      const record = { sessionId, verdict: 'block', blockedBy: [name], reasonCodes: [policy.code] };
      ledger(record);
      return { ...policy, record };
    }
    const result = await runOtherGates(input, context, auditOptions);
    if (policy.decision === 'warn') {
      result.systemMessage = [result.systemMessage, policy.reason].filter(Boolean).join('\n');
    }
    if (result.decision !== 'block' && !relayRepeated) commitKimInboxDelivery(home(), sessionId, relay.receipts, auditOptions.now ?? Date.now());
    if (relayRepeated && result.decision !== 'block') return { ...result, systemMessage: [`kim-inbox-relay（同じターンで上限超えのため警告のみ）: ${relay.reason || relay.code}`, result.systemMessage].filter(Boolean).join('\n') };
    return result;
  } catch (error) {
    return { decision: 'block', reason: 'kim-inbox-relay: 受信箱の配達記録を確認できません。ローカル台帳を修復して再試行してください。' };
  }
}

async function runOtherGates(input, context, auditOptions = {}) {
  const sessionId = input?.session_id || input?.sessionId || path.basename(input?.transcript_path || '', '.jsonl');
  input = { ...input, session_id: sessionId };
  const assistantText = input?.last_assistant_message ?? input?.assistant_text ?? context.assistantText;
  // 受信箱節は kim-inbox-relay が処理済み。他ゲートの走査対象から除外（kim 2026-11-15）
  const gateText = stripInboxSection(assistantText);
  // Deterministic permission guard: enforce before retry/close bypasses and rollout demotion.
  const invite = evaluateInvitePermissions(gateText);
  if (invite.decision === 'block') return invite;
  const base = { sessionId, blockedBy: [], reasonCodes: [], excerpt: String(assistantText || '').slice(0, 200) };
  const deliverable = judgeDeliverableDriveLink({ text: gateText || '', toolUses: blocks(currentTurnEntries(context.raw), 'tool_use') });
  const streak = registerDeliverableCheck({ home: home(), sessionId, blocked: deliverable.decision === 'block' });
  if (deliverable.decision === 'block' && !streak.capped && splitRepeatedGateBlocks({ input, gates: ['deliverable-drive-link-gate'], home: home(), now: auditOptions.now ?? Date.now(), max: SPECIAL_GATE_MAX_BLOCKS_PER_TURN }).repeated.length) streak.capped = true;
  if (deliverable.decision === 'block') {
    const record = { ...base, verdict: streak.capped ? 'pass_cap' : 'block', blockedBy: ['deliverable-drive-link-gate'], reasonCodes: [deliverable.code], sameTextRetries: streak.count };
    if (streak.capped) {
      const failure = protectAutopilot(input, assistantText, context.raw, record);
      if (failure) return failure;
    }
    ledger(streak.capped ? { ...record, verdict: 'deliverable-cap' } : record);
    return streak.capped
      ? { record, systemMessage: 'deliverable-drive-link-gate: 3回書き直しても Drive URL がありません' }
      : { record, decision: 'block', reason: withStopRetryInstruction(deliverable.reason) };
  }
  if (!assistantText) { const record = { ...base, verdict: 'skipped', reasonCodes: [context.reason || 'no-assistant-text'] }; ledger(record); return { record }; }
  // session-close SKILL.md §7.1 の閉じ際3行は、それ自体が user への次の一手の指示なので手渡し系ゲートを適用しない。
  // 適用すると「ルール通りに閉じる」だけで FULL-STEPS／INVESTIGATION／USER-BURDEN が発火して余分な1ターンを強制し、
  // タブが開いている限りプロセスが会話ログを書き戻して退避済みセッションが一覧に復活する
  // （[[feedback-close-session-then-keep-talking-recreates-jsonl]]）。
  if (reportsCloseSteps(assistantText) && evaluateRecurrenceProcedure(gateText).decision === 'pass'
    && evaluateProgressHandoff({ assistantText, transcriptRaw: context.raw,
    humanText: context.humanText, lastUserPrompt: context.lastUserPrompt }, { home: home() }).decision === 'pass') {
    const record = { ...base, verdict: 'pass', reasonCodes: ['close-steps'], auditEvidence: 'close-steps' };
    const failure = protectAutopilot(input, assistantText, context.raw, record);
    if (failure) return failure;
    ledger(record);
    return { record };
  }
  const transcriptTurnText = currentTurnAssistantText(context.raw);
  const turnText = transcriptTurnText.includes(assistantText) ? transcriptTurnText : [transcriptTurnText, assistantText].filter(Boolean).join('\n\n');
  const evaluated = await evaluateGates({ input, finalText: assistantText, assistantText: gateText, turnText: stripInboxSection(turnText), humanText: context.humanText, lastUserPrompt: context.lastUserPrompt, transcriptRaw: context.raw, sessionId }, auditOptions);
  const audit = evaluated.audit;
  const warnings = [];
  const effective = [];
  const repeatedGates = [];
  const policyResults = await Promise.all(evaluated.results.map(result => applyNamedGatePolicy(result.name, result, { home: home(), retry: () => evaluated.retry(result.name), ...auditOptions.policyOptions })));
  for (const value of policyResults) {
    if (value.decision === 'block' && value.name === 'grobo-route-stop'
      && splitRepeatedGateBlocks({ input, gates: [value.name], home: home(), now: auditOptions.now }).repeated.length) {
      repeatedGates.push(value.name);
      warnings.push(`${value.name}（同じターンのため警告のみ）: ${value.reason}`);
    } else if (value.decision === 'block') effective.push(value);
    else if (value.decision === 'warn') warnings.push(`${value.name}: ${value.reason}`);
  }
  const handoffKind = classifyHandoff(assistantText);
  const demoted = handoffKind === 'manual-steps' ? [] : effective.filter(({ name }) => FORM_GATES.includes(name)).map(({ name }) => name);
  let remaining = effective.filter(({ name }) => !demoted.includes(name));
  const light = remaining.filter(({ name }) => LIGHT_GATES.includes(name));
  for (const value of light) warnings.push(`${value.name}（軽い指摘・警告のみ）: ${value.reason}`);
  remaining = remaining.filter(({ name }) => !LIGHT_GATES.includes(name));
  evaluated.results = remaining;
  const warnedGates = light.map(({ name }) => name);
  // 先行 gate が発火して第2段を飛ばしたのに、policy/demote で全て無効化された場合は、監査を素通りさせず第2段を改めて評価する。
  if (audit.record.skipped === 'regex-blocked' && !evaluated.results.length) {
    const second = await evaluateAudit({ text: assistantText, transcriptRaw: context.raw, sessionId, regexBlocked: false }, { home: home(), ...auditOptions });
    if (second.decision === 'block') evaluated.results.push({ name: 'handoff-audit-gate', ...second });
  }
  const systemMessage = warnings.length ? warnings.join('\n') : undefined;
  if (warnedGates.length) base.warned = warnedGates;
  const blockedBy = evaluated.results.map(({ name }) => name);
  const codesFor = ({ reasonCodes, code, name }) => reasonCodes || [code || name];
  const reasonCodes = [...new Set(evaluated.results.flatMap(codesFor)), ...evaluated.errors];
  // Watch registration is repaired by the runner, never charged to the rewrite budget.
  const retryResults = evaluated.results.filter(result => codesFor(result).some(code => !WATCH_REGISTRATION_CODES.has(code)));
  // 同じ本文の再試行で警告へ移したゲートも署名に残す。署名が変わると
  // registerStopViolation が別 hook の同時実行とみなし、再試行を数えない。
  const retryBlockedBy = retryResults.map(({ name }) => name);
  const retryReasonCodes = retryResults.flatMap(codesFor).filter(code => !WATCH_REGISTRATION_CODES.has(code));
  const cap = retryBlockedBy.length ? registerStopViolation({ input, assistantText, blockedBy: retryBlockedBy.concat(repeatedGates), reasonCodes: retryReasonCodes, home: home() }) : { retryCap: false, sameTextRetries: 0 };
  // Keep the caller-facing verdict compatible; the ledger records the new
  // operational outcome separately so nightly metrics can count it.
  let verdict = cap.retryCap ? 'retry-cap' : retryBlockedBy.length ? 'block' : 'pass';
  let autoRegisterError;
  let preservedOpenCheck = false;
  // Once only a warning remains, repair the watch immediately rather than
  // waiting for a rewrite cap that warning-only gates can no longer reach.
  if ((cap.retryCap || !retryBlockedBy.length) && reasonCodes.some(code => WAIT_CHECK_CODES.has(code))) {
    try {
      if (hasFutureOpenCheck(sessionId, { now: auditOptions.now ?? Date.now() })) {
        preservedOpenCheck = true;
        verdict = 'pass';
      } else {
        const purpose = String(assistantText).match(/^\s*(?:\*\*)?\[本セッションの目的\](?:\*\*)?[ \t]*([^\r\n]+)(?:\r?\n|$)/)?.[1]?.trim();
        const label = purpose || [...String(context.lastUserPrompt || context.humanText || '')].slice(0, 60).join('');
        const deadline = new Date(Math.max(openDeadline(footerValues(stripTrailingJournalAnswers(assistantText))?.session)?.getTime() || Date.now() + 24 * 3600000, Date.now() + 6 * 3600000)).toISOString();
        const script = fileURLToPath(new URL('./session-progress-check.mjs', import.meta.url)).replaceAll('\\', '/');
        // Double quotes work in both cmd.exe and the check executor's Bash shell.
        // Reject shell metacharacters that still expand within double quotes.
        if (/["$`%!\r\n]/.test(script) || !/^[a-zA-Z0-9_-]+$/.test(sessionId)) throw new Error('台帳チェックのパスまたは session ID が不正です');
        await (auditOptions.addCheck || addCheck)({
          autoRegisteredCheck: true, timeout: 120, transcriptPath: input.transcript_path || input.transcriptPath || '',
          session: sessionId, label: `自動登録: ${label || sessionId}`, deadline,
          check: `node "${script}" --session "${sessionId}"`,
          nextClaude: 'このセッションの未完了の約束（この後の自動進行の行）を進め、結果を kim に報告する',
          home: home(), cwd: input.cwd || path.dirname(path.dirname(script)),
        });
        verdict = 'pass_after_autoregister';
      }
    } catch (error) {
      verdict = 'block';
      reasonCodes.push('AUTOPILOT-REGISTRATION-FAILED');
      autoRegisterError = `待機チェックの台帳への自動登録に失敗しました: ${error.message}`;
    }
  }
  const capMessage = preservedOpenCheck ? '既存の完了チェックを維持しました。' : verdict === 'pass_after_autoregister' ? '待機チェックを台帳へ自動登録しました。' : cap.retryCap && verdict !== 'block' ? `${CAP_CONTEXT} 残存コード: ${reasonCodes.join(', ')}` : undefined;
  const record = { ...base, verdict, blockedBy, reasonCodes, demoted, handoffKind, unchangedPeriodicReport: evaluated.unchangedPeriodicReport, retryCap: cap.retryCap, sameTextRetries: cap.sameTextRetries ?? 0, auditEvidence: audit.record.evidence };
  if (verdict !== 'block') {
    const failure = protectAutopilot(input, assistantText, context.raw, record);
    if (failure) return failure;
  }
  ledger(verdict === 'retry-cap' ? { ...record, verdict: 'pass_after_cap', runnerVerdict: verdict } : { ...record, ...(autoRegisterError ? { autoRegisterError } : {}) });
  if (verdict !== 'block') return { record, ...((capMessage || systemMessage) ? { systemMessage: [capMessage, systemMessage].filter(Boolean).join('\n') } : {}) };
  const sections = autoRegisterError ? [autoRegisterError] : [];
  let formAdded = false;
  for (const { name, reason } of evaluated.results) {
    if (!FORM_GATES.includes(name)) { sections.push(`### ${name}\n- ${reason}`); continue; }
    if (formAdded) continue;
    formAdded = true;
    const summaries = evaluated.results.filter(r => FORM_GATES.includes(r.name)).map(r => `- ${r.name}: ${String(r.reason || '').split(/\r?\n/).slice(0, 2).map(line => line.slice(0, 200)).join(' ')}`);
    sections.push(`### 手渡しの形式（1回の書き直しでまとめて直す）\n${summaries.join('\n')}`);
  }
  if (!evaluated.unchangedPeriodicReport && !blockedBy.includes('next-action-gate') && !hasRequiredFooter(stripTrailingJournalAnswers(assistantText))) sections.push(`### ピギーバック・ヒント\n- ${HANDOFF_HINT}`);
  // A remaining operational violation can still block, without demanding that
  // the previous summary, questions or instructions be repeated in full.
  const reason = evaluated.unchangedPeriodicReport
    ? `指摘された問題だけを修正する。状態が変わらなければ「変化なし」の1行だけとし、確認事項・本文・手順・別件一覧は再掲しない。\n\n${sections.join('\n\n')}`
    : withStopRetryInstruction(sections.join('\n\n'));
  return { decision: 'block', reason, record, ...(systemMessage ? { systemMessage } : {}) };
}

async function main() {
  try {
    const raw = await readStdinWithTimeout();
    if (!raw.trim()) return;
    let input; try { input = JSON.parse(raw); } catch { ledger({ sessionId: '', verdict: 'skipped', blockedBy: [], reasonCodes: ['invalid-json'], excerpt: raw.slice(0, 200) }); return; }
    const context = readTranscriptContext(input?.transcript_path);
    const result = await applyStopRunnerPolicy(await run(input, context));
    if (result.decision === 'block') process.stdout.write(JSON.stringify({ decision: 'block', reason: result.reason, ...(result.systemMessage ? { systemMessage: result.systemMessage } : {}) }) + '\n');
    else if (result.systemMessage) process.stdout.write(JSON.stringify({ systemMessage: result.systemMessage }) + '\n');
  } catch { /* 1本の例外で Claude の応答を止めないため、ランナー全体も fail-open。 */ }
}

if (isEntry(import.meta.url)) await main();
