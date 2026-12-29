#!/usr/bin/env node
// tools/x0093-cache-break-4ops.mjs — X-0093: キャッシュを壊す4動作のコスト試算
// 使い方: node tools/x0093-cache-break-4ops.mjs [--turns N] [--json]
// 4つのキャッシュ破壊操作をそれぞれ独立したシナリオでモデル化し、
// 「悪い習慣」vs「良い習慣」のコスト差を計算する。
// 出典: AIニュース投稿「キャッシュを壊す4動作を止める」
//    (1)時間位置 (2)ツール順 (3)履歴書換 (4)間隔超過
// 外部APIは呼ばない。node標準モジュールのみ。

import { isEntry } from './is-entry.mjs';

export const CONSTANTS = Object.freeze({
  tokens: Object.freeze({
    SYSTEM: 2_000,
    SHARED_DOCS: 30_000,
    TOOLS: 5_000,
    TIME: 15,
    Q: 700,
    A: 5_000,
    TURN_TOKENS: 5_700,
  }),
  rates: Object.freeze({
    INPUT: 3.00,
    CACHE_WRITE: 3.75,
    CACHE_READ: 0.30,
    OUTPUT: 15.00,
  }),
  DEFAULT_TURNS: 10,
});

const MILLION = 1_000_000;
const tokenCost = (tokens, rate) => (tokens * rate) / MILLION;
const roundMoney = (v) => Math.round(v * 100_000_000) / 100_000_000;

function normalizeTurns(turns) {
  const value = turns ?? CONSTANTS.DEFAULT_TURNS;
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    throw new RangeError('turns は1〜100の整数で指定してください。');
  }
  return value;
}
// ── Op1: 現在時刻の位置 ──
// bad: 時刻がシステム先頭 → セッション間で接頭辞が変わり全書込
// good: 時刻がユーザー末尾 → SYS+SHARED+TOOLSが一致し読取可能
export function simulateOp1({ turns, sessions } = {}) {
  const t = normalizeTurns(turns);
  const s = sessions ?? 2;
  const { SYSTEM, SHARED_DOCS, TOOLS, Q, A } = CONSTANTS.tokens;
  const turnTk = Q + A;
  const stablePrefix = SYSTEM + SHARED_DOCS + TOOLS;
  const firstInput = stablePrefix + Q;
  const outCost = tokenCost(s * t * A, CONSTANTS.rates.OUTPUT);

  // bad: 時刻がシステム先頭 → セッションごとに接頭辞が変わる
  // 同一セッション内では時刻は変わらないので通常の読取+書込
  // 差が出るのは2セッション目以降：システム接頭辞が異なり全書込
  let badWrite = 0;
  let badRead = 0;
  for (let sess = 0; sess < s; sess++) {
    for (let i = 0; i < t; i++) {
      if (i === 0) {
        badWrite += stablePrefix + Q;
      } else if (sess === 0) {
        badRead += stablePrefix + i * turnTk;
        badWrite += turnTk;
      } else {
        badWrite += stablePrefix + i * turnTk + Q;
      }
    }
  }

  let goodRead = 0;
  let goodWrite = 0;
  for (let sess = 0; sess < s; sess++) {
    for (let i = 0; i < t; i++) {
      if (sess === 0 && i === 0) {
        goodWrite += firstInput;
      } else if (sess === 0) {
        goodRead += stablePrefix + i * turnTk;
        goodWrite += turnTk;
      } else if (i === 0) {
        goodRead += stablePrefix;
        goodWrite += Q;
      } else {
        goodRead += stablePrefix + i * turnTk;
        goodWrite += turnTk;
      }
    }
  }

  const badCost = roundMoney(
    tokenCost(badWrite, CONSTANTS.rates.CACHE_WRITE) +
    tokenCost(badRead, CONSTANTS.rates.CACHE_READ) +
    outCost
  );
  const goodCost = roundMoney(
    tokenCost(goodWrite, CONSTANTS.rates.CACHE_WRITE) +
    tokenCost(goodRead, CONSTANTS.rates.CACHE_READ) +
    outCost
  );

  return {
    name: 'Op1: 現在時刻の位置',
    badLabel: '時刻がシステム先頭（CACHE_WRITEのみ）',
    goodLabel: '時刻がユーザー末尾（セッション間CACHE_READ）',
    sessions: s,
    turnsPerSession: t,
    bad: { totalCost: badCost, inputWrite: badWrite, inputRead: badRead },
    good: { totalCost: goodCost, inputWrite: goodWrite, inputRead: goodRead },
    savingsPct: roundMoney((1 - goodCost / badCost) * 100),
  };
}
// ── Op2: Tools/MCP JSON順 ──
// bad: JSONキー順が毎回変わる → TOOLS境界で接頭辞が切れ、
//      SYS+SHARED以降（TOOLS+HIST+Q）を毎回書込
// good: JSON順固定 → 初回以降は読取が拡大
export function simulateOp2({ turns } = {}) {
  const t = normalizeTurns(turns);
  const { SYSTEM, SHARED_DOCS, TOOLS, Q, A } = CONSTANTS.tokens;
  const turnTk = Q + A;
  const stablePrefix = SYSTEM + SHARED_DOCS;
  const fullFirst = stablePrefix + TOOLS + Q;
  const outCost = tokenCost(t * A, CONSTANTS.rates.OUTPUT);

  let badWrite = 0;
  let badRead = 0;
  for (let i = 0; i < t; i++) {
    if (i === 0) {
      badWrite += fullFirst;
    } else {
      badRead += stablePrefix;
      badWrite += TOOLS + i * turnTk + Q;
    }
  }

  let goodWrite = 0;
  let goodRead = 0;
  for (let i = 0; i < t; i++) {
    if (i === 0) {
      goodWrite += fullFirst;
    } else {
      goodRead += fullFirst + (i - 1) * turnTk;
      goodWrite += turnTk;
    }
  }

  const badCost = roundMoney(
    tokenCost(badWrite, CONSTANTS.rates.CACHE_WRITE) +
    tokenCost(badRead, CONSTANTS.rates.CACHE_READ) +
    outCost
  );
  const goodCost = roundMoney(
    tokenCost(goodWrite, CONSTANTS.rates.CACHE_WRITE) +
    tokenCost(goodRead, CONSTANTS.rates.CACHE_READ) +
    outCost
  );

  return {
    name: 'Op2: Tools/MCP JSON順',
    badLabel: 'JSON順が毎回変動（TOOLS境界で不一致）',
    goodLabel: 'JSON順が固定（TOOLSまで一致、読取拡大）',
    turns: t,
    bad: { totalCost: badCost, inputWrite: badWrite, inputRead: badRead },
    good: { totalCost: goodCost, inputWrite: goodWrite, inputRead: goodRead },
    savingsPct: roundMoney((1 - goodCost / badCost) * 100),
  };
}
// ── Op3: 履歴の書換・削除 ──
// bad: 中央のターンで過去履歴を圧縮/削除 → 接頭辞が変わりキャッシュリセット
// good: 履歴をそのまま保持 → 接頭辞が連続して一致
//
// モデル: 10ターンのうち、ターン5終了後に履歴を圧縮（badのみ）。
// bad: ターン6の入力が [SYS+SHARED+TOOLS+圧縮履歴] となり、新旧の接頭辞が一致しない
// → ターン6の入力を全部CACHE_WRITE
// good: ターン6も [SYS+SHARED+TOOLS+累積履歴] を保ち、読取継続
export function simulateOp3({ turns, compressAfter } = {}) {
  const t = normalizeTurns(turns);
  const compressAt = compressAfter ?? Math.floor(t / 2);
  const { SYSTEM, SHARED_DOCS, TOOLS, Q, A } = CONSTANTS.tokens;
  const turnTk = Q + A;
  const fullFirst = SYSTEM + SHARED_DOCS + TOOLS + Q;
  const outCost = tokenCost(t * A, CONSTANTS.rates.OUTPUT);

  let badWrite = 0;
  let badRead = 0;
  for (let i = 0; i < t; i++) {
    if (i === 0) {
      badWrite += fullFirst;
    } else if (i <= compressAt) {
      badRead += SYSTEM + SHARED_DOCS + TOOLS + i * turnTk;
      badWrite += turnTk;
    } else {
      // 圧縮後：履歴が短くなり接頭辞が変わる → 全書込（特別価格で計算し直し）
      const compressedHistLen = compressAt * turnTk;
      badWrite += SYSTEM + SHARED_DOCS + TOOLS + compressedHistLen + Q;
      badRead += 0;
    }
  }

  let goodWrite = 0;
  let goodRead = 0;
  for (let i = 0; i < t; i++) {
    if (i === 0) {
      goodWrite += fullFirst;
    } else {
      goodRead += fullFirst + (i - 1) * turnTk;
      goodWrite += turnTk;
    }
  }

  const badCost = roundMoney(
    tokenCost(badWrite, CONSTANTS.rates.CACHE_WRITE) +
    tokenCost(badRead, CONSTANTS.rates.CACHE_READ) +
    outCost
  );
  const goodCost = roundMoney(
    tokenCost(goodWrite, CONSTANTS.rates.CACHE_WRITE) +
    tokenCost(goodRead, CONSTANTS.rates.CACHE_READ) +
    outCost
  );

  return {
    name: 'Op3: 履歴の書換・削除',
    badLabel: '中間ターンで履歴圧縮（接頭辞リセット）',
    goodLabel: '履歴をそのまま保持（読取継続）',
    turns: t,
    compressAfter: compressAt,
    bad: { totalCost: badCost, inputWrite: badWrite, inputRead: badRead },
    good: { totalCost: goodCost, inputWrite: goodWrite, inputRead: goodRead },
    savingsPct: roundMoney((1 - goodCost / badCost) * 100),
  };
}
// ── Op4: 10分以上の間隔（TTL切れ） ──
// bad: リクエスト間が5分超（TTL期限切れ）→ 毎回接頭辞を全書込
// good: リクエスト間が5分以内 → 読取継続
export function simulateOp4({ turns } = {}) {
  const t = normalizeTurns(turns);
  const { SYSTEM, SHARED_DOCS, TOOLS, Q, A } = CONSTANTS.tokens;
  const turnTk = Q + A;
  const fullFirst = SYSTEM + SHARED_DOCS + TOOLS + Q;
  const outCost = tokenCost(t * A, CONSTANTS.rates.OUTPUT);

  // bad: 毎回TTL切れ → 全ターンCACHE_WRITE（初回と同じ構造）
  let badWrite = 0;
  for (let i = 0; i < t; i++) {
    badWrite += SYSTEM + SHARED_DOCS + TOOLS + i * turnTk + Q;
  }

  let goodWrite = 0;
  let goodRead = 0;
  for (let i = 0; i < t; i++) {
    if (i === 0) {
      goodWrite += fullFirst;
    } else {
      goodRead += fullFirst + (i - 1) * turnTk;
      goodWrite += turnTk;
    }
  }

  const badCost = roundMoney(
    tokenCost(badWrite, CONSTANTS.rates.CACHE_WRITE) + outCost
  );
  const goodCost = roundMoney(
    tokenCost(goodWrite, CONSTANTS.rates.CACHE_WRITE) +
    tokenCost(goodRead, CONSTANTS.rates.CACHE_READ) +
    outCost
  );

  return {
    name: 'Op4: 10分以上の間隔（TTL切れ）',
    badLabel: '毎回5分超インターバル（全ターン書込）',
    goodLabel: '5分以内の連続送信（読取継続）',
    turns: t,
    bad: { totalCost: badCost, inputWrite: badWrite, inputRead: 0 },
    good: { totalCost: goodCost, inputWrite: goodWrite, inputRead: goodRead },
    savingsPct: roundMoney((1 - goodCost / badCost) * 100),
  };
}
// ── 全Op一括実行 ──
export function runAll({ turns } = {}) {
  const t = normalizeTurns(turns);
  return {
    op1: simulateOp1({ turns: t }),
    op2: simulateOp2({ turns: t }),
    op3: simulateOp3({ turns: t }),
    op4: simulateOp4({ turns: t }),
  };
}

function printReport(result) {
  const ops = [result.op1, result.op2, result.op3, result.op4];
  console.log('X-0093 キャッシュを壊す4動作 コスト試算');
  console.log(`前提: 10ターンセッション、Anthropic Sonnetクラス料金率`);
  console.log(`SYS=${CONSTANTS.tokens.SYSTEM} SHARED=${CONSTANTS.tokens.SHARED_DOCS} TOOLS=${CONSTANTS.tokens.TOOLS} Q=${CONSTANTS.tokens.Q} A=${CONSTANTS.tokens.A}`);
  console.log('');
  console.log('操作 | 悪い習慣 | 良い習慣 | 削減率');
  console.log('----|----------|----------|-------');
  for (const op of ops) {
    const pct = op.savingsPct.toFixed(1);
    console.log(`${op.name} | $${op.bad.totalCost.toFixed(4)} | $${op.good.totalCost.toFixed(4)} | ${pct}%`);
    console.log(`  bad : ${op.badLabel}`);
    console.log(`  good: ${op.goodLabel}`);
    console.log('');
  }
}

function main() {
  const args = process.argv.slice(2);
  const turnsIdx = args.indexOf('--turns');
  const turns = turnsIdx >= 0 ? Number(args[turnsIdx + 1]) : CONSTANTS.DEFAULT_TURNS;
  const result = runAll({ turns });
  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printReport(result);
  }
}

if (isEntry(import.meta.url)) {
  try { main(); }
  catch (err) {
    console.error('Error:', err.message);
    process.exitCode = 1;
  }
}