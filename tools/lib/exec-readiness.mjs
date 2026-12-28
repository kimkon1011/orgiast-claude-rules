// 事故#103（能力境界と代替・作業量を示さず振込入力を人へ渡した）の再発防止も扱う実行準備カード。
// 値はファイルで受け、Drive へは書かない（Drive への書き込みは呼ぶ側が既存の道具で行う）。
// 事故#98（給与振込当日に、AI側の到達経路を1つも試さず人へ到達確認を依頼した）の再発防止。

import { randomBytes } from 'node:crypto';
import { findLimits } from './ai-capability-limits.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const EXEC_KINDS = ['transfer', 'submit', 'send', 'order'];

// カードの6項目。本人にしかできない一点（humanStep）以外は AI 側で done にする。
export const EXEC_ITEMS = ['reach', 'humanStep', 'payee', 'amount', 'balance', 'cutoff'];

// JST で YYYY-MM-DD HH:MM（約束台帳の期限欄と同じ書式。タイムゾーン接尾辞は付けない）。
export function jstStamp(ms) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(ms));
}

// --- detect: 取り消せない期限つきの実行の文を見つける ---

const EXEC_KIND_WORDS = [
  { kind: 'transfer', re: /支払日|振込|振り込|給与/ },
  { kind: 'submit', re: /提出|締切|締め切り/ },
  { kind: 'send', re: /送信/ },
  { kind: 'order', re: /申込|申し込み|発注|予約の確定/ },
];
const DATE_HINT_RE = /今日|本日|明日|\d+月\d+日|\d+\/\d+|\d+日/;

export function detect(text, now = new Date()) {
  const sentences = text.split(/[。！？!?\n\r]+/);
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    const kindHit = EXEC_KIND_WORDS.find(k => k.re.test(s));
    if (!kindHit) continue;
    const dateHint = s.match(DATE_HINT_RE);
    if (!dateHint) continue;
    return { target: true, kind: kindHit.kind, dateHint: dateHint[0], sentence: s, knownLimits: findLimits(text, { kind: kindHit.kind }) };
  }
  return { target: false };
}

// --- カードの作成 ---

function generateId(atMs) {
  const [date, time] = jstStamp(atMs).split(' ');
  return `exec-${date.replaceAll('-', '')}-${time.replace(':', '')}-${randomBytes(2).toString('hex')}`;
}

export function createCard({ id, title, kind, cutoffAt, createdAt, now = new Date() }) {
  if (!EXEC_KINDS.includes(kind)) {
    throw new Error(`kind は ${EXEC_KINDS.join('|')} のどれかです: ${kind}`);
  }
  const cutoffMs = Date.parse(cutoffAt);
  if (Number.isNaN(cutoffMs)) throw new Error(`cutoffAt が日付として読めません: ${cutoffAt}`);
  const createdMs = createdAt != null ? Date.parse(createdAt) : now.getTime();
  if (Number.isNaN(createdMs)) throw new Error(`createdAt が日付として読めません: ${createdAt}`);
  const card = {
    id: id ?? generateId(createdMs),
    title: title ?? '',
    kind,
    cutoffAt,
    createdAt: createdAt ?? new Date(createdMs).toISOString(),
    items: {},
  };
  for (const key of EXEC_ITEMS) {
    card.items[key] = { status: 'todo', at: null, how: null, note: null };
  }
  card.items.humanStep.alternatives = null;
  card.items.humanStep.effort = null;
  card.items.amount.variants = null;
  return card;
}

// --- 準備期限 ---

// cutoffAt − max(2時間, (cutoffAt − createdAt) × 0.2)。
// ただし結果が createdAt+60分 より前になるときは createdAt+60分（当日着手の救済）。
export function readinessDeadline(card) {
  const cutoffMs = Date.parse(card.cutoffAt);
  const createdMs = Date.parse(card.createdAt);
  const marginMs = Math.max(2 * HOUR, (cutoffMs - createdMs) * 0.2);
  return new Date(Math.max(cutoffMs - marginMs, createdMs + 60 * MINUTE));
}

// --- 判定 ---

const VALID_STATUS = ['done', 'human', 'todo'];

export function checkCard(card, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const missing = [];
  const warnings = [];
  const items = card.items ?? {};
  for (const key of EXEC_ITEMS) {
    const item = items[key];
    if (!item) {
      missing.push(`${key}: 項目がありません`);
      continue;
    }
    if (!VALID_STATUS.includes(item.status)) {
      missing.push(`${key}: status「${item.status}」は書式外です（done|human|todo）`);
      continue;
    }
    if (item.status === 'todo') {
      missing.push(`${key}: 未着手（todo）`);
      continue;
    }
    if (item.status === 'human' && key !== 'humanStep') {
      missing.push(`${key}: human は本人の一点（humanStep）にだけ置けます`);
      continue;
    }
    if (key === 'humanStep' && item.status === 'human' && !String(item.note ?? '').trim()) {
      missing.push('humanStep: 止まった画面（note）が空です');
    }
    if (key === 'humanStep' && item.status === 'human') {
      if (!Array.isArray(item.alternatives) || item.alternatives.length === 0) missing.push('humanStep: 試した代替（alternatives）がありません');
      if (item.effort == null || (typeof item.effort === 'string' && !item.effort.trim()) || (typeof item.effort === 'object' && Object.keys(item.effort).length === 0)) missing.push('humanStep: 人の作業量（effort）がありません');
    }
    if (key === 'reach' && item.status === 'done' && !String(item.how ?? '').trim()) {
      missing.push('reach: 到達点の画面名（how）が空です');
    }
  }
  const amount = items.amount;
  if (amount && Array.isArray(amount.variants) && amount.variants.length === 1) {
    warnings.push(`amount: 金額の分岐が1通りだけです（${amount.variants[0].label ?? 'ラベルなし'}）。確認漏れがないか見直してください`);
  }
  const deadline = readinessDeadline(card);
  const overdue = nowMs > deadline.getTime() && missing.length > 0;
  return { ok: missing.length === 0, missing, warnings, overdue, readinessDeadline: deadline };
}

// --- 約束台帳への1行 ---

// tools/promise-watch.mjs の parseLedger が読める書式
// （| 約束ID | 宣言日時 | 宣言者 | 対象指示ID | 期限 | 切替の実行者 | 切替の内容 |、期限は YYYY-MM-DD HH:MM）。
export function promiseLine(card) {
  const deadline = readinessDeadline(card);
  const content = `実行準備カード ${card.id} の6項目を済ませ本人の一点だけにする`;
  return `| P-${card.id} | ${jstStamp(Date.parse(card.createdAt))} | ふわ | ${card.id} | ${jstStamp(deadline.getTime())} | ふわ | ${content} |`;
}
