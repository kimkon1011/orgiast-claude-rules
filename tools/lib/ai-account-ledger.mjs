import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isIP } from 'node:net';

export const secretKey = key => !['passwordorigin', 'password-origin'].includes(String(key).replace(/^--/, '').toLowerCase())
  && /pass(word)?|passwd|secret|token|pin|暗証|パスワード/i.test(key);
const labels = { service: 'サービス', domain: 'ドメイン', createdBy: '作成者', createdAt: '作成日時', store: '保存先', storedAt: '保存日時', storeProof: '保存の証拠', freshSigninAt: '別ブラウザでのサインイン日時', freshSigninContext: '別ブラウザでのサインイン確認状況' };
const keys = [...Object.keys(labels), 'loginUrl', 'username', 'signupEmail', 'owner', 'status', 'passwordOrigin'];
export const loadAccountConfig = () => JSON.parse(fs.readFileSync(new URL('../../config/account-ledger.json', import.meta.url), 'utf8'));
export function resolveLedgerDir({ dir, home = os.homedir(), env = process.env, config = loadAccountConfig() } = {}) {
  return dir || env.AI_ACCOUNT_LEDGER_DIR || config.ledgerDirs?.find(p => fs.existsSync(p)) || path.join(home, 'gb-reports', 'ai-account-ledger');
}

export function parseCard(text) {
  const card = { extra: {}, secretKeys: [] };
  for (const line of String(text).split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue;
    const match = line.match(/^\s*([^:]+):\s*(.*)$/);
    if (!match) continue;
    const key = match[1].trim(), value = match[2].trim();
    if (secretKey(key)) { card.secretKeys.push(key); continue; }
    if (keys.includes(key)) card[key] = value;
    else Object.defineProperty(card.extra, key, { value, enumerable: true, configurable: true, writable: true });
  }
  card.status ||= 'active';
  card.passwordOrigin ||= 'unknown';
  return card;
}

export function validateCard(card, config = loadAccountConfig()) {
  const missing = [], problems = [];
  const forbidden = [...(card.secretKeys || []), ...Object.keys(card).filter(k => k !== 'secretKeys' && secretKey(k)), ...Object.keys(card.extra || {}).filter(secretKey)];
  for (const key of new Set(forbidden)) problems.push(`秘密の値を台帳に書いている（キー名: ${key}）`);
  const status = card.status || 'active';
  const passwordOrigin = card.passwordOrigin || 'unknown';
  if (!['ai-generated', 'mail-initial', 'human-typed', 'unknown'].includes(passwordOrigin)) problems.push('パスワードの出どころが不正');
  if (card.store === 'mail-reset' && !String(card.storeProof || '').includes('@')) problems.push('mail-reset の保存の証拠に受信箱が無い');
  if (!['active', 'not-ai-created', 'abandoned'].includes(status)) problems.push('状態が不正');
  if (status === 'abandoned' && !(card.storeProof || card.reason || card.extra?.reason)) missing.push('保存の証拠または理由');
  if (status === 'active') {
    for (const [key, label] of Object.entries(labels)) if (!String(card[key] || '').trim()) missing.push(label);
    if (!(card.username || card.signupEmail)) missing.push('ユーザー名または登録メール');
    if (card.store && !config.stores?.includes(card.store)) problems.push('保存先が未対応');
    const times = {};
    for (const key of ['createdAt', 'storedAt', 'freshSigninAt']) {
      if (!card[key]) continue;
      times[key] = Date.parse(card[key]);
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(card[key]) || !Number.isFinite(times[key])) problems.push(`${labels[key]}が不正`);
    }
    if (times.storedAt < times.createdAt) problems.push('保存日時が作成日時より前');
    if (times.freshSigninAt < times.storedAt) problems.push('別ブラウザでのサインイン日時が保存日時より前');
  }
  return { complete: !missing.length && !problems.length, missing, problems };
}

export function readLedger(dir, config = loadAccountConfig()) {
  let files;
  try { files = fs.readdirSync(dir); }
  catch (error) { return error.code === 'ENOENT' ? [] : [{ file: dir, card: {}, validation: { complete: false, missing: [], problems: ['台帳ディレクトリを読めません'] } }]; }
  return files.filter(f => /\.md$/i.test(f) && !/^_/.test(f) && !/^readme\.md$/i.test(f)).map(name => {
    const file = path.join(dir, name);
    try { const card = parseCard(fs.readFileSync(file, 'utf8')); return { file, card, validation: validateCard(card, config) }; }
    catch { return { file, card: {}, validation: { complete: false, missing: [], problems: ['台帳ファイルを読めません'] } }; }
  });
}

export function normalizeHost(value) {
  if (!value) return '';
  try { return new URL(String(value).includes('://') ? value : `https://${value}`).hostname.toLowerCase().replace(/\.$/, ''); }
  catch { return ''; }
}
export function matchDomain(a, b) {
  const x = normalizeHost(a), y = normalizeHost(b);
  return Boolean(x && y && (x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`)));
}
export function registrableDomain(host) {
  const normalized = normalizeHost(host);
  if (isIP(normalized) || normalized === 'localhost') return normalized;
  const labels = normalized.split('.');
  const suffix = labels.slice(-2).join('.');
  return labels.slice(/^(?:co|ne|or|ac|go|ed|gr|lg)\.jp$|^(?:com|net|org|edu|gov)\.au$|^(?:co|org|ac|gov|net)\.uk$|^co\.(?:nz|kr|in|za)$/.test(suffix) ? -3 : -2).join('.');
}
export function findAccount(entries, { domain, service, username, signupEmail } = {}) {
  const lower = s => String(s || '').toLowerCase();
  const matches = entries.filter(({ card }) => domain ? matchDomain(card.domain, domain) : Boolean(service && lower(card.service) === lower(service)));
  const identity = username || signupEmail;
  const narrowed = identity ? matches.filter(({ card }) => [card.username, card.signupEmail].some(v => lower(v) === lower(identity))) : matches;
  return narrowed.length ? narrowed : matches;
}
const safeName = value => String(value || 'unknown').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '_').slice(0, 120);
export const cardFilename = fields => `${safeName(normalizeHost(fields.domain))}__${safeName(fields.username || fields.signupEmail)}.md`;

export function renderCard(fields) {
  const all = { ...fields.extra, ...fields };
  delete all.extra;
  if (fields.secretKeys?.length || Object.keys(fields.extra || {}).some(secretKey) || Object.keys(all).some(key => key !== 'secretKeys' && secretKey(key))) throw new Error('秘密キーは台帳に記入できません');
  delete all.secretKeys;
  return '# AI作成アカウント\n' + Object.entries(all).filter(([, v]) => v != null).map(([k, v]) => {
    if (/[\r\n:]/.test(k) || /[\r\n]/.test(String(v))) throw new Error('台帳は1項目1行で記入してください');
    return `${k}: ${v}`;
  }).join('\n') + '\n';
}
export function writeCard(dir, fields) {
  renderCard(fields);
  const file = path.join(dir, cardFilename(fields));
  let previous = {};
  try { previous = parseCard(fs.readFileSync(file, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw new Error('台帳ファイルを読めません'); }
  const merged = { ...previous, ...fields, extra: { ...previous.extra, ...fields.extra } };
  const text = renderCard(merged);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o600 });
  return file;
}

export function loadAiMailboxes(config = loadAccountConfig()) {
  try {
    const planConfig = JSON.parse(fs.readFileSync(new URL('../../config/credential-plan.json', import.meta.url), 'utf8'));
    if (Array.isArray(planConfig.aiMailboxes) && planConfig.aiMailboxes.length) return planConfig.aiMailboxes;
  } catch {}
  return Array.isArray(config.aiMailboxes) ? config.aiMailboxes : [];
}

function loadCredentialActors(config) {
  if (config.actors && typeof config.actors === 'object') return config.actors;
  try {
    return JSON.parse(fs.readFileSync(new URL('../../config/credential-plan.json', import.meta.url), 'utf8')).actors || {};
  } catch { return {}; }
}

function normalizeActor(value) {
  const actor = String(value || '').normalize('NFKC').trim().toLowerCase();
  if (/^(?:ふわ|fuwa)(?:\s|[（(]|$)/u.test(actor)) return 'fuwa';
  if (/^claude[\s_-]*code(?:\s|[（(]|$)/u.test(actor)) return 'claude-code';
  return actor;
}

export function resolveAccountStore(card, config = loadAccountConfig()) {
  if (String(card.store || '').trim()) return card.store.trim();
  const store = loadCredentialActors(config)[normalizeActor(card.createdBy)]?.store;
  return String(store || '').trim() || '保管庫（置き場所が未決定：決めてから実行）';
}

export function suggestNextAction(card, config = loadAccountConfig()) {
  const validation = validateCard(card, config);
  if (validation.complete) return { message: '完了（追加の作業なし）', exitCode: 0 };
  const signupEmail = card.signupEmail || '';
  const store = resolveAccountStore(card, config);
  if (signupEmail && loadAiMailboxes(config).some(m => String(m).toLowerCase() === signupEmail.toLowerCase())) {
    return { message: `${signupEmail} で再設定を自分で発行 → AI が作ったパスワードで設定 → ${store} へ保存 → 新しいブラウザで保存ログインだけでサインイン → prove。金さんに聞かない`, exitCode: 2 };
  }
  return { message: `次に人がサインインする1回の中で ${store} への保存まで行う。依頼は1回だけ。その後 prove`, exitCode: 2 };
}

export function maskUsername(value) {
  const name = String(value || '');
  const at = name.indexOf('@');
  return (at < 0 ? name : name.slice(0, at)).slice(0, 2) + '***' + (at < 0 ? '' : name.slice(at));
}

export function sweepOverdue(entries, config = loadAccountConfig(), { now = new Date().toISOString(), overdueMinutes } = {}) {
  const cutoff = Date.parse(now) - (overdueMinutes ?? config.sweepOverdueMinutes ?? 15) * 60_000;
  const overdue = entries.filter(e => {
    if (e.validation.complete) return false;
    const createdAt = e.card.createdAt ? Date.parse(e.card.createdAt) : 0;
    return Number.isFinite(createdAt) && createdAt <= cutoff && e.card.status !== 'abandoned' && e.card.status !== 'not-ai-created';
  });
  return { overdue, cutoff: new Date(cutoff).toISOString() };
}

export function interceptorAccountEvents(state) {
  const found = [];
  const visit = (value, location = '') => {
    if (!value || typeof value !== 'object') return;
    if (value.accountEvents && typeof value.accountEvents === 'object' && !Array.isArray(value.accountEvents)) {
      for (const [key, event] of Object.entries(value.accountEvents)) found.push({ key: `${location}${key}`, event });
    }
    for (const [key, child] of Object.entries(value)) {
      if (key !== 'accountEvents' && child && typeof child === 'object') visit(child, `${location}${key}/`);
    }
  };
  visit(state);
  return found;
}

export function sweepMissingCards(events, entries, config = loadAccountConfig(), { now = new Date().toISOString(), overdueMinutes } = {}) {
  const cutoff = Date.parse(now) - (overdueMinutes ?? config.sweepOverdueMinutes ?? 15) * 60_000;
  return events.filter(({ event }) => {
    if (!event || event.resolvedAt) return false;
    const identity = event.username || event.signupEmail || event.email;
    const candidates = findAccount(entries, { ...event, username: identity });
    const matches = identity ? candidates.filter(({ card }) => [card.username, card.signupEmail].some(value => String(value || '').toLowerCase() === String(identity).toLowerCase())) : candidates;
    if (matches.length) return false;
    const detectedAt = Date.parse(event.firstAt);
    return Number.isFinite(detectedAt) && detectedAt <= cutoff;
  }).map(({ key, event }) => ({
    eventKey: key,
    card: { service: event.service, domain: event.domain, username: event.username || event.signupEmail || event.email, signupEmail: event.signupEmail || event.email, createdBy: event.createdBy || '見張り', createdAt: event.firstAt },
    validation: { missing: ['台帳カードなし'], problems: [], complete: false },
    missingCard: true,
  }));
}

export function renderOverdueTable(overdue, now = new Date().toISOString(), config = loadAccountConfig()) {
  if (!overdue.length) return `保存漏れ 0件（確認時刻: ${now}）\n`;
  const rows = overdue.map(e => {
    const card = e.card;
    const elapsed = Math.round((Date.parse(now) - Date.parse(card.createdAt)) / 60_000);
    const missing = e.validation.missing.join('、') || e.validation.problems.join('、');
    const next = e.missingCard
      ? '`ai-account-ledger add --password-origin <分かる値か unknown>` でカードを作り、next の手順で保存まで'
      : suggestNextAction(card, config).message;
    const username = maskUsername(card.username || card.signupEmail || '');
    return `| ${card.service || '?'} | ${card.domain || '?'} | ${username} | ${card.createdBy || '?'} | ${card.createdAt || '?'} | ${elapsed}分 | ${missing} | ${next} |`;
  });
  return `保存漏れ ${overdue.length}件（確認時刻: ${now}）\n\n| サービス | ドメイン | ユーザー名 | 作成者 | 作成時刻 | 経過時間 | 不足 | 次にやること |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}\n`;
}
