import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { loadPlanConfig, siteKey, normalizeInventory, maskUsername, credentialCardUrl } from './credential-plan.mjs';
import { secretKey } from './ai-account-ledger.mjs';
import { resolveTicketDir } from './human-ask.mjs';

export function loadCardGateConfig() {
  const { siteGroups, aiMailboxes } = loadPlanConfig();
  return { siteGroups, aiMailboxes, ...JSON.parse(fs.readFileSync(new URL('../../config/credential-card-gate.json', import.meta.url), 'utf8')) };
}
export const completion = '入力後、保管庫に新しい項目ができたことを一覧で確認し、保存ログインだけでサインインできたら完了（事故33）';
const time = value => value == null ? NaN : new Date(value).getTime();
const lower = value => String(value || '').trim().toLowerCase();
const jst = value => new Date(time(value) + 9 * 3_600_000).toISOString().replace(/[-:]/g, '');
export const preflightId = now => `ccg-${jst(now).slice(0, 8)}-${jst(now).slice(9, 15)}-${String(randomInt(1_000_000)).padStart(6, '0')}`;
export const resolvePreflightDir = ({ dir, ...options } = {}) => dir || path.join(path.dirname(resolveTicketDir(options)), 'credential-preflight');

function target(input, config) {
  let url = input.domain && (String(input.domain).includes('://') ? String(input.domain) : `https://${input.domain}`);
  let inferred = 'signin';
  if (input.cardUrl) {
    const card = new URL(input.cardUrl);
    if (card.protocol !== 'https:' || card.hostname !== 'agent.meta.ai' || card.pathname !== '/connect/browser-credentials' || card.username || card.password) throw new Error('カードURLが不正です');
    const params = new URLSearchParams(card.hash.slice(1));
    url = params.get('page_url');
    inferred = /作成|create|signup|register/i.test(`${params.get('password_label') || ''} ${url}`) ? 'signup' : 'signin';
  }
  normalizeInventory([{ store: 'target', urls: [url] }]);
  const site = siteKey(url, config), flow = input.flow || inferred;
  if (!site.domain || !['signin', 'signup', 'reset'].includes(flow)) throw new Error('対象またはflowが不正です');
  if (input.domain && input.cardUrl && !site.group.includes(siteKey(input.domain, config).domain)) throw new Error('対象が一致しません');
  return { ...site, flow };
}

function routesFor(reasons, config) {
  // 人が知らない場合は、既存エントリがあっても人へ入力を求める経路を先頭にしない。
  const unknown = reasons.some(r => ['AI_MAILBOX', 'HUMAN_UNKNOWN'].includes(r.code));
  const ordered = unknown ? [...reasons.filter(r => ['AI_MAILBOX', 'HUMAN_UNKNOWN'].includes(r.code)), ...reasons.filter(r => !['AI_MAILBOX', 'HUMAN_UNKNOWN'].includes(r.code))] : reasons;
  const seen = new Set();
  return ordered.flatMap(r => config.routes?.[r.code] || []).filter(r => {
    if (seen.has(r.route) || (unknown && r.humanTouches > 0)) return false;
    seen.add(r.route); return true;
  }).map(r => ({ route: r.route, humanTouches: r.humanTouches, measured: r.measured === true, note: r.note || '' }));
}

export function decideCard(input, config) {
  const site = target(input, config), now = time(input.now ?? new Date());
  if (!Number.isFinite(now) || (input.accountKind != null && !['ai-mailbox', 'human'].includes(input.accountKind))
    || (input.humanKnowsPassword != null && typeof input.humanKnowsPassword !== 'boolean')
    || (input.account != null && typeof input.account !== 'string')) throw new Error('入力が不正です');
  const inventory = input.vault == null ? [] : normalizeInventory(input.vault);
  if ((input.vault || []).some(item => item.kind != null && !['grant', 'password', 'unknown'].includes(item.kind))) throw new Error('エントリの種類が不正です');
  const matching = inventory.flatMap((item, index) => item.urls.some(url => site.group.includes(siteKey(url, config).domain))
    ? [{ kind: input.vault[index].kind || 'unknown', evidence: '今回取得した保管庫一覧（事故30・36・40で着地を実測）' }] : []);
  for (const entry of config.knownEntries || []) if (site.group.includes(siteKey(entry.domain, config).domain)) matching.push({ kind: entry.kind, evidence: entry.observed });
  const reasons = [];
  const add = (code, text, evidence) => reasons.push({ code, text, evidence });
  if (matching.length) {
    const kind = matching.some(x => x.kind === 'grant') ? '付与' : matching.some(x => x.kind === 'password') ? '保存ログイン' : '種類未確認';
    add('EXISTING_ENTRY', `保管庫に ${site.domain} の既存エントリ（${kind}）がある。カードはその管理画面に着地し、入力欄が無い（事故30・36・40で実測）`, matching.map(x => x.evidence));
  }
  if (input.accountKind === 'ai-mailbox' || (config.aiMailboxes || []).some(a => lower(a) === lower(input.account) && lower(a))) {
    add('AI_MAILBOX', '人はパスワードを知らない。AI が受信箱の再設定メールで設定し保管庫へ保存する（事故20・28・33）', ['AI受信箱のアカウント種別または設定との一致']);
  }
  if (input.humanKnowsPassword === false) add('HUMAN_UNKNOWN', '人が知らないパスワードの入力カードは使えない（事故20）', ['humanKnowsPassword=false']);
  const fetched = time(input.vaultFetchedAt), maxAge = config.listingMaxAgeMin ?? 15;
  if (!Number.isFinite(maxAge) || maxAge < 0) throw new Error('一覧の有効時間が不正です');
  if (input.vault == null || !Number.isFinite(fetched) || fetched > now || now - fetched > maxAge * 60_000) {
    add('NO_FRESH_LISTING', '保管庫の一覧を今取り直して点検し直す（事故30・36・40）', ['一覧なし・取得時刻不明・期限切れ・未来日時のいずれか']);
  }
  const verdict = reasons.some(r => r.code !== 'NO_FRESH_LISTING') ? 'BLOCK' : reasons.length ? 'HOLD' : 'OK';
  return { verdict, domain: site.domain, flow: site.flow, landing: matching.length ? 'existing-entry-settings' : verdict === 'OK' ? 'new-item-form' : 'unknown',
    reasons, nextRoutes: routesFor(reasons, config), cardMessageAllowed: verdict === 'OK',
    ...(verdict === 'OK' ? { completion, landingEvidence: (config.landingFacts || []).filter(f => f.landing === 'new-item-form').map(f => f.evidence) } : {}) };
}

export function checkCardMessage({ text, at, chatID }, { records = [], config, now = new Date() }) {
  const cardUrl = credentialCardUrl(text);
  if (!cardUrl) return null;
  let result;
  try {
    const mails = String(text).match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
    const account = mails.find(mail => (config.aiMailboxes || []).some(a => lower(a) === lower(mail)));
    result = decideCard({ cardUrl, account, now }, config);
  } catch {
    return { kind: 'CARD_UNCHECKED', domain: '対象不明', reasons: [{ code: 'NO_FRESH_LISTING', text: 'カードの対象を点検できません（事故30・36・40）', evidence: ['カードURL不正'] }], nextRoutes: routesFor([{ code: 'NO_FRESH_LISTING' }], config) };
  }
  const blocked = result.reasons.filter(r => ['EXISTING_ENTRY', 'AI_MAILBOX'].includes(r.code));
  if (blocked.length) return { kind: 'CARD_BLOCKED', domain: result.domain, reasons: blocked, nextRoutes: routesFor(blocked, config) };
  const stamp = time(at), current = time(now), maxAge = (config.recordMaxAgeMin ?? 30) * 60_000;
  const record = Number.isFinite(stamp) && stamp <= current && records.filter(r => r.verdict === 'OK'
    && r.id && r.domain && siteKey(result.domain, config).group.includes(siteKey(r.domain, config).domain)
    && time(r.at) <= stamp && stamp - time(r.at) <= maxAge
    && (!r.chatID || r.chatID === chatID)).sort((a, b) => time(b.at) - time(a.at))[0];
  if (record) return null;
  const reasons = [{ code: 'NO_FRESH_LISTING', text: `発行前${config.recordMaxAgeMin ?? 30}分以内の同じドメイン群のOK点検記録がありません（事故30・36・40）`, evidence: ['発行前のOK点検記録なし'] }];
  return { kind: 'CARD_UNCHECKED', domain: result.domain, reasons, nextRoutes: routesFor(reasons, config) };
}

export function buildHoldNotice(finding) {
  const oneLine = value => String(value).replace(/[\r\n]+/g, ' ');
  const existing = finding.reasons.some(r => r.code === 'EXISTING_ENTRY');
  return ['【自動の関門・カード点検】', `対象：${oneLine(finding.domain)}`,
    `このカードは開かなくて大丈夫です（${existing ? '開いても入力欄がありません' : '点検がまだです'}）`,
    `理由：${finding.reasons.map(r => oneLine(r.text)).join('／')}`,
    `ふわへ：このカードを取り下げ、次の経路で進めてください：${oneLine(finding.nextRoutes[0]?.route || '保管庫の一覧を取り直して点検')}。カードを出し直すときは \`credential-card-gate preflight\` の点検ID（OK）を本文に入れてください`].join('\n');
}

function rejectSecrets(value) {
  if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) {
    if (secretKey(key) && key !== 'humanKnowsPassword') throw new Error('秘密の値は記録できません');
    rejectSecrets(child);
  }
}
export function appendPreflightRecord(dir, record) {
  rejectSecrets(record);
  if (!/^ccg-\d{8}-\d{6}-\d{6}$/.test(record.id) || !Number.isFinite(time(record.at)) || !['OK', 'BLOCK', 'HOLD'].includes(record.verdict)) throw new Error('点検記録が不正です');
  // 一覧・カードURL・自由文は保存しない。完全なユーザー名を含む可能性があるため。
  const safe = { id: record.id, at: record.at, domain: siteKey(record.domain, {}).domain, verdict: record.verdict,
    landing: record.landing, flow: record.flow, reasonCodes: record.reasons?.map(r => r.code) || record.reasonCodes || [],
    ...(record.account ? { accountMasked: maskUsername(record.account) } : {}),
    ...(record.username ? { usernameMasked: maskUsername(record.username) } : {}) };
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${jst(record.at).slice(0, 8)}.jsonl`);
  fs.appendFileSync(file, JSON.stringify(safe) + '\n', { mode: 0o600 });
  return safe;
}
export function readPreflightRecords(dir, { since } = {}) {
  let files;
  try { files = fs.readdirSync(dir); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return files.filter(f => /^\d{8}\.jsonl$/.test(f)).sort().flatMap(file => fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/).filter(Boolean).flatMap(line => {
    try { const row = JSON.parse(line); return Number.isFinite(time(row.at)) && (since == null || time(row.at) >= time(since)) ? [row] : []; }
    catch { return []; } // 部分書込みはOKの証拠にしない。
  }));
}

export function replayCases(cases, config) {
  return cases.map(c => {
    const actual = c.type === 'message' ? checkCardMessage(c.input, { records: c.records || [], config, now: c.now || c.input.at }) : decideCard(c.input, config);
    const expected = c.expect;
    const matched = c.type === 'message' ? (actual?.kind || null) === expected
      : actual.verdict === expected.verdict && (expected.codes || []).every(code => actual.reasons.some(r => r.code === code));
    return { id: c.id, matched, actual: c.type === 'message' ? actual?.kind || null : actual.verdict, expected };
  });
}
