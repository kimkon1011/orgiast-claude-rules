#!/usr/bin/env node
/**
 * 台帳⇔営業アプリの双方向同期計画生成（既定 dry-run）。
 * 書き込み（POST/PATCH）は呼び出し側が --apply-sync フラグで明示したときだけ実行する。
 *
 * ## 出力 plan
 * - toApp: 台帳にあって営業アプリに無い案件の追加計画
 * - toLedger: 営業アプリにあって台帳に無い案件のタブ行
 * - conflicts: 状態の食い違い（自動では直さない）
 *
 * ## 使用例
 * ```js
 * import { generateSyncPlan } from "./lib/sales-app-sync.mjs";
 * const plan = generateSyncPlan(reconcileResult, ledgerCases, config);
 * ```
 */
import { loadSalesAppConfig, supabaseSelect, hasSupabaseCreds } from "./sales-app-read.mjs";
import { baseDealCode, normalizeCompanyName, isMasterDone } from "./sales-app-read.mjs";

/** 同期追加から除外する台帳状態（失注／納品完了／キャンセル） */
export const SYNC_EXCLUDED_STATES = new Set(["失注", "納品完了", "キャンセル"]);

/** 台帳状態 → 営業アプリ status マッピング */
export function ledgerStateToAppStatus(state) {
  const s = String(state ?? "").trim();
  if (isMasterDone(s)) return "受注";
  return "進行中";
}

/**
 * 既存 deal から最頻の sales_owner 表記を集計する。
 * @param {Array} deals - 佐藤担当の既存 deal 配列
 * @returns {string} 最頻の sales_owner 値、同率時は最初のもの
 */
export function majoritySalesOwner(deals = []) {
  const counts = new Map();
  for (const d of deals) {
    const owner = String(d.sales_owner || "").trim();
    if (!owner) continue;
    counts.set(owner, (counts.get(owner) || 0) + 1);
  }
  if (!counts.size) return "佐藤優奈";
  let best = "", bestCount = 0;
  for (const [owner, count] of counts) {
    if (count > bestCount) { best = owner; bestCount = count; }
  }
  return best;
}

/**
 * 既存 deal から最頻の product_type を集計する。
 * @param {Array} deals - 既存 deal 配列（佐藤担当に絞るなど）
 * @returns {string} 最頻の product_type、無ければ 'イベント'
 */
export function majorityProductType(deals = []) {
  const counts = new Map();
  for (const d of deals) {
    const pt = String(d.product_type || "").trim();
    if (!pt) continue;
    counts.set(pt, (counts.get(pt) || 0) + 1);
  }
  if (!counts.size) return "イベント";
  let best = "", bestCount = 0;
  for (const [pt, count] of counts) {
    if (count > bestCount) { best = pt; bestCount = count; }
  }
  return best;
}

/**
 * 同じ customer_id の既存 deal から product_type を取得。
 * 無ければ佐藤担当全 deal からの最頻値を使う。
 */
export function resolveProductType(customerId, allDeals, satoDeals) {
  if (customerId) {
    const sameCustomer = allDeals.filter((d) => d.customer_id === customerId && d.product_type);
    if (sameCustomer.length) {
      return majorityProductType(sameCustomer);
    }
  }
  return majorityProductType(satoDeals);
}

/**
 * 営業アプリのブラウザ詳細URLを生成する。
 * NEXT_PUBLIC_APP_URL があればそれを使い、なければ空文字を返す。
 */
export function appDealUrl(dealId, appUrl) {
  if (!appUrl || !dealId) return "";
  const base = appUrl.replace(/\/$/, "");
  return `${base}/deals/${encodeURIComponent(dealId)}`;
}

/**
 * 同期計画を生成する（dry-run可／POST/PATCHは含まない）。
 *
 * @param {Object} reconcileResult - reconcileSalesAppWithLedger の戻り値
 *   { rows: [...], appOnlyDeals: [...] }
 * @param {Array} ledgerCases - extractCases の戻り値（台帳案件一覧）
 * @param {Object} config - Supabase 接続設定（loadSalesAppConfig の戻り値）
 * @param {Object} [opts]
 * @param {Array} [opts.allDeals] - 全佐藤関連 deal（fetchSatoRelatedDeals の戻り値）
 * @param {string} [opts.appUrl] - NEXT_PUBLIC_APP_URL
 * @returns {Object} { toApp: Array, toLedger: Array, conflicts: Array }
 */
export function generateSyncPlan(
  reconcileResult = {},
  ledgerCases = [],
  config = null,
  opts = {},
) {
  const { rows = [], appOnlyDeals = [] } = reconcileResult;
  const allDeals = opts.allDeals || [];
  const satoDeals = allDeals.filter((d) => /佐藤/.test(String(d.sales_owner || "")));
  const appUrl = opts.appUrl || "";
  const customerCache = opts.customerById || new Map();

  // ─────────────── toApp (台帳→アプリ) ───────────────

  /** baseCode → plan のマップ（前金/残金は1件にまとめる） */
  const toAppByCode = new Map();

  for (const row of rows) {
    // 「営業アプリ未登録」のみ対象
    if (!row.discrepancy?.includes("営業アプリ未登録")) continue;

    // 台帳で重複している行は除外（BIGT の2行目など）
    if (row.discrepancy?.includes("マスター内で重複")) continue;

    // 対応する caseItem を探す
    const caseItem = row.code
      ? ledgerCases.find((c) => c.code === row.code)
      : null;
    if (!caseItem) continue;
    // 失注/納品完了/キャンセルは追加しない
    if (SYNC_EXCLUDED_STATES.has(caseItem.state)) continue;

    const baseCode = baseDealCode(caseItem.code);
    if (!baseCode) continue;

    // 同一 baseCode で既に追加済みならスキップ（前金/残金まとめ）
    if (toAppByCode.has(baseCode)) continue;

    // 既にアプリに同じ baseCode の deal があるか確認
    const existing = allDeals.find((d) => baseDealCode(d.deal_code) === baseCode);
    if (existing) continue;

    // customer 解決: 正規化会社名が一致する既存 customer を探す
    const companyKey = normalizeCompanyName(caseItem.client);
    let customerId = null;
    let newCustomer = null;
    if (companyKey) {
      for (const [cid, c] of customerCache) {
        if (normalizeCompanyName(c.company_name) === companyKey) {
          customerId = cid;
          break;
        }
      }
      if (!customerId) {
        // 全 customers から会社名一致を探す（customerCache に無い場合）
        // ここでは空として扱い、書き込み時に解決する
      }
    }

    const salesOwner = majoritySalesOwner(satoDeals);

    const dealPlan = {
      code: baseCode,
      company: caseItem.client,
      companyKey,
      title: caseItem.name,
      masterState: caseItem.state,
      appStatus: ledgerStateToAppStatus(caseItem.state),
      salesOwner,
      customerId,
      newCustomer: newCustomer ? { company_name: caseItem.client } : null,
    };

    toAppByCode.set(baseCode, dealPlan);
  }

  const toApp = [...toAppByCode.values()];

  // ─────────────── toLedger (アプリ→台帳タブ) ───────────────

  const toLedger = appOnlyDeals.map((a) => ({
    company: a.company || "",
    title: a.title || "",
    status: a.status || "",
    nextContactDate: a.next_contact_date || "",
    latestAt: a.latestAt || "",
    count14d: 0, // appOnlyDeals には count14d が無い場合がある
    dealId: a.dealId || "",
    url: appDealUrl(a.dealId, appUrl),
  }));

  // count14d を appOnlyDeals から引き継ぐ
  for (const entry of toLedger) {
    const src = appOnlyDeals.find((a) => a.dealId === entry.dealId);
    if (src && typeof src.count14d === "number") entry.count14d = src.count14d;
  }

  // ─────────────── conflicts ───────────────

  const conflicts = [];
  for (const row of rows) {
    if (!row.discrepancy?.includes("状態食い違い")) continue;
    conflicts.push({
      code: row.code || "",
      company: row.company || "",
      name: row.name || "",
      masterState: row.masterState || "",
      salesState: row.salesState || "",
      latestAt: row.latestActivityAt || "",
    });
  }

  return {
    toApp,
    toLedger,
    conflicts,
  };
}

/**
 * 同期計画を1行の日報文字列にまとめる。
 * @param {Object} plan - generateSyncPlan の戻り値
 * @param {boolean} dryRun - dry-run かどうか
 * @returns {string}
 */
export function syncPlanReportLine(plan = {}, dryRun = false) {
  const toAppCount = plan.toApp?.length || 0;
  const toLedgerCount = plan.toLedger?.length || 0;
  const conflictCount = plan.conflicts?.length || 0;
  const suffix = dryRun ? "（予定）" : "";
  return `・同期: アプリへ追加 ${toAppCount}件／台帳タブへ追加 ${toLedgerCount}件／状態の食い違い ${conflictCount}件（自動では直さない）${suffix}`;
}