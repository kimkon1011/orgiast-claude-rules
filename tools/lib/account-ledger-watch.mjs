import { cardFilename, findAccount, matchDomain } from './ai-account-ledger.mjs';
import { detectCreationInText, detectCreationInMail, mergeWithRecentContext, urlsInText, senderOf } from './account-creation-signals.mjs';
import { messageTime, messageItems, redactSecrets } from './need-resolver.mjs';

const iso = time => new Date(time).toISOString();
const clock = at => new Date(at).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
function addSource(event, source) {
  if (!event.sources.some(s => s.kind === source.kind && s.messageId === source.messageId && s.mailbox === source.mailbox)) event.sources.push(source);
}
function addEvent(events, signal, source) {
  const identity = signal.username || signal.signupEmail || '';
  let key = `${signal.domain || signal.service || `unknown:${source.messageId}`}+${identity}`.toLowerCase();
  const previous = Object.entries(events).find(([, e]) => !e.domain && (e.username || e.signupEmail || null) === (identity || null)
    && e.sources.some(s => s.kind === source.kind && s.messageId === source.messageId));
  if (previous && signal.domain && !events[key]) { events[key] = previous[1]; delete events[previous[0]]; }
  const candidates = Object.entries(events).filter(([, e]) => signal.domain ? matchDomain(e.domain, signal.domain) : signal.service && e.service?.toLowerCase() === signal.service.toLowerCase());
  if (identity && !events[key]) {
    const anonymous = candidates.filter(([, e]) => !(e.username || e.signupEmail));
    if (anonymous.length === 1) { events[key] = anonymous[0][1]; delete events[anonymous[0][0]]; }
  } else if (!identity && candidates.length === 1) key = candidates[0][0];
  const event = events[key] ||= { firstAt: source.at, lastAt: source.at, domain: signal.domain, service: signal.service || null, username: signal.username || null, signupEmail: signal.signupEmail || null, sources: [], posts: [], resolvedAt: null };
  event.firstAt = iso(Math.min(Date.parse(event.firstAt), Date.parse(source.at)));
  event.lastAt = iso(Math.max(Date.parse(event.lastAt), Date.parse(source.at)));
  event.domain ||= signal.domain;
  event.service ||= signal.service || null;
  event.username ||= signal.username || null;
  event.signupEmail ||= signal.signupEmail || null;
  if (source.kind === 'chat' || !event.quote) event.quote = redactSecrets(signal.quote || signal.subject || '').slice(0, 100);
  addSource(event, source);
  return event;
}

export function collectChatAccounts(saved, messages, chat, config) {
  saved.accountEvents ||= {};
  const recent = messages.filter(m => m.isSender === false && chat.aiSenderNames.includes(senderOf(m)) && m.id);
  const signals = recent.flatMap(m => detectCreationInText(m.text, config).map(e => ({ ...e, senderName: senderOf(m), at: iso(messageTime(m)), messageId: String(m.id) })));
  for (const signal of mergeWithRecentContext(signals, recent)) {
    const event = addEvent(saved.accountEvents, signal, { kind: 'chat', messageId: signal.messageId, at: signal.at });
    for (const m of recent) {
      if (senderOf(m) !== signal.senderName || Math.abs(messageTime(m) - Date.parse(signal.at)) > 10 * 60_000) continue;
      if (!/Browser:\s*[^\n]*?\s*\(完了\)\s*https?:\/\//i.test(m.text)) continue;
      if (urlsInText(m.text).some(url => matchDomain(url, event.domain))) addSource(event, { kind: 'chat', messageId: String(m.id), at: iso(messageTime(m)) });
    }
  }
}

export async function scanAccountMail(state, batches, deps, config, now) {
  if (state.lastMailScanAt && now - Date.parse(state.lastMailScanAt) < config.mailScanMinutes * 60_000) return state.accountMailStatus || '';
  state.lastMailScanAt = now.toISOString();
  let failed = false;
  for (const user of config.mailboxes || []) {
    try {
      if (!deps.gmailSearch) throw new Error('unavailable');
      const result = await deps.gmailSearch({ user, query: 'newer_than:2d {subject:(welcome) subject:(verify) subject:(confirm) subject:(account) subject:("login details") subject:(アカウント) subject:(会員登録) subject:(ご登録) subject:(登録完了) subject:(仮登録) subject:(本登録) subject:(初期パスワード)}', max: 100, withBody: false });
      for (const mail of messageItems(result)) {
        const signal = detectCreationInMail(mail), at = messageTime(mail);
        if (!signal || !Number.isFinite(at) || at > now || at < now - 2 * 86_400_000 || !mail.id) continue;
        const matching = batches.filter(({ saved }) => Object.values(saved.accountEvents).some(e => matchDomain(e.domain, signal.domain)));
        const target = matching.length === 1 ? matching[0] : batches[0];
        if (target) addEvent(target.saved.accountEvents, signal, { kind: 'mail', messageId: String(mail.id), at: iso(at), mailbox: user, subject: signal.subject });
      }
    } catch { failed = true; }
  }
  state.accountMailStatus = failed ? 'メール見張り失敗' : '';
  return state.accountMailStatus;
}

export function accountFindings(saved, entries, { config, now, chatID }) {
  const findings = [];
  for (const [key, event] of Object.entries(saved.accountEvents || {})) {
    if (event.resolvedAt) continue;
    const matches = findAccount(entries, event);
    if (matches.length && (event.username ? matches.some(e => e.validation.complete) : matches.every(e => e.validation.complete))) { event.resolvedAt = now.toISOString(); continue; }
    if (now - Date.parse(event.firstAt) < config.graceMinutes * 60_000) continue;
    const readProblems = entries.filter(e => !e.card.domain && e.validation.problems.length).flatMap(e => e.validation.problems);
    const missing = [...new Set(matches.flatMap(e => [...e.validation.missing, ...e.validation.problems]).concat(readProblems))];
    const routes = [
      { id: 'ai-account-ledger', label: '台帳カード', status: readProblems.length ? 'error' : matches.length ? 'incomplete' : 'none', evidence: matches.length || readProblems.length ? `不完全（不足: ${missing.join('、')}）` : 'なし' },
      { id: 'account-creation', label: '作成の証拠', status: 'found', evidence: event.sources.map(s => s.kind === 'mail' ? `メール ${s.subject}` : `チャット ${clock(s.at)}`).join('／') },
    ];
    const mailOnly = event.sources.every(source => source.kind === 'mail');
    const row = redactSecrets({ ts: now.toISOString(), kinds: ['UNSTORED_ACCOUNT'], need: 'credential', messageId: `account:${key}`, at: event.firstAt, quote: event.quote,
      chatID, domain: event.domain, service: event.service, username: event.username, signupEmail: event.signupEmail, filename: cardFilename(event), missing: missing.length ? missing : ['台帳カード'],
      judges: { decidedBy: 'hard' }, routes, resolved: false, masked: null, posted: false, mailOnly, reason: 'shadow' });
    findings.push({ event, row, resolution: { routes: row.routes, resolved: false, masked: null } });
  }
  return findings;
}
