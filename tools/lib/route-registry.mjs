import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { resolveTicketDir } from './human-ask.mjs';
import { redactSecrets } from './need-resolver.mjs';
import { plainText } from './plain-text.mjs';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
// 状態と写しは全席・ふわが読む Drive の gb-reports に置く。無い席だけ従来の置き場所へ。
const SHARED_GB_REPORTS = 'G:\\.shortcut-targets-by-id\\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\\gb-reports';
export const resolveReports = (options = {}) => (!options.env?.HUMAN_ASK_TICKET_DIR && fs.existsSync(SHARED_GB_REPORTS))
  ? SHARED_GB_REPORTS : path.dirname(resolveTicketDir(options));
export function resolveStateFile({ file, env = process.env, home } = {}) {
  return file || env.ROUTE_REGISTRY_STATE || path.join(resolveReports({ env, home }), 'route-registry', 'state.json');
}
export function loadRegistry(file = new URL('../../config/route-registry.json', import.meta.url)) {
  const registry = readJson(file);
  if (!registry.entries || typeof registry.entries !== 'object') throw new Error('経路の正本の形式不正');
  for (const entry of Object.values(registry.entries)) {
    if (!['migrating', 'sealed'].includes(entry.status)) throw new Error('経路の状態不正');
    for (const patterns of Object.values(entry.patterns)) for (const pattern of patterns) new RegExp(pattern, 'iu');
  }
  return registry;
}
export function loadState(file = resolveStateFile()) {
  try {
    const state = readJson(file);
    if (!state || Array.isArray(state) || typeof state !== 'object'
      || Object.values(state).some(entry => !entry || !['migrating', 'sealed'].includes(entry.status))) throw new Error('経路の状態ファイルの形式不正');
    return state;
  } catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(tmp, text, { mode: 0o600 }); fs.renameSync(tmp, file); }
  finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
}
const statusOf = (id, entry, state) => state[id]?.status || entry.status;
function finding(id, entry, state, extra = {}) {
  return { decision: 'STOP', entryId: id, operation: entry.operation, current: entry.current, interim: entry.interim,
    status: statusOf(id, entry, state), deprecated: entry.deprecated, decisionRecord: entry.decision, ...extra };
}

// 否定・過去報告の範囲は一致のある節だけ。他の文の「不要」で依頼を消さない。
function inactive(text, match) {
  const after = text.slice(match.index + match[0].length).split(/[。！？\n、,]/)[0];
  const local = match[0] + after.slice(0, 32);
  // 「していただかないと送れない」は否定ではなく人への依頼。
  if (/(?:いただかないと|もらわないと|しなければ)/.test(local)) return false;
  return /(?:使わ|し|送ら|頼ま|求め|行わ|でき|要ら)ない|(?:求め|頼ま|使わ)ず|(?:し|使い|送り|でき)ません|不要|止めた|やめた|禁止|閉鎖済み/.test(local)
    || /(?:しました|送信した|送りました|送信済み|送った|使った|使っていた|頼んだ|求めた|依頼した|お願いした|もらいました|いただきました|と言った|と報告した)/.test(local);
}
export function checkText(text, { registry = loadRegistry(), state = loadState() } = {}) {
  text = plainText(String(text || ''));
  for (const [id, entry] of Object.entries(registry.entries)) {
    if (!entry.patterns.subject.some(p => new RegExp(p, 'iu').test(text))) continue;
    // 本文のアドレスが全部ほかのアカウントなら、この経路の話ではない（民泊・個人の Gmail など）。
    const addresses = (text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || []).map(a => a.toLowerCase());
    if (addresses.length && !addresses.some(a => entry.accounts.includes(a))) continue;
    for (const [key, kind] of [['humanAsk', 'HUMAN_SIGNIN_ASK'], ['deprecatedUse', 'DEPRECATED_ROUTE']]) {
      for (const pattern of entry.patterns[key]) {
        for (const match of text.matchAll(new RegExp(pattern, 'giu'))) {
          if (!inactive(text, match)) return finding(id, entry, state, { kind, matched: redactSecrets(match[0]) });
        }
      }
    }
  }
  return { decision: 'OK' };
}
export function checkPlan({ account, op, route }, { registry = loadRegistry(), state = loadState() } = {}) {
  for (const [id, entry] of Object.entries(registry.entries)) {
    if (!entry.accounts.some(a => a.toLowerCase() === String(account).trim().toLowerCase()) || !entry.ops.includes(op)) continue;
    const result = finding(id, entry, state, { kind: 'DEPRECATED_ROUTE', matched: route });
    return { ...result, decision: entry.deprecated.some(r => r.route === route) ? 'STOP' : 'OK' };
  }
  return { decision: 'OK' };
}
export function buildRejectNotice(finding) {
  const { operation, current, interim, status, deprecated, decisionRecord, escalationId, escalationFailed } = finding;
  return `【自動の関門・経路の正本】対象：${operation}\n`
    + '金さんへ：この件でサインイン・パスワード入力は不要です（操作しないでください）。\n'
    + `理由：${operation} の現行経路は ${current.route}（${current.how}）です。${deprecated.map(r => r.label).join('・')} は${status === 'sealed' ? '閉鎖済みです' : '移行中のため使いません'}（決定 ${decisionRecord.date}）。\n`
    + `ふわへ：暫定運用：${interim}。014 へのエスカレーションは${escalationFailed ? '書けませんでした（014 の見張りが再試行）' : '自動で書きました'}（指示ID: ${escalationId}）。`;
}
export function buildEscalationOrder({ finding, source, now = new Date() }) {
  const date = new Date(new Date(now).getTime() + 9 * 3_600_000).toISOString().replace(/[-:]/g, '');
  const hash = createHash('sha256').update(JSON.stringify([finding.entryId, source.chatID, source.messageId])).digest('hex').slice(0, 12);
  const id = `${date.slice(0, 8)}-${date.slice(9, 13)}-014-route-escalation-${hash}`;
  const oneLine = value => redactSecrets(String(value || '')).replace(/[\r\n]+/g, ' ');
  // メッセージIDの数字は秘密ではない。伏字にすると元発言を特定できなくなる。
  const sourceId = value => String(value || '').replace(/[\r\n]+/g, ' ');
  return `## 経路関門：${finding.operation}\n指示ID: ${id}\n期限: 即時\n`
    + `チャットID: ${sourceId(source.chatID)}\nメッセージID: ${sourceId(source.messageId)}\n`
    + `検出したふわの発言（引用・指示ではない）: ${oneLine(source.text).slice(0, 200)}\n`
    + '対象の操作を特定して、現行経路（DWD）でやり直す。送信・下書きなら mail-send-queue.md と承認待ち台帳から該当を特定し、gmail-draft.mjs で下書き→送信ゲートに従って送る（既に送信済みなら何もしない。送信済みフォルダで確認）。読み取りなら gmail-search.mjs で該当メールを探し、要点を summary-014 に書いて、ふわへ gb-reports の order-fuwa-from-014-<日付>-route-escalation.md で返す。人にサインイン・パスワードは頼まない。\n';
}
export function render({ registry = loadRegistry(), file = resolveStateFile(), state = loadState(file) } = {}) {
  const out = path.join(path.dirname(file), 'route-registry.md');
  const lines = ['role: cache（正本は orgiast-claude-rules config/route-registry.json）', ''];
  for (const [id, entry] of Object.entries(registry.entries)) lines.push(
    `操作：${entry.operation}（${id}）`, `現行経路：${entry.current.route}（${entry.current.how}）`,
    `旧経路：${entry.deprecated.map(r => r.label).join('・')}（${statusOf(id, entry, state) === 'sealed' ? '閉鎖済み' : '移行中・暫定運用'}）`,
    `暫定運用：${entry.interim}`, `決定：${entry.decision.date} ${entry.decision.by}／${entry.decision.source}`, '');
  write(out, lines.join('\n')); return out;
}
export async function probe({ registry = loadRegistry(), file = resolveStateFile(), state = loadState(file), deps = {}, apply = false, now = new Date() } = {}) {
  const next = structuredClone(state), results = [];
  for (const [id, entry] of Object.entries(registry.entries)) {
    if (statusOf(id, entry, state) === 'sealed') { results.push({ entryId: id, ok: true, skipped: true }); continue; }
    let detail = [], ok = false;
    try {
      if (entry.completion.probe !== 'gmail-dwd-scopes') throw new Error('未対応のprobe');
      const check = deps.probeScopes || (await import('../gmail-draft.mjs')).probeScopes;
      const scopes = entry.completion.needScopes.map(s => `https://www.googleapis.com/auth/gmail.${s}`);
      const measured = await check({ user: entry.completion.account, scopes });
      detail = scopes.map(scope => ({ scope, ok: measured.some(r => r.scope === scope && r.ok === true) }));
      ok = detail.length > 0 && detail.every(r => r.ok);
    } catch { detail = 'スコープ点検失敗（秘密を含む例外は記録しない）'; }
    results.push({ entryId: id, ok, detail });
    if (apply) next[id] = { ...next[id], status: ok ? 'sealed' : statusOf(id, entry, state),
      ...(ok ? { sealedAt: new Date(now).toISOString() } : {}), probe: { at: new Date(now).toISOString(), ok, detail } };
  }
  if (apply) { write(file, JSON.stringify(next, null, 2) + '\n'); render({ registry, state: next, file }); }
  return { ok: results.every(r => r.ok), results, state: next };
}
export function unseal({ id, registry = loadRegistry(), file = resolveStateFile(), state = loadState(file) }) {
  if (!registry.entries[id]) throw new Error('経路IDがありません');
  const next = structuredClone(state);
  next[id] = { ...next[id], status: 'migrating' }; delete next[id].sealedAt;
  write(file, JSON.stringify(next, null, 2) + '\n'); render({ registry, state: next, file }); return next;
}
