// Pure logic for send-unblock tickets. All I/O is supplied by the caller.
import { createHash } from 'node:crypto';
import { addresses, orgDomains } from './send-consistency.mjs';

export const STAGES = ['blocked', 'proposed', 'confirm_requested', 'approved', 'sent', 'verified', 'duplicate', 'withdrawn', 'needs_confirm'];
export const PENDING_STAGES = new Set(['blocked', 'proposed', 'confirm_requested', 'approved', 'sent', 'needs_confirm']);
export const DEFAULT_ROUTES = ['grobo-card', 'gmail-key', 'fuwa-dwd', 'other-pc', 'owner-direct'];
export const ROUTE_PRIORITY = { 'grobo-card': 0, 'gmail-key': 1, 'fuwa-dwd': 2, 'other-pc': 3, 'owner-direct': 4 };

const iso = now => new Date(now).toISOString();
const minute = 60000;

export function emptyTickets() {
  return { version: 1, items: {} };
}

export function safeKey(key) {
  return String(key || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 16);
}

export function ticketId(key) {
  return `ub-${safeKey(key)}`;
}

export function bodyHash(body) {
  return createHash('sha256').update(String(body || ''), 'utf8').digest('hex');
}

export function createTicket({ key, ledgerId, draftId, recipients, owner, gate, codes, reason, now, extraRoutes }) {
  const id = ticketId(key);
  const routes = {};
  for (const name of [...DEFAULT_ROUTES, ...(extraRoutes || [])]) {
    routes[name] = { state: 'unchecked' };
  }
  return {
    id, key, ledgerId: ledgerId || null, draftId: draftId || null,
    recipients: recipients || [], owner, gate, codes: codes || [], reason,
    createdAt: iso(now), updatedAt: iso(now),
    stage: 'blocked', routes, sent: {}, claims: {}, chases: [], history: [{ at: iso(now), stage: 'blocked', by: owner }],
  };
}

// Idempotent ticket start: returns the existing unfinished ticket for the same key,
// or creates one. Never re-creates after the ticket reached a final stage.
export function startTicket(tickets, { key, ledgerId, draftId, recipients, owner, gate, codes, reason, now, extraRoutes }) {
  const id = ticketId(key);
  const existing = tickets.items[id];
  if (existing && !['verified', 'withdrawn', 'duplicate'].includes(existing.stage)) {
    return { ticket: existing, created: false };
  }
  const ticket = createTicket({ key, ledgerId, draftId, recipients, owner, gate, codes, reason, now, extraRoutes });
  tickets.items[id] = ticket;
  return { ticket, created: true };
}

export function proposeTicket(ticket, { fix, by, at, fixedBodyHash }) {
  if (ticket.stage !== 'blocked' && ticket.stage !== 'proposed') throw Error('blockedかproposedだけ提案できます');
  return { ...ticket, stage: 'proposed', updatedAt: iso(at),
    proposal: { fix, by, at: iso(at), fixedBodyHash: fixedBodyHash || null },
    history: [...ticket.history, { at: iso(at), stage: 'proposed', by }] };
}

export function confirmTicket(ticket, { channel, shownMessageID, at, codes }) {
  const listedCodes = codes && codes.length ? codes : [...ticket.codes];
  return { ...ticket, stage: 'confirm_requested', updatedAt: iso(at),
    confirm: { shownAt: iso(at), channel, shownMessageID, listedCodes },
    history: [...ticket.history, { at: iso(at), stage: 'confirm_requested', by: ticket.owner }] };
}

const OVERRIDE_PATTERNS = [
  /チェックを承知で送れ/,
  /チェック無視して送って/,
  /それでも送って/,
  /今すぐ絶対におくれ/,
  /鍵[でを]ふわがおくれ/,
  /鍵[でを].*おくれ/,
  /承知の上で送って/,
];

export function isOverrideQuote(quote) {
  return OVERRIDE_PATTERNS.some(p => p.test(String(quote || '')));
}

export function isKim(by) {
  return /^(?:kim|金)$/i.test(String(by || '').trim());
}

export function classifyTier(quote, ticket, at) {
  const a = isOverrideQuote(quote);
  const b = ticket.confirm?.shownAt && new Date(ticket.confirm.shownAt).getTime() < new Date(at).getTime();
  const c = isKim(ticket.owner) || false; // --by is matched in CLI
  // For classifyTier called from approve, 'by' is passed separately
  // Here we check conditions a, b; c is checked with the by parameter
  if (a && b) return 'override'; // c checked in CLI
  return 'normal';
}

export function approveTicket(ticket, { tier, by, at, chatID, messageID, quote, acknowledged }) {
  if (ticket.stage !== 'confirm_requested' && ticket.stage !== 'approved') throw Error('confirm_requestedかapprovedだけ承認できます');
  const requiresRecheck = tier === 'normal';
  return { ...ticket, stage: 'approved', updatedAt: iso(at),
    approval: { tier, by, at: iso(at), chatID, messageID, quote, acknowledged: acknowledged || [], requiresRecheck },
    history: [...ticket.history, { at: iso(at), stage: 'approved', by }] };
}

export function canSend(ticket, recipient, sentCount, claimTtlMinutes, now) {
  if (sentCount === undefined || sentCount === null) {
    return { ok: false, code: 'NO_SENT_COUNT', reason: '送る直前に送信済みフォルダを数えること' };
  }
  if (sentCount >= 1) {
    return { ok: false, code: 'ALREADY_SENT', reason: `送信済みフォルダに ${sentCount} 通あり。送らない` };
  }
  const approved = new Set(addresses(ticket.recipients));
  const targets = addresses(recipient), [address] = targets;
  if (approved.size && (!approved.has(address) || targets.length !== 1)) {
    return { ok: false, code: 'RECIPIENT_NOT_APPROVED', reason: '承認された宛先ではありません。宛先の変更は承認のやり直しが必要です' };
  }
  const sent = Object.keys(ticket.sent || {});
  const sentTo = sent.find(to => addresses(to).some(previous => previous !== address
    && (!approved.has(address) || !approved.has(previous))));
  if (sentTo && ticket.approval?.tier !== 'override') {
    return { ok: false, code: 'INTENT_ALREADY_SENT', reason: `この用件は既に ${sentTo} へ送信済みです。宛先変更後の再送には明示の承認が必要です` };
  }
  if (ticket.stage !== 'approved') {
    return { ok: false, code: 'NOT_APPROVED', reason: '承認されていません' };
  }
  const recorded = sent.find(to => addresses(to).includes(address));
  if (recorded) {
    const s = ticket.sent[recorded];
    return { ok: false, code: 'ALREADY_RECORDED', reason: `送信済み（${s.messageId}・${s.at}・${s.trigger}）` };
  }
  const domains = orgDomains(recipient);
  for (const [to, claim] of Object.entries(ticket.claims || {})) {
    if (!addresses(to).includes(address) && ![...orgDomains(to)].some(d => domains.has(d))) continue;
    const claimAge = new Date(now).getTime() - new Date(claim.at).getTime();
    if (claimTtlMinutes > 0 && claimAge < claimTtlMinutes * minute) {
      return { ok: false, code: 'CLAIM_ACTIVE', reason: `送信中: ${claim.trigger} が ${claim.at} に着手` };
    }
  }
  return { ok: true, claim: { at: iso(now), by: ticket.owner, trigger: 'pending' } };
}

export function sentTicket(ticket, recipient, messageId, trigger, at) {
  if (ticket.sent[recipient]) throw Object.assign(Error(`既に記録済み: ${recipient}`), { code: 'DUPLICATE' });
  const sent = { ...ticket.sent, [recipient]: { messageId, at: iso(at), trigger } };
  const updated = { ...ticket, sent, updatedAt: iso(at),
    history: [...ticket.history, { at: iso(at), stage: 'sent', by: ticket.owner }] };
  // Clear the claim
  if (updated.claims?.[recipient]) {
    const claims = { ...updated.claims };
    delete claims[recipient];
    updated.claims = claims;
  }
  // Check if all recipients have been sent
  const allSent = ticket.recipients.every(r => updated.sent[r]);
  if (allSent && ticket.stage !== 'verified' && ticket.stage !== 'duplicate') {
    updated.stage = 'sent';
  }
  return updated;
}

export function verifyTicket(ticket, counts, at) {
  const recipients = ticket.recipients;
  const duplicates = recipients.filter(r => (counts[r] || 0) >= 2);
  const zeros = recipients.filter(r => (counts[r] || 0) === 0);
  if (duplicates.length) {
    return { stage: 'duplicate', verdict: 'duplicate',
      ticket: { ...ticket, stage: 'duplicate', updatedAt: iso(at),
        verify: { at: iso(at), counts },
        history: [...ticket.history, { at: iso(at), stage: 'duplicate', by: ticket.owner }] } };
  }
  if (zeros.length) {
    return { stage: 'sent', verdict: 'incomplete',
      ticket: { ...ticket, updatedAt: iso(at),
        verify: { at: iso(at), counts },
        history: [...ticket.history, { at: iso(at), stage: 'sent', by: ticket.owner }] } };
  }
  return { stage: 'verified', verdict: 'verified',
    ticket: { ...ticket, stage: 'verified', updatedAt: iso(at),
      verify: { at: iso(at), counts },
      history: [...ticket.history, { at: iso(at), stage: 'verified', by: ticket.owner }] } };
}

export function withdrawTicket(ticket, reason, by, at) {
  return { ...ticket, stage: 'withdrawn', updatedAt: iso(at),
    history: [...ticket.history, { at: iso(at), stage: 'withdrawn', by }],
    chases: [...ticket.chases, { at: iso(at), from: ticket.owner, to: 'withdrawn', reason }] };
}

export function routeVerdict(ticket) {
  const routes = ticket.routes || {};
  const entries = Object.entries(routes);
  const ok = entries.filter(([, r]) => r.state === 'ok');
  const unchecked = entries.filter(([, r]) => r.state === 'unchecked');
  const ng = entries.filter(([, r]) => r.state === 'ng');

  if (ok.length) {
    const best = bestRoute(ticket);
    return { verdict: 'ready', best, unchecked: unchecked.map(([n]) => n) };
  }
  if (unchecked.length) {
    return { verdict: 'unchecked', best: null, unchecked: unchecked.map(([n]) => n) };
  }
  return { verdict: 'none', best: null, unchecked: [],
    ngEvidence: Object.fromEntries(ng.map(([n, r]) => [n, r.evidence || '証拠なし'])) };
}

export function bestRoute(ticket) {
  const routes = ticket.routes || {};
  const ok = Object.entries(routes).filter(([, r]) => r.state === 'ok');
  if (!ok.length) return null;
  ok.sort((a, b) => {
    const etaA = a[1].etaMinutes ?? 999;
    const etaB = b[1].etaMinutes ?? 999;
    if (etaA !== etaB) return etaA - etaB;
    const prioA = ROUTE_PRIORITY[a[0]] ?? 99;
    const prioB = ROUTE_PRIORITY[b[0]] ?? 99;
    return prioA - prioB;
  });
  return ok[0][0];
}

export function updateRoute(ticket, name, state, evidence, by, at) {
  if (!ticket.routes[name]) throw Error(`経路がありません: ${name}`);
  if (state === 'unchecked') throw Error('uncheckedには戻せません');
  if (state === 'ng' && !evidence) throw Object.assign(Error('ngには証拠が必要です'), { code: 'NG_NO_EVIDENCE' });
  const routes = { ...ticket.routes, [name]: { state, evidence: evidence || null, by, checkedAt: iso(at), etaMinutes: ticket.routes[name].etaMinutes } };
  return { ...ticket, routes, updatedAt: iso(at),
    history: [...ticket.history, { at: iso(at), stage: ticket.stage, by, route: { name, state } }] };
}

// Claim management for double-send prevention
export function claimSend(ticket, recipient, by, trigger, at) {
  const claims = { ...(ticket.claims || {}), [recipient]: { at: iso(at), by, trigger } };
  return { ...ticket, claims, updatedAt: iso(at) };
}

export function overrideEvidence(ticket) {
  if (ticket.approval?.tier !== 'override') return null;
  return {
    by: ticket.approval.by,
    at: ticket.approval.at,
    chatID: ticket.approval.chatID,
    messageID: ticket.approval.messageID,
    quote: ticket.approval.quote,
  };
}

export function sweep(tickets, ledgerState, now, cfg = {}) {
  const staleMinutes = cfg.staleMinutes || 30;
  const routeCheckMinutes = cfg.routeCheckMinutes || 10;
  const claimTtlMinutes = cfg.claimTtlMinutes || 10;
  const ladder = cfg.ladder || ['owner', 'fuwa', 'grobo'];
  const actions = [];
  const nowMs = new Date(now).getTime();
  const ledgerItems = Object.values(ledgerState?.items || {});
  const ticketItems = Object.values(tickets.items || {});

  // 1. Stale unfinished tickets
  for (const ticket of ticketItems) {
    if (!PENDING_STAGES.has(ticket.stage)) continue;
    const updatedMs = new Date(ticket.updatedAt).getTime();
    if (nowMs - updatedMs >= staleMinutes * minute) {
      // The ladder is ['owner','fuwa','grobo'] where 'owner' is the slot the
      // current executor (whatever seat) occupies. Any owner not literally in the
      // ladder (e.g. cr568) maps to the leading 'owner' slot.
      const currentIdx = ladder.indexOf(ticket.owner);
      const position = currentIdx >= 0 ? currentIdx : 0;
      const nextOwner = position < ladder.length - 1 ? ladder[position + 1] : ladder[position];
      const action = { type: 'chase', id: ticket.id, from: ticket.owner, to: nextOwner,
        reason: `${staleMinutes}分以上動きなし` };
      actions.push(action);
    }
  }

  // 1b. Route check sweep
  for (const ticket of ticketItems) {
    if (!PENDING_STAGES.has(ticket.stage)) continue;
    if (ticket.stage !== 'blocked' && ticket.stage !== 'proposed') continue;
    const createdMs = new Date(ticket.createdAt).getTime();
    const routes = ticket.routes || {};
    const unchecked = Object.entries(routes).filter(([, r]) => r.state === 'unchecked');
    const okEntries = Object.entries(routes).filter(([, r]) => r.state === 'ok');

    // route-chase: unchecked routes remaining after routeCheckMinutes
    if (unchecked.length && nowMs - createdMs >= routeCheckMinutes * minute) {
      const lastRouteChase = ticket.chases.filter(c => c.reason === 'route-unchecked').at(-1);
      const lastChaseMs = lastRouteChase ? new Date(lastRouteChase.at).getTime() : 0;
      if (!lastRouteChase || nowMs - lastChaseMs >= 10 * minute) {
        actions.push({ type: 'route-chase', id: ticket.id, unchecked: unchecked.map(([n]) => n) });
      }
    }

    // route-ready-idle: ok routes exist but stage hasn't advanced
    if (okEntries.length && ticket.stage !== 'confirm_requested') {
      const firstOkAt = Math.min(...okEntries.map(([, r]) => new Date(r.checkedAt || ticket.createdAt).getTime()));
      if (nowMs - firstOkAt >= routeCheckMinutes * minute) {
        const lastReadyChase = ticket.chases.filter(c => c.reason === 'route-ready-idle').at(-1);
        const lastChaseMs = lastReadyChase ? new Date(lastReadyChase.at).getTime() : 0;
        if (!lastReadyChase || nowMs - lastChaseMs >= 10 * minute) {
          actions.push({ type: 'route-ready-idle', id: ticket.id, route: bestRoute(ticket) });
        }
      }
    }
  }

  // 2. Ledger entries approved but unsent without tickets
  const PENDING_LEDGER = new Set(['approved', 'executing', 'sent_unverified', 'blocked']);
  for (const entry of ledgerItems) {
    if (!PENDING_LEDGER.has(entry.status)) continue;
    if (entry.sent?.messageId) continue;
    const approvalMs = new Date(entry.approval?.approvalAt || entry.createdAt).getTime();
    if (nowMs - approvalMs < staleMinutes * minute) continue;
    const existingTicket = ticketItems.find(t => t.ledgerId === entry.id);
    if (existingTicket) continue;
    actions.push({ type: 'start', key: entry.id, ledgerId: entry.id, stage: 'blocked' });
  }

  // 3. needs_full_text (no full-text approval): ticket with needs_confirm stage.
  //    No send — only the card-confirmation procedure.
  for (const entry of ledgerItems) {
    if (entry.status !== 'needs_full_text') continue;
    const existingTicket = ticketItems.find(t => t.ledgerId === entry.id);
    if (existingTicket) continue;
    actions.push({ type: 'start', key: entry.id, ledgerId: entry.id, stage: 'needs_confirm' });
  }

  // 3. Clear expired claims
  for (const ticket of ticketItems) {
    if (!ticket.claims) continue;
    for (const [recipient, claim] of Object.entries(ticket.claims)) {
      if (nowMs - new Date(claim.at).getTime() >= claimTtlMinutes * minute) {
        // claim expired - this is handled in canSend, not here
      }
    }
  }

  return actions;
}

// Apply sweep side-effects with injected I/O. Returns the actions for reporting.
export async function runSweep({ tickets, ledger, now, cfg = {}, writeOutbox, saveTickets }) {
  const actions = sweep(tickets, ledger, now, cfg);
  const ledgerItems = Object.values(ledger?.items || {});
  for (const action of actions) {
    const ticket = tickets.items[action.id];
    if (action.type === 'chase' && ticket) {
      const updated = { ...ticket, owner: action.to, updatedAt: iso(now),
        chases: [...(ticket.chases || []), { at: iso(now), from: action.from, to: action.to, reason: action.reason }] };
      tickets.items[action.id] = updated;
      await writeOutbox(`${action.id}.md`, buildChaseOutbox(updated, now));
    } else if (action.type === 'route-chase' && ticket) {
      ticket.chases = [...(ticket.chases || []), { at: iso(now), from: ticket.owner, to: ticket.owner, reason: 'route-unchecked' }];
      await writeOutbox(`${action.id}.md`, buildRouteChaseOutbox(ticket, now, action.unchecked));
    } else if (action.type === 'route-ready-idle' && ticket) {
      ticket.chases = [...(ticket.chases || []), { at: iso(now), from: ticket.owner, to: ticket.owner, reason: 'route-ready-idle' }];
      await writeOutbox(`${action.id}.md`, buildRouteReadyOutbox(ticket, now, action.route));
    } else if (action.type === 'start') {
      const id = ticketId(action.key);
      if (!tickets.items[id]) {
        const entry = ledgerItems.find(e => e.id === action.key);
        const t = createTicket({ key: action.key, ledgerId: action.ledgerId,
          recipients: entry ? (Array.isArray(entry.to) ? entry.to : [entry.to]).filter(Boolean) : [],
          owner: entry?.executor || 'fuwa', gate: 'send-ledger',
          codes: action.stage === 'needs_confirm' ? ['NEEDS_FULL_TEXT'] : ['STALE_APPROVAL'],
          reason: action.stage === 'needs_confirm' ? '全文承認なし・未送信' : '承認済み・未送信', now });
        if (action.stage === 'needs_confirm') t.stage = 'needs_confirm';
        tickets.items[id] = t;
      }
    }
  }
  if (saveTickets) await saveTickets(tickets);
  return actions;
}

// Build outbox text for chases
export function buildChaseOutbox(ticket, now) {
  const elapsed = Math.floor((new Date(now).getTime() - new Date(ticket.updatedAt).getTime()) / minute);
  return [
    `# send-unblock 追いかけ ${ticket.id}`,
    `時刻: ${iso(now)}`,
    `宛先: ${ticket.recipients.join(', ') || '未設定'}`,
    `段: ${ticket.stage}`,
    `詰まった理由: ${ticket.reason}`,
    `次の手順:`,
    `  1) 詰まりの中身と解決策を書く（propose）`,
    `  2) 修正する`,
    `  3) 金さんへ最終確認（全文＋詰まった理由をカードで）（confirm）`,
    `  4) 承認を記録（approve）→送る前に can-send`,
    `  5) 送ったら sent、送信済みフォルダの実物を数えて verify`,
    `経過: ${elapsed}分`,
    `台帳ID: ${ticket.ledgerId || 'なし'}`,
    `下書きID: ${ticket.draftId || 'なし'}`,
    '',
  ].join('\n');
}

export function buildRouteChaseOutbox(ticket, now, unchecked) {
  return [
    `# send-unblock 経路確認 ${ticket.id}`,
    `時刻: ${iso(now)}`,
    `未確認の経路: ${(unchecked || []).join(', ')}`,
    `確かめていない経路を『無い』と扱わない。可の経路が見つかったら、その場で金さんへ提示し実行に移す（数時間待たせない）。`,
    '',
  ].join('\n');
}

export function buildRouteReadyOutbox(ticket, now, route) {
  return [
    `# send-unblock 経路発見 ${ticket.id}`,
    `時刻: ${iso(now)}`,
    `最速経路: ${route}`,
    `今すぐ金さんへ提示し実行する。`,
    '',
  ].join('\n');
}

// Format the "next steps" output for CLI
export function nextStepsOutput(ticket, includeRoutes = true) {
  const lines = [
    `チケット: ${ticket.id}`,
    `状態: ${ticket.stage}`,
    `次の手順:`,
    `  1) 詰まりの中身と解決策を書く → propose`,
    `  2) 修正する`,
    `  3) 金さんへ最終確認（全文＋詰まった理由をカードで）→ confirm`,
    `  4) 承認を記録 → approve → 送る前に can-send`,
    `  5) 送ったら sent、送信済みフォルダの実物を数えて verify`,
  ];
  if (includeRoutes) {
    lines.push('');
    lines.push('送れる経路の棚卸し:');
    const routes = ticket.routes || {};
    for (const [name, r] of Object.entries(routes)) {
      const state = r.state === 'unchecked' ? '未確認' : r.state === 'ok' ? '可' : r.state === 'ng' ? '不可' : r.state;
      lines.push(`  ${name}: ${state}${r.etaMinutes ? ` (ETA ${r.etaMinutes}分)` : ''}`);
    }
    lines.push('');
    lines.push('確かめていない経路を『無い』と扱わない。可の経路が見つかったら、その場で金さんへ提示し実行に移す（数時間待たせない）。');
  }
  return lines.join('\n');
}
