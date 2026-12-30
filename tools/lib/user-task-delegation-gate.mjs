// 2026-12-13 kim 厳命: ユーザーから受けた依頼を、相手（社員・取引先・お客様）へそのまま横流ししない。
// 購入・注文・手配・支払い・予約・見積・比較・調査は AI が自分で実行し、結果だけ伝える文面にする。
// 人にしかできない依頼（現地作業・本人確認・現物の状態確認）だけ [HUMAN-ONLY: 理由] を付ければ通す。
// ORGIAST_USER_TASK_GATE=0 で無効化（緊急時のみ）。
import { HANDBACK_PATTERNS, HUMAN_ONLY_TAG, hasHumanOnly } from './handback-patterns.mjs';

// AI が自分でやるべき用件の動詞。これらが依頼表現と同じ文に出たら横流しとみなす。
export const OWN_TASK_VERBS = Object.freeze([
  /購入/, /注文/, /発注/, /手配/, /調達/, /取り寄せ/, /仕入れ/,
  /立替/, /立て替え/, /支払/, /予約/, /申込/, /申し込み/,
  /見積/, /比較/, /選定/, /調べ/, /検索/, /問い合わせ/,
]);

// 「相手に依頼する」表現。handback-guard の判定語に、この事故で漏れた言い回しを足す。
export const REQUEST_PATTERNS = Object.freeze([
  ...HANDBACK_PATTERNS,
  /(していただけ|して(くださ|頂け))/,
  /お願い(します|いたします|致します|できます)/,
  /(して|を)もらえ(ます|ません)/,
]);

// 費用を相手に持たせる・立て替えさせる表現。
export const COST_SHIFT_PATTERNS = Object.freeze([
  /ご?請求(して)?いただ/,
  /立て?替え?(て)?(いただ|もらえ|ていただ)/,
  /(ご)?負担(して)?いただ/,
  /お立替/,
]);

const stripTag = text => String(text ?? '').replace(HUMAN_ONLY_TAG, '');
// 句点「。」で区切る。箇条書きは句点が無い行が多いので改行でも切る。
const sentences = text => stripTag(text).split(/[。\n]/).map(s => s.trim()).filter(Boolean);
const matchAny = (patterns, sentence) => { for (const re of patterns) { const m = sentence.match(re); if (m) return m[0]; } return null; };

/** 本文から「AI がやるべき用件を相手へ依頼している文」を抜き出す。HUMAN-ONLY の免除はここでは行わない。 */
export function findOwnTaskDelegation(text) {
  const hits = [];
  for (const sentence of sentences(text)) {
    const verb = matchAny(OWN_TASK_VERBS, sentence);
    if (!verb) continue;
    const request = matchAny(REQUEST_PATTERNS, sentence);
    if (!request) continue;
    hits.push({ verb, request, sentence });
  }
  return hits;
}

function findCostShift(text) {
  const hits = [];
  for (const sentence of sentences(text)) {
    const phrase = matchAny(COST_SHIFT_PATTERNS, sentence);
    if (phrase) hits.push({ phrase, sentence });
  }
  return hits;
}

// purpose（この連絡の用件）と無関係な調達・購入・支払いを「相手に頼んでいる」文が混ざっていないか。
// 相手への依頼・費用の付け替えが無い文（「当方で発注済みです」等の結果報告）は、用件がずれていても止めない。
function findTopicMixed(text, purpose) {
  if (!purpose) return [];
  const topic = String(purpose);
  const hits = [];
  for (const sentence of sentences(text)) {
    if (!matchAny(REQUEST_PATTERNS, sentence) && !matchAny(COST_SHIFT_PATTERNS, sentence)) continue;
    for (const re of OWN_TASK_VERBS) {
      const m = sentence.match(re);
      if (!m || re.test(topic)) continue;
      hits.push({ verb: m[0], sentence, purpose: topic });
      break;
    }
  }
  return hits;
}

const FIX = {
  OWN_TASK_DELEGATED: '購入・手配・支払い・調査は AI が自分で行い、結果だけ伝える文面に直す。',
  COST_SHIFTED: '費用は AI 側（会社）の経路で払い、相手に立て替え・請求をさせない文面に直す。',
  TOPIC_MIXED: 'この連絡の用件と無関係な調達・購入・支払いの依頼を本文から外し、AI 側で片付ける。',
};

/** 下書きを検査して findings を返す。 */
export function checkUserTaskDelegation({ draft, purpose } = {}) {
  const text = String(draft ?? '');
  if (hasHumanOnly(text)) return { ok: true, findings: [] };
  const findings = [
    ...findOwnTaskDelegation(text).map(h => ({ code: 'OWN_TASK_DELEGATED', sentence: h.sentence, verb: h.verb, request: h.request, fix: FIX.OWN_TASK_DELEGATED })),
    ...findCostShift(text).map(h => ({ code: 'COST_SHIFTED', sentence: h.sentence, phrase: h.phrase, fix: FIX.COST_SHIFTED })),
    ...findTopicMixed(text, purpose).map(h => ({ code: 'TOPIC_MIXED', sentence: h.sentence, verb: h.verb, purpose: h.purpose, fix: FIX.TOPIC_MIXED })),
  ];
  return { ok: findings.length === 0, findings };
}

export function formatUserTaskFindings(findings) {
  return 'ユーザーから受けた依頼は AI が実行する（kim 2026-12-13）。\n'
    + findings.map(f => `  ・${f.code}: ${f.sentence}\n    直し方: ${f.fix}`).join('\n')
    + '\n購入・手配・支払い・調査は AI が自分で行い、結果だけ伝える文面に直す。'
    + '\n人にしかできない依頼（現地作業・本人確認・現物の状態確認）だけ [HUMAN-ONLY: 理由] を付けて再送する。';
}

export function assertNoUserTaskDelegation(text, { env = process.env, purpose } = {}) {
  if (env.ORGIAST_USER_TASK_GATE === '0') return { ok: true, findings: [] };
  const result = checkUserTaskDelegation({ draft: text, purpose });
  if (result.ok) return result;
  const error = new Error(formatUserTaskFindings(result.findings));
  error.code = 'USER_TASK_DELEGATION_BLOCKED';
  error.findings = result.findings;
  throw error;
}
