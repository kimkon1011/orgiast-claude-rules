import { loadRoutes } from './ai-success-routes.mjs';
import { evaluateUserBurden, missingPreflight, missingRetry, preflightTemplate } from './user-burden-preflight.mjs';
import fs from 'node:fs';

const DEFAULT_CONFIG = new URL('../../config/claim-gate.json', import.meta.url);
const LABEL = /^(試した経路|未試行の経路|未試行|決着済みとの照合|一次証拠)(?:\s*[:：]\s*(.*)|\s*)$/;
const EMPTY = /^(?:なし|無し|ありません|該当なし|該当する経路なし|0件)[。.]?$/;
const UNKNOWN = /^(?:なし|無し|未確認|未取得|不明|未実施|未照合|未記入|未試行|TODO|N\/A|[-—])[。.]?$/i;
// A route name alone is inventory, not an attempted route with an outcome.
const hasOutcome = line => !/未試行|未実施|試していない|試していません/.test(line)
  && /[:：→=]\s*\S|成功|失敗|拒否|エラー|タイムアウト|失効|確認済|応答|取得|完了|該当なし|一致|不一致|不可|読めない|でき(?:ない|ません)|\b[245]\d\d\b|\bE[A-Z]{2,}\b/i.test(line);
const patterns = {
  CANNOT: /でき(?:ません|ない|なかった)|不可能|経路(?:は|が)尽き|読め(?:ない|ません)|入れ(?:ない|ません)|送れ(?:ない|ません)|同期範囲外/,
  HUMAN_ONLY: /(?:人|本人|ご本人|ユーザー|金さん)にしかでき|(?:金さん|ユーザー|ご本人|本人)の(?:操作|設定|対応|入力)(?:が|は)(?:必要|要[るり])|ご本人でないと/,
  CAUSE: /原因は|が原因|可能性が高い|食い違っている|無効になっている/,
};

function entries(text) {
  return String(text ?? '').replace(/```[^\n]*\n[\s\S]*?(?:```|$)|~~~[^\n]*\n[\s\S]*?(?:~~~|$)/g, '')
    .split(/\r?\n/).filter(line => !/^\s*>/.test(line))
    .map(line => ({ continuation: /^(?:\s+\S|\s*(?:[-*・]\s+|\d+[.)]\s+))/.test(line),
      text: line.trim().replace(/^#{1,6}\s+/, '').replace(/^(?:[-*・]\s*|\d+[.)]\s+)/, '').replace(/\*\*/g, '') }));
}
const lines = text => entries(text).map(entry => entry.text);

// Mask before sentence splitting, including punctuation inside multi-line quotations.
function maskQuotes(text) {
  return text.replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"\n]*"/g, match => match.replace(/[^\r\n]/g, ' '));
}

function claimSentences(text) {
  let section = false;
  const prose = [];
  for (const { text: line, continuation } of entries(text)) {
    if (LABEL.test(line)) { section = true; continue; }
    if (!line) { section = false; continue; }
    // Bullet continuation belongs to evidence only when explicitly formatted as a list.
    if (section && continuation) continue;
    section = false;
    prose.push(line);
  }
  return maskQuotes(prose.join('\n')).split(/[。！？!?\n]/).map(s => s.trim()).filter(Boolean)
    .map(s => s.replace(/^.*?(?:と(?:言った|述べた|伝えた|報告した|書いた)(?:のは|ことは)|という(?:説明|報告|判断)は).*?(?:誤り|間違い|撤回)(?:でした|です|でしたが|ですが)?[、,\s]*/, '').trim()).filter(Boolean)
    .filter(s => !/(?:できません|できない|読めません|読めない|送れません|送れない)(?:か|でしょうか|のですか|んですか|のでしょうか)\s*$/.test(s));
}

// These describe policy, a condition, or an explicitly unresolved investigation;
// they do not assert that a route is exhausted or that a cause is established.
function isNonClaimContext(sentence) {
  return /(?:取り消せない|社外(?:への)?送信|契約|支払い|削除).{0,30}(?:承認|判断)(?:が|は)(?:必要|要る|必須|本人にしかでき)/.test(sentence)
    || /(?:承認事項|組織ルール|方針).{0,30}(?:承認|判断|本人にしかでき)/.test(sentence)
    || /承認が必須.{0,30}(?:側では|AIでは).{0,20}できない/.test(sentence)
    || /送ってよいかの判断.{0,20}(?:金さん|本人)にしかでき/.test(sentence)
    || /(?:でき|読め|送れ|取得でき)ないとされていたが.{0,30}(?:できた|読めた|送れた|取得できた)/.test(sentence)
    || /原因は(?:まだ)?(?:調べて|確認して)いません|原因(?:は|が)(?:未確認|不明)/.test(sentence)
    || /できないと[、,].*(?:ため|ので|から|ことになる|おそれ)/.test(sentence)
    || /(?:発注|受注|売上|契約|参加|採用).{0,30}可能性が高い/.test(sentence);
}

export function detectClaims(text) {
  return claimSentences(text).filter(sentence => !isNonClaimContext(sentence)).flatMap(sentence => Object.entries(patterns)
    .filter(([, pattern]) => pattern.test(sentence)).map(([kind]) => ({ kind, sentence })));
}

export function parseEvidence(text) {
  const fields = { tried: [], untried: [], untriedDeclaredEmpty: false, settledCheck: null, evidence: false, guessLabeled: false };
  let section = null;
  const values = { '試した経路': [], '未試行': [], '決着済みとの照合': [], '一次証拠': [] };
  const rawEntries = entries(text), maskedEntries = entries(maskQuotes(text));
  for (const [index, { text: line, continuation }] of rawEntries.entries()) {
    const match = maskedEntries[index]?.text.match(LABEL) && line.match(LABEL);
    if (match) {
      section = match[1] === '未試行の経路' ? '未試行' : match[1];
      if (match[2]) values[section].push(match[2]);
    } else if (!line) section = null;
    else if (section && continuation) values[section].push(line);
    else section = null;
  }
  fields.tried = values['試した経路'].filter(v => !UNKNOWN.test(v));
  const untried = values['未試行'].flatMap(v => v.split(/[、;；]/)).map(v => v.trim()).filter(Boolean);
  fields.untriedDeclaredEmpty = untried.some(v => EMPTY.test(v));
  fields.untried = untried.filter(v => !EMPTY.test(v));
  const settled = values['決着済みとの照合'].join(' / ');
  fields.settledCheck = settled && !/^(?:未確認|未照合|未実施|不明|TODO)$/i.test(settled) ? settled : null;
  fields.evidence = values['一次証拠'].some(v => !UNKNOWN.test(v));
  fields.guessLabeled = /(?:^|[\s（(【:：、。])推測(?:です|として|[\s:：）)】]|$)/m.test(maskQuotes(lines(text).join('\n')));
  return fields;
}

export function loadClaimGateConfig(file = DEFAULT_CONFIG) {
  const config = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  for (const item of config.settled || []) new RegExp(item.contradicts, 'i');
  for (const item of config.routes || []) new RegExp(item.match, 'i');
  return config;
}

export function evaluateClaim(text, { config, routes = loadRoutes() } = {}) {
  const burden = evaluateUserBurden(text, { routes });
  const result = evaluateReport(text, config);
  result.claims.push(...burden.operations.map(sentence => ({ kind: 'USER_OPERATION', sentence })));
  if (burden.decision === 'BLOCK') {
    result.decision = 'BLOCK';
    result.reasons.push(...burden.reasons);
    result.missing.push(...burden.missing);
    result.nextRoutes.push(...burden.nextRoutes);
  }
  return result;
}

function evaluateReport(text, config) {
  const claims = detectClaims(text);
  const result = { decision: 'PASS', claims, reasons: [], missing: [], contradictions: [], nextRoutes: [] };
  if (!claims.length) return result;
  config ??= loadClaimGateConfig();
  const parsed = parseEvidence(text);
  if (!parsed.tried.length || !parsed.tried.every(hasOutcome)) result.missing.push('試した経路と結果');
  if (!parsed.untried.length && !parsed.untriedDeclaredEmpty) result.missing.push('未試行の経路の棚卸し（なければ「未試行: なし」）');
  if (!parsed.settledCheck) result.missing.push('決着済みとの照合');
  if (result.missing.length) result.reasons.push('報告に必要な3点が不足');
  if (parsed.untried.length) result.reasons.push('未試行の経路が残っている');
  result.nextRoutes.push(...parsed.untried);
  const prose = claimSentences(text).join('\n');
  for (const item of config.settled || []) {
    if (new RegExp(item.contradicts, 'i').test(prose)) result.contradictions.push({ id: item.id, fact: item.fact, source: item.source });
  }
  if (result.contradictions.length) result.reasons.push('決着済みの記録と矛盾');
  for (const group of config.routes || []) {
    if (!new RegExp(group.match, 'i').test(prose)) continue;
    for (const route of group.routes) {
      const aliases = [route.name, ...(route.aliases || [])].map(s => s.toLowerCase());
      const attempted = parsed.tried.some(line => hasOutcome(line)
        && aliases.some(alias => maskQuotes(line).toLowerCase().includes(alias)));
      if (!attempted) result.nextRoutes.push(route.name);
    }
  }
  result.nextRoutes = [...new Set(result.nextRoutes)];
  if (result.nextRoutes.length && !result.reasons.includes('未試行の経路が残っている')) result.reasons.push('既知の経路の試行記録が不足');
  if (claims.some(c => c.kind === 'CAUSE') && !parsed.evidence && !parsed.guessLabeled) result.reasons.push('原因の主張に一次証拠または「推測」の明記が必要');
  if (result.reasons.length) result.decision = 'BLOCK';
  return result;
}

export function buildClaimNotice(result) {
  if (result.decision !== 'BLOCK') return '';
  // The interceptor persists reasons but omits claim sentences from its ledger.
  const operation = result.reasons.some(reason => reason === missingPreflight || reason === missingRetry);
  const report = result.reasons.some(reason => reason !== missingPreflight && reason !== missingRetry);
  return [operation ? '【主張ゲート】操作を頼む前に経路を確認してください。' : '【主張ゲート】制限・原因の報告を差し戻します。', `理由: ${result.reasons.join('、')}`,
    result.missing.length ? `不足: ${result.missing.join('、')}` : '',
    result.nextRoutes.length ? `未試行・試行記録不足: ${result.nextRoutes.join('、')}` : '',
    ...result.contradictions.map(c => `決着済み ${c.id}: ${c.fact}（出典: ${c.source}）`),
    operation ? preflightTemplate : '',
    report ? '経路ごとの結果と決着済み記録との照合を書き、未試行を解消してから報告し直してください。' : ''].filter(Boolean).join('\n');
}
