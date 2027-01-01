export const FREEMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.co.jp', 'yahoo.com', 'ymail.ne.jp', 'icloud.com',
  'me.com', 'mac.com', 'outlook.jp', 'outlook.com', 'hotmail.com', 'hotmail.co.jp',
  'live.jp', 'docomo.ne.jp', 'ezweb.ne.jp', 'softbank.ne.jp', 'i.softbank.jp',
  'ymobile.ne.jp', 'au.com', 'uqwimax.jp', 'proton.me', 'protonmail.com',
]);

const internal = domain => /(?:^|\.)orgiast\.jp$/i.test(domain);
const queryFor = domain => 'from:@' + domain + ' OR to:@' + domain + ' OR cc:@' + domain;

export function isRoleAddress(addr) {
  const local = String(addr).split(/[@+]/)[0];
  return /^(?:[a-z]{0,4}[-_.]?info|info[-_.]?[a-z]{0,4}|contact|support|sales|inquiry|inquiries|o?toiawase|office|admin|mail|customer|service|eigyou?|soumu|jimu|reception|hello|desk|general|rental|order|uketsuke|madoguchi|no-?reply)$/i.test(local);
}

export function hasGenericSalutation(body) {
  return /担当者\s*様|ご担当者各位|ご担当の方/u.test(String(body).split(/\r?\n/, 8).join('\n'));
}

// Quoted display names may contain commas. Accept both Gmail headers and CLI arrays.
function mailboxes(value) {
  const entries = [];
  for (const match of String(value ?? '').matchAll(/(?:(?:"([^"]*)"|([^,;<>@]*))\s*<)?([^\s<>,;@"()]+@([a-z0-9.-]+))>?/gi)) {
    entries.push({ name: (match[1] || match[2] || '').trim(), address: match[3].toLowerCase(), domain: match[4].toLowerCase() });
  }
  return entries;
}

export async function findPastContacts({ domain, user, search, max = 50 }) {
  domain = domain.toLowerCase();
  if (internal(domain) || FREEMAIL_DOMAINS.has(domain)) return [];
  const { messages } = await search({ user, query: queryFor(domain), max });
  const contacts = new Map();
  for (const msg of messages) {
    // Gmail の宛先検索には未送信の下書きも含まれる。
    if (msg.labels?.includes('DRAFT')) continue;
    const from = mailboxes(msg.from);
    const ours = from.some(m => internal(m.domain) || m.address === user?.toLowerCase());
    const last = Number.isFinite(Date.parse(msg.date)) ? new Date(msg.date).toISOString() : '';
    const seen = new Set();
    for (const m of [...from, ...mailboxes(msg.to), ...mailboxes(msg.cc)]) {
      const { address, name } = m;
      if (m.domain !== domain || isRoleAddress(address) || seen.has(address)) continue;
      seen.add(address);
      const entry = contacts.get(address) ?? { address, name, inbound: 0, outbound: 0, last: '', lastSubject: '' };
      if (from.includes(m)) entry.inbound++;
      else if (ours) entry.outbound++;
      if (name && (!entry.name || last >= entry.last)) entry.name = name;
      if (last >= entry.last) Object.assign(entry, { last, lastSubject: msg.subject || '' });
      contacts.set(address, entry);
    }
  }
  return [...contacts.values()].sort((a, b) => b.inbound + b.outbound - a.inbound - a.outbound);
}

export async function checkRecipientHistory({ to, cc = [], body, user = 'seisaku-team@orgiast.jp', search, now = new Date(), ack }) {
  const direct = mailboxes(to);
  const all = [...direct, ...mailboxes(cc)];
  const generic = hasGenericSalutation(body);
  const evidence = [], reasons = [], candidates = {};
  for (const domain of new Set(all.map(m => m.domain))) {
    if (internal(domain) || FREEMAIL_DOMAINS.has(domain)) continue;
    const ev = { domain, query: queryFor(domain), count: null, at: new Date(now).toISOString() };
    evidence.push(ev);
    try {
      candidates[domain] = await findPastContacts({ domain, user, search: async options => {
        const result = await search(options);
        if (!Array.isArray(result?.messages)) throw new Error('検索結果が不正です');
        ev.count = result.messages.filter(m => !m.labels?.includes('DRAFT')).length;
        return result;
      } });
    } catch {
      reasons.push(domain + ' の過去取引を確認できないため、再検索するか --ack-recipient で理由を10文字以上書いてください。');
      continue;
    }
    const role = direct.some(m => m.domain === domain && isRoleAddress(m.address));
    const known = candidates[domain].filter(c => c.inbound > 0);
    const included = c => all.some(m => m.address === c.address);
    const c = (role && known.find(c => !included(c))) || (generic && (known.find(included) || known[0]));
    if (!c) continue;
    reasons.push((generic ? '宛名が汎用です。' : '共通窓口宛です。') +
      (c.name || '氏名不明') + ' <' + c.address + '> と往復' + (c.inbound + c.outbound) +
      '件（受信' + c.inbound + '件・送信' + c.outbound + '件、最終日 ' + (c.last.slice(0, 10) || '不明') +
      '、件名「' + c.lastSubject + '」）。宛先を ' + c.address + ' に、宛名を ' + (c.name || '確認した氏名') +
      ' 様に直すか、共通窓口にする理由を --ack-recipient で10文字以上書いてください。');
  }
  const result = { decision: reasons.length ? 'block' : 'pass', reason: reasons.join('\n'), candidates, evidence };
  if (reasons.length && typeof ack === 'string' && [...ack.trim()].length >= 10) {
    return { ...result, decision: 'pass', acknowledged: ack.trim() };
  }
  return result;
}

export function formatRecipientEvidence({ evidence, candidates, acknowledged }) {
  const summary = evidence.map(({ domain, query, count, at }) => {
    const top = candidates[domain]?.find(c => c.inbound);
    const status = count === null ? '検索失敗' : count === 0 ? '過去取引なし' :
      top ? (top.name || '') + ' <' + top.address + '>' : '個人からの受信なし';
    return status + '（' + query + '、' + (count ?? '不明') + '件、' + at + '）';
  });
  return (summary.join('／') || '履歴検索対象なし') + (acknowledged ? '\n例外理由 ' + acknowledged.replace(/[\r\n]+/g, ' ') : '');
}
