import { stripAiNote } from './ai-note.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isInternalBeeperChat } from './internal-senders.mjs';
import { activeRequestText, selfExecutableAction } from './ai-executable-actions.mjs';
import { detectClaims } from './action-claim.mjs';
import { parseEvidenceTags } from './action-evidence.mjs';
import { detectPromises, promiseFixHint } from './empty-promise.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_CONFIG = path.join(ROOT, 'config', 'human-ask-routes.json');
const SHARED_TICKET_DIR = 'G:\\.shortcut-targets-by-id\\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\\gb-reports\\human-ask-tickets';
const CANCEL_RE = /取り消|取消|不要です|対応は不要|追加のお願いはありません|お願いはありません/;
const SOFT_RE = /(?:お気づきの点があれば|何かあれば|ご不明点があれば).*(?:お知らせ|ご連絡)(?:ください|下さい)/;
const REQUEST_RE = new RegExp([
  '(?:送|教え|撮|用意|共有|確認|調べ|返信|連絡|記入|入力|手配|発行|依頼)(?:って|て|し)?(?:いただけ|頂け|もらえ|ください|下さい|ほしい|欲しい)',
  'いただけると助かります',
  'お願いできますか',
  'ご(?:確認|連絡|返信|共有|手配)(?:を)?(?:お願い|いただけ|ください)',
  '(?<!よろしく)(?:[一-龠ぁ-んァ-ヶA-Za-z0-9）)]+(?:を|の))お願い(?:します|いたします)',
  '(?:入稿|注文|発注|購入|申込|申し込|予約|登録|送信|アップロード|ダウンロード|送付|検索|転記|作成)(?:し|して|んで)?(?:ください|下さい|いただけ|頂け|もらえ|ほしい)',
].join('|'));

export function splitSentences(text) {
  return String(text ?? '')
    .replace(/<[^>]*>/g, ' ')
    .split(/[。！？!?\n]+/)
    .map(value => value.trim())
    .filter(Boolean);
}

function needType(sentence) {
  if (/写真|画像|銘板|スクショ|撮/.test(sentence)) return 'photo';
  if (/資料|書類|PDF|請求書|領収書|明細書/.test(sentence)) return 'document';
  if (/金額|明細|番号|\bID\b|ログインID|パスワード|型番|日時|設定|教えて|情報/i.test(sentence)) return 'info';
  return 'action';
}

export function detectAsks(text) {
  const hard = [];
  const soft = [];
  for (const sentence of splitSentences(text)) {
    const active = activeRequestText(sentence);
    if (CANCEL_RE.test(sentence) && !REQUEST_RE.test(active)) continue;
    if (SOFT_RE.test(sentence)) { soft.push({ sentence }); continue; }
    if (/^(?:よろしく)?お願い(?:します|いたします)$/.test(sentence)) continue;
    if (/^(?:ありがとう|ありがとうございました|承知|了解|報告)/.test(sentence)) continue;
    if (REQUEST_RE.test(active)) hard.push({ sentence, needType: needType(active) });
  }
  return { hard, soft };
}

export function loadRoutes(configPath = DEFAULT_CONFIG) {
  return JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
}

export function resolveTicketDir({ env = process.env, home = os.homedir() } = {}) {
  if (env.HUMAN_ASK_TICKET_DIR) return env.HUMAN_ASK_TICKET_DIR;
  if (fs.existsSync(SHARED_TICKET_DIR)) return SHARED_TICKET_DIR;
  return path.join(home, 'gb-reports', 'human-ask-tickets');
}

export function loadTickets(ids = [], dir = resolveTicketDir()) {
  return ids.map(id => {
    const raw = String(id);
    const file = /[\\/]/.test(raw) || raw.toLowerCase().endsWith('.json') ? raw : path.join(dir, `${raw}.json`);
    try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
    catch { const error = new Error(`チケットが見つかりません: ${raw}`); error.code = 'TICKET_NOT_FOUND'; error.ticketId = raw; throw error; }
  });
}

function compact(value) { return String(value ?? '').replace(/[\s、。！？!?・「」『』（）()【】［］,.;:]/g, ''); }
function compactWhitespace(value) { return stripAiNote(String(value ?? '')).text.replace(/\s/g, ''); }
function covers(ticket, sentence) {
  const ask = compact(ticket?.askText);
  const target = compact(sentence);
  
  // If askText is less than 12 characters after compacting, don't cover anything
  if (ask.length < 12) return false;
  
  // If ticket askText contains the sentence, it covers
  if (ask.includes(target)) return true;
  
  // If sentence contains the askText, check length ratio
  if (target.includes(ask)) {
    // Only cover if askText is at least 60% of the sentence length
    return ask.length >= target.length * 0.6;
  }
  
  return false;
}
function validDate(value) { const n = Date.parse(value); return Number.isFinite(n) ? n : null; }
function violation(code, message, extra = {}) { return { code, message, ...extra }; }

const SELF_EXECUTABLE_MESSAGE = 'AI が自分で実行できる作業です。自分のブラウザ・API で実行してください。試して失敗した場合は、その証跡をチケットの routes に書く';
function hasKimDirective(ticket, nowMs) {
  const directive = ticket.kimDirective;
  const at = validDate(directive?.at);
  const quote = String(directive?.quote || '').trim();
  const recipient = String(ticket.recipient || '').trim().replace(/(?:さん|様)$/, '');
  // kimDirective は金さん本人の原文の記録。第三者の発言・伝聞は指示と数えない。
  const speaker = quote.match(/^([^「」：:\n]{1,30})[：:「]/)?.[1]?.trim();
  if (speaker && !['金', '金さん', '金功勇', '金功勇さん', 'kim'].includes(speaker)) return false;
  if (directive?.by && !['kim', '金さん', '金功勇'].includes(directive.by)) return false;
  const escaped = recipient.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const namedRecipient = recipient && new RegExp(`(?<![一-龠ァ-ヶA-Za-z])${escaped}(?:さん|様|に|へ|から)`).test(quote);
  return Boolean(at && Number.isFinite(nowMs) && nowMs >= at && nowMs - at <= 86_400_000 && namedRecipient
    && /(?:して|送って|進めて|行って|頼んで|やって)もら|お願い|依頼|担当させ/.test(quote)
    && !/とのこと|と[^。]{0,30}(?:言って|話して)|そうです|らしい|という報告|取り消|頼まない|依頼しない|お願いしない/.test(quote));
}

export function humanAskMode(env = process.env) {
  if (env.HUMAN_ASK_GATE === 'warn') return 'warn';
  if (env.HUMAN_ASK_GATE === 'off') return 'off';
  return 'enforce';
}

export function unbackedClaimMode(env = process.env, now = new Date()) {
  if (['off', 'warn', 'block'].includes(env.UNBACKED_CLAIM_GATE)) return env.UNBACKED_CLAIM_GATE;
  return new Date(now).getTime() < Date.parse('2026-12-19T21:00:00+09:00') ? 'warn' : 'block';
}

export function emptyPromiseMode(env = process.env) {
  if (env.EMPTY_PROMISE_GATE === 'warn') return 'warn';
  if (env.EMPTY_PROMISE_GATE === 'off') return 'off';
  return 'enforce';
}

export function validateAsk({ text, chatID, tickets = [], routesConfig = loadRoutes(), now = new Date(), env = process.env, home, isInternalChat = isInternalBeeperChat, standing, evidence = [] } = {}) {
  const asks = detectAsks(text);
  const mode = humanAskMode(env);
  const promiseMode = emptyPromiseMode(env);
  const aiChat = (routesConfig.aiChats || []).includes(chatID);
  const promiseFindings = !aiChat && promiseMode !== 'off'
    ? detectPromises(text, { outbound: true }).empty.map(item => violation('EMPTY_PROMISE', promiseFixHint(item), { sentence: item.sentence })) : [];
  const promiseViolations = promiseMode === 'enforce' ? promiseFindings : [];
  const claimMode = unbackedClaimMode(env, now);
  const claimed = detectClaims(text, { outbound: true }).claims.filter(claim => claim.targets.length);
  const declared = [...parseEvidenceTags(text), ...(evidence || []).filter(Boolean).map(raw => ({ raw }))];
  const claimFindings = claimMode !== 'off' && claimed.length && !declared.length
    ? [violation('UNBACKED_CLAIM', '進行形・完了形の作業には [証跡: order-<PC>#<指示ID>] または [証跡: beeper#<id>] を付ける。', { sentence: claimed[0].sentence })] : [];
  const claimViolations = claimMode === 'block' ? claimFindings : [];
  const warnings = [
    ...(claimMode === 'warn' ? claimFindings : []),
    ...(promiseMode === 'warn' ? promiseFindings : []),
  ];
  if (mode === 'off') {
    const independentViolations = [...claimViolations, ...promiseViolations];
    if (!independentViolations.length) return { decision: 'pass', warned: warnings.length > 0, warnings, asks, violations: [] };
    return { decision: 'block', warned: warnings.length > 0, warnings, asks, violations: independentViolations };
  }
  if ((!asks.hard.length || aiChat) && !claimViolations.length && !promiseViolations.length) return { decision: 'pass', warned: warnings.length > 0, warnings, asks, violations: [] };
  const bodySha256 = createHash('sha256').update(String(text ?? '')).digest('hex');
  if (standing?.id && standing.approvedBy === 'kim' && standing.bodySha256 === bodySha256) {
    return { decision: 'pass', asks, violations: [], standing: standing.id };
  }
  const violations = [...claimViolations, ...promiseViolations];
  const used = new Map();
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const maxAgeMs = Number(routesConfig.ticketMaxAgeHours ?? 24) * 3_600_000;
  const internalChat = isInternalChat(chatID, { home });

  for (const ask of asks.hard) {
    const matches = tickets.filter(ticket => covers(ticket, ask.sentence));
    if (!matches.length) {
      violations.push(violation('NO_TICKET', '人に頼む前に経路の棚卸しチケットを作る：node tools/human-ask-ticket.mjs ticket new …', { sentence: ask.sentence }));
      continue;
    }
    const ticket = matches[0];
    used.set(ticket, [...(used.get(ticket) || []), ask]);
  }

  for (const ticket of tickets.filter(item => !used.has(item))) {
    const created = validDate(ticket.createdAt);
    if (ticket.chatID !== chatID || !compact(text).includes(compact(ticket.askText)) || !created || nowMs - created > maxAgeMs || created - nowMs > 60_000) {
      violations.push(violation('TICKET_MISMATCH', '宛先・依頼原文・作成時刻が一致する24時間以内のチケットを作り直す。', { ticketId: ticket.id }));
    }
  }

  for (const [ticket, covered] of used) {
    const ticketId = ticket.id;
    if (covered.length > 1) violations.push(violation('BUNDLED', '依頼を1件ずつ分け、1依頼1チケットで作り直す。', { ticketId }));
    const created = validDate(ticket.createdAt);
    if (ticket.chatID !== chatID || !compact(text).includes(compact(ticket.askText)) || !created || nowMs - created > maxAgeMs || created - nowMs > 60_000) {
      violations.push(violation('TICKET_MISMATCH', '宛先・依頼原文・作成時刻が一致する24時間以内のチケットを作り直す。', { ticketId }));
    }
    const expectedType = covered[0]?.needType || ticket.needType;
    if (ticket.needType !== expectedType) violations.push(violation('TICKET_MISMATCH', '依頼種類が本文と一致するチケットを作り直す。', { ticketId }));
    const required = routesConfig[expectedType] || [];
    const routeMap = new Map((ticket.routes || []).map(item => [item.route, item]));
    const executable = covered.some(ask => selfExecutableAction(ask.sentence));
    const attempted = (ticket.routes || []).some(item => ['browser', 'api-connector'].includes(item.route)
      && ['failed', 'blocked'].includes(item.status) && String(item.evidence || '').trim());
    if (executable && !attempted && !hasKimDirective(ticket, nowMs)) {
      violations.push(violation('SELF_EXECUTABLE', SELF_EXECUTABLE_MESSAGE, { ticketId }));
    }
    const missing = required.filter(route => !routeMap.has(route.id));
    if (missing.length) violations.push(violation('ROUTES_MISSING', `必須経路をすべて試して記録する：${missing.map(x => `${x.id}（${x.label}）`).join('、')}`, { ticketId }));
    for (const item of ticket.routes || []) {
      const bad = item.status === 'not-found' ? (!item.at || String(item.evidence || '').length < 15)
        : item.status === 'na' ? String(item.reason || '').length < 10
          : ['failed', 'blocked'].includes(item.status) && ['browser', 'api-connector'].includes(item.route)
            ? (!validDate(item.at) || String(item.evidence || '').trim().length < 15)
          : item.status === 'todo' || !['found', 'not-found', 'na'].includes(item.status);
      if (bad) violations.push(violation('ROUTE_NO_EVIDENCE', `経路 ${item.route} に日時と十分な証跡（該当なしは理由）を記録する。`, { ticketId }));
    }
    if ((ticket.routes || []).some(item => item.status === 'found')) violations.push(violation('FOUND_BUT_ASKED', '既に見つかった物を人に頼まず、その資料を使って進める。', { ticketId }));
    if (ticket.canProceedWithout !== false) violations.push(violation('CAN_PROCEED', '無くても実行できるなら人に頼まず、そのまま実行する。', { ticketId }));
    if (!ticket.preconditionOrigin || ticket.preconditionOrigin === 'self') violations.push(violation('SELF_PRECONDITION', '決定に無い前提を自分で足して人に頼まない。前提を外して進めるか、本当に危険なら金さんに はい/いいえ を1回だけ聞く。', { ticketId }));
    if (ticket.preconditionOrigin === 'decision' && (!ticket.unblocks?.source || !ticket.unblocks?.quote)) violations.push(violation('NO_DECISION_SOURCE', '決定の出典と原文をチケットに記録する。', { ticketId }));
    if (ticket.ledgerItem?.since) {
      const since = validDate(ticket.ledgerItem.since);
      const staleMs = Number(routesConfig.staleDays ?? 7) * 86_400_000;
      const reconfirmed = validDate(ticket.ledgerItem.reconfirmedAt);
      if (since && nowMs - since > staleMs && (!reconfirmed || nowMs - reconfirmed > 86_400_000 || reconfirmed - nowMs > 60_000 || !String(ticket.ledgerItem.reconfirmNote || '').trim())) {
        violations.push(violation('STALE_ITEM', '古い件は、まだ要るか・自分で進められないかを確かめ直してから依頼する。', { ticketId }));
      }
    }
    if (!internalChat) {
      const approvedAt = validDate(ticket.kimApproval?.at);
      if (!approvedAt || nowMs - approvedAt > 86_400_000 || approvedAt - nowMs > 60_000 || compactWhitespace(ticket.kimApproval?.approvedText) !== compactWhitespace(text)) {
        violations.push(violation('NO_KIM_APPROVAL', '送る本文全文を金さんに見せ、24時間以内の承認を同じ文面で記録する。', { ticketId }));
      }
    }
  }
  const blocked = violations.length > 0;
  if (blocked && mode === 'warn') return { decision: 'pass', warned: true, warnings: [...warnings, ...violations], asks, violations };
  return { decision: blocked ? 'block' : 'pass', warned: warnings.length > 0, warnings, asks, violations };
}

export function formatViolations(result) {
  if (!result?.violations?.length) return '違反なし';
  return result.violations.map(item => `- ${item.code}${item.ticketId ? ` [${item.ticketId}]` : ''}: ${item.code === 'SELF_EXECUTABLE' ? SELF_EXECUTABLE_MESSAGE : item.message}${item.sentence ? `\n  ${item.sentence}` : ''}`).join('\n');
}
