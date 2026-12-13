import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isIP } from 'node:net';

export const secretKey = key => /pass(word)?|passwd|secret|token|pin|暗証|パスワード/i.test(key);
const labels = { service: 'サービス', domain: 'ドメイン', createdBy: '作成者', createdAt: '作成日時', store: '保存先', storedAt: '保存日時', storeProof: '保存の証拠', freshSigninAt: '別ブラウザでのサインイン日時', freshSigninContext: '別ブラウザでのサインイン確認状況' };
const keys = [...Object.keys(labels), 'loginUrl', 'username', 'signupEmail', 'owner', 'status'];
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
  return card;
}

export function validateCard(card, config = loadAccountConfig()) {
  const missing = [], problems = [];
  const forbidden = [...(card.secretKeys || []), ...Object.keys(card).filter(k => k !== 'secretKeys' && secretKey(k)), ...Object.keys(card.extra || {}).filter(secretKey)];
  for (const key of new Set(forbidden)) problems.push(`秘密の値を台帳に書いている（キー名: ${key}）`);
  const status = card.status || 'active';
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
  return files.filter(f => /\.md$/i.test(f) && !/^readme\.md$/i.test(f)).map(name => {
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
export function findAccount(entries, { domain, service, username } = {}) {
  const lower = s => String(s || '').toLowerCase();
  const matches = entries.filter(({ card }) => domain ? matchDomain(card.domain, domain) : Boolean(service && lower(card.service) === lower(service)));
  const narrowed = username ? matches.filter(({ card }) => [card.username, card.signupEmail].some(v => lower(v) === lower(username))) : matches;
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
