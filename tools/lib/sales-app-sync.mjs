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
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadSalesAppConfig, supabaseSelect, hasSupabaseCreds, readSyncCatalog } from "./sales-app-read.mjs";
import { baseDealCode, normalizeCompanyName, isMasterDone } from "./sales-app-read.mjs";

/** 同期追加から除外する台帳状態（失注／納品完了／キャンセル） */
export const SYNC_EXCLUDED_STATES = new Set(["失注", "納品完了", "キャンセル"]);

/** 相手未確定時に会社名欄へ入るプレースホルダー。 */
export function isPlaceholderCompany(value) {
  const name = String(value ?? "").normalize("NFKC").trim();
  return !name || /^(?:起業予定|創業予定|会社設立予定|\(?不明\)?|不明|未定|個人|個人客|一般|なし|無し|該当なし|unknown)$/i.test(name);
}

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
 * @returns {Object} { toApp: Array, toLedger: Array, conflicts: Array, skipped: Array }
 */
export function generateSyncPlan(
  reconcileResult = {},
  ledgerCases = [],
  config = null,
  opts = {},
) {
  const { rows = [], appOnlyDeals = [] } = reconcileResult;
  const allDeals = opts.allDeals || [];
  const activeDeals = allDeals.filter((d) => !d.archived_at);
  const satoDeals = allDeals.filter((d) => /佐藤/.test(String(d.sales_owner || "")));
  const appUrl = opts.appUrl || "";
  const customerCache = opts.customerById || new Map();

  // ─────────────── toApp (台帳→アプリ) ───────────────

  /** baseCode → plan のマップ（前金/残金は1件にまとめる） */
  const toAppByCode = new Map();
  /** 除外された案件（code, company, name, reasons） */
  const skipped = [];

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

    const companyKey = normalizeCompanyName(caseItem.client);

    // ──── 二重登録防止チェック (a)/(b)/(c) ────
    const skipReasons = [];

    // (a) 同じ baseDealCode の deal がアプリにある
    const existing = activeDeals.find((d) => baseDealCode(d.deal_code) === baseCode);
    if (existing) skipReasons.push("a");

    // (c) reconcile 行の照合結果が「一致なし」以外（何かの deal に照合済み）
    if (row.matchMethod && row.matchMethod !== "一致なし") {
      if (!skipReasons.includes("c")) skipReasons.push("c");
    }

    // (b) 正規化会社名が一致する customer に archived_at が空の deal が1件以上ある
    if (companyKey && !skipReasons.includes("a")) {
      for (const d of activeDeals) {
        const cust = customerCache.get(d.customer_id);
        if (cust && normalizeCompanyName(cust.company_name) === companyKey) {
          skipReasons.push("b");
          break;
        }
      }
    }

    if (skipReasons.length > 0) {
      skipped.push({ code: baseCode, company: caseItem.client, name: caseItem.name, reasons: skipReasons });
      continue;
    }

    // ──── customer 解決 ────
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
    const productType = resolveProductType(customerId, allDeals, satoDeals);

    const dealPlan = {
      code: baseCode,
      company: caseItem.client,
      companyKey,
      title: caseItem.name,
      masterState: caseItem.state,
      appStatus: ledgerStateToAppStatus(caseItem.state),
      salesOwner,
      productType,
      customerId,
      newCustomer: customerId ? null : { company_name: caseItem.client },
    };

    toAppByCode.set(baseCode, dealPlan);
  }

  const toApp = [...toAppByCode.values()];
  for (const candidate of opts.outsideCases || []) {
    if (candidate.category !== "確定" || candidate.role !== "顧客") continue;
    const companyKey = normalizeCompanyName(candidate.company);
    const state = candidate.state || candidate.inMasterState || "";
    if (!companyKey || isPlaceholderCompany(candidate.company) || SYNC_EXCLUDED_STATES.has(state)) continue;
    const code = baseDealCode(candidate.code || candidate.inMasterCode) || null;
    const customerIds = [...customerCache].filter(([, c]) => normalizeCompanyName(c.company_name) === companyKey).map(([id]) => id);
    const reasons = [];
    if (code && activeDeals.some(d => baseDealCode(d.deal_code) === code)) reasons.push("a");
    if (activeDeals.some(d => customerIds.includes(d.customer_id))) reasons.push("b");
    if (toApp.some(item => item.companyKey === companyKey || (code && item.code === code))) reasons.push("planned");
    if (reasons.length) {
      skipped.push({ code, company: candidate.company, name: candidate.caseTitle, reasons });
      continue;
    }
    const customerId = customerIds[0] || null;
    toApp.push({
      code, company: candidate.company, companyKey,
      title: candidate.caseTitle || candidate.caseTitles || candidate.company,
      masterState: state, appStatus: ledgerStateToAppStatus(state),
      salesOwner: majoritySalesOwner(satoDeals),
      productType: resolveProductType(customerId, allDeals, satoDeals),
      customerId, newCustomer: customerId ? null : { company_name: candidate.company },
      source: "outside-inventory", evidenceUrl: candidate.gmailUrl || "",
    });
  }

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
    skipped,
  };
}

/**
 * 同期計画を1行の日報文字列にまとめる。
 * @param {Object} plan - generateSyncPlan の戻り値
 * @param {boolean} dryRun - dry-run かどうか
 * @returns {string}
 */
export function syncPlanReportLine(plan = {}, dryRun = false, syncResult = null) {
  const toAppCount = plan.toApp?.length || 0;
  const toLedgerCount = plan.toLedger?.length || 0;
  const conflictCount = plan.conflicts?.length || 0;
  const suffix = dryRun ? "（予定）" : "";
  if (syncResult) {
    return `・同期: アプリへ追加 ${syncResult.applied}件（成功）／スキップ ${syncResult.skipped}件／エラー ${syncResult.errors.length}件／台帳タブへ追加 ${toLedgerCount}件／状態の食い違い ${conflictCount}件（自動では直さない）`;
  }
  return `・同期: アプリへ追加 ${toAppCount}件／台帳タブへ追加 ${toLedgerCount}件／状態の食い違い ${conflictCount}件（自動では直さない）${suffix}`;
}

// ─────────── 書き込み用 fetch ───────────

/**
 * POST/PATCH を許可する fetch ラッパ。
 * 呼び出し側が渡した fetchImpl を使う（テストで差し替え可能）。
 */
export function createSupabaseWriteFetch(fetchImpl = globalThis.fetch) {
  return (input, init = {}) => fetchImpl(input, init);
}

export function defaultSyncPlanDir(home = os.homedir()) {
  return path.join(home, ".claude", "satou-secretary");
}

export function defaultUndoDir(home = os.homedir()) {
  return path.join(home, ".claude", "satou-secretary");
}

/**
 * 台帳の案件を1件ずつ営業アプリへ書き込む。
 *
 * 1. customer が無ければ customers テーブルに POST
 * 2. 同じ deal_code の deal が無いか GET で再確認
 * 3. deals テーブルに POST（`Prefer: return=representation` で id を受け取る）
 * 4. undo ログ（sync-undo-YYYY-MM-DD.jsonl）に追記
 *
 * @param {Object} plan - generateSyncPlan の戻り値（toApp 配列）
 * @param {Object} config - { url, key, supabaseUrl, supabaseKey }
 * @param {Object} [opts]
 * @param {Function} [opts.fetchImpl] - テスト用モック fetch
 * @param {string} [opts.undoDir] - undo ログの保存先
 * @returns {Promise<Object>} { ok, applied, skipped, errors, undoFile }
 */
export async function applySyncPlan(plan = {}, config = {}, opts = {}) {
  const toApp = plan.toApp || [];
  if (!toApp.length) return { ok: true, applied: 0, skipped: 0, errors: [], undoFile: null };
  if (!config?.url || !config?.key) {
    return { ok: false, applied: 0, skipped: 0, errors: ["Supabase接続情報なし"], undoFile: null };
  }
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const now = opts.now || new Date();
  const jstDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now);
  const undoDir = opts.undoDir || defaultUndoDir(os.homedir());
  fs.mkdirSync(undoDir, { recursive: true });
  const undoFile = path.join(undoDir, `sync-undo-${jstDate}.jsonl`);

  const headers = {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`,
    "Content-Type": "application/json",
  };

  let applied = 0, skipped = 0, errors = [];

  for (const item of toApp) {
    try {
      // 0. ProductType 必須チェック（customer 解決より先）
      const productType = item.productType || "";
      if (!productType) {
        errors.push(`${item.code}: product_type 未決定`);
        continue;
      }

      // 1. Customer 解決
      let customerId = item.customerId;
      if (item.source === "outside-inventory") {
        // 計画後に別担当が登録していても、全件の正規化名と有効dealを再照合する。
        const catalog = await readSyncCatalog(config, { fetchImpl });
        const matches = catalog.customers.filter(c => normalizeCompanyName(c.company_name) === item.companyKey);
        if (catalog.deals.some(d => !d.archived_at &&
            ((item.code && baseDealCode(d.deal_code) === baseDealCode(item.code)) ||
             matches.some(c => c.id === d.customer_id)))) {
          skipped++;
          continue;
        }
        customerId = matches[0]?.id || null;
      }
      if (!customerId && item.companyKey) {
        // 会社名一致の customer を検索
        const searchUrl = `${config.url}/rest/v1/customers?company_name=eq.${encodeURIComponent(item.companyKey)}&select=id`;
        const searchRes = await fetchImpl(searchUrl, { headers, method: "GET" });
        if (searchRes.ok) {
          const existing = await searchRes.json();
          if (existing && existing.length) {
            customerId = existing[0].id;
          }
        }
        if (!customerId) {
          // 新規 customer 作成
          const postRes = await fetchImpl(`${config.url}/rest/v1/customers`, {
            method: "POST",
            headers: { ...headers, Prefer: "return=representation" },
            body: JSON.stringify({ company_name: item.company }),
          });
          if (!postRes.ok) {
            const text = await postRes.text().catch(() => "");
            errors.push(`${item.code}: customer作成失敗 ${postRes.status} ${text.slice(0, 100)}`);
            continue;
          }
          const created = await postRes.json();
          customerId = created.id || created[0]?.id;
          // undo ログ: customer insert
          const logEntry = JSON.stringify({ table: "customers", id: customerId, action: "insert", at: new Date().toISOString(), code: item.code });
          fs.writeFileSync(undoFile, logEntry + "\n", { flag: "as" });
        }
      }

      if (!customerId) {
        errors.push(`${item.code}: customerID解決不能`);
        continue;
      }

      // 2. 同じ deal_code の deal が無いか再確認
      if (item.code) {
        const checkUrl = `${config.url}/rest/v1/deals?deal_code=eq.${encodeURIComponent(item.code)}&archived_at=is.null&select=id`;
        const checkRes = await fetchImpl(checkUrl, { headers, method: "GET" });
        if (checkRes.ok) {
          const existingDeal = await checkRes.json();
          if (existingDeal && existingDeal.length) {
            skipped++;
            continue; // 有効dealが既に存在する
          }
        }
      }

      // 4. Deal 作成
      const dealBody = {
        deal_code: item.code,
        deal_title: item.title,
        status: item.appStatus || "進行中",
        sales_owner: item.salesOwner || "佐藤優奈",
        customer_id: customerId,
        product_type: productType,
      };
      const postDeal = await fetchImpl(`${config.url}/rest/v1/deals`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(dealBody),
      });
      if (!postDeal.ok) {
        const text = await postDeal.text().catch(() => "");
        errors.push(`${item.code}: deal作成失敗 ${postDeal.status} ${text.slice(0, 100)}`);
        continue;
      }
      const dealResult = await postDeal.json();
      const dealId = dealResult.id || dealResult[0]?.id;
      applied++;
      // undo ログ: deal insert
      const logEntry = JSON.stringify({ table: "deals", id: dealId, action: "insert", at: new Date().toISOString(), code: item.code });
      fs.writeFileSync(undoFile, logEntry + "\n", { flag: "as" });
    } catch (e) {
      errors.push(`${item.code}: ${e.message}`);
    }
  }

  return { ok: !errors.length, applied, skipped, errors, undoFile };
}

/**
 * 指定日の同期を取り消す。
 * - action === "insert": deals → archived_at = now（論理削除）、customers → status = 'churned'
 * - action === "patch": before の値（status / progress）を PATCH で書き戻す
 * - action が無い・不明な行は errors に記録してスキップ
 *
 * @param {string} dateStr - YYYY-MM-DD 形式の日付
 * @param {Object} config - { url, key }
 * @param {Object} [opts]
 * @param {Function} [opts.fetchImpl]
 * @param {string} [opts.undoDir]
 * @returns {Promise<Object>} { ok, patchedDeals, patchedCustomers, patchedState, errors }
 */
export async function undoSync(dateStr, config = {}, opts = {}) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { ok: false, patchedDeals: 0, patchedCustomers: 0, patchedState: 0, errors: [`日付形式が正しくありません: ${dateStr}`] };
  }
  if (!config?.url || !config?.key) {
    return { ok: false, patchedDeals: 0, patchedCustomers: 0, patchedState: 0, errors: ["Supabase接続情報なし"] };
  }
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const undoDir = opts.undoDir || defaultUndoDir(os.homedir());
  const undoFile = path.join(undoDir, `sync-undo-${dateStr}.jsonl`);
  try {
    fs.statSync(undoFile);
  } catch {
    return { ok: true, patchedDeals: 0, patchedCustomers: 0, patchedState: 0, errors: [], note: `undoファイルなし: ${undoFile}` };
  }

  const lines = fs.readFileSync(undoFile, "utf8").trim().split("\n").filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);

  const now = new Date().toISOString();
  const headers = {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`,
    "Content-Type": "application/json",
  };
  const errors = [];
  let patchedDeals = 0, patchedCustomers = 0, patchedState = 0;

  for (const entry of lines) {
    try {
      const action = entry.action || "";
      if (!action) {
        errors.push(`不明なundo行: table=${entry.table} id=${entry.id} code=${entry.code || "?"}（action なし）`);
        continue;
      }

      if (action === "insert") {
        // insert: 作成取り消し（論理削除）
        if (entry.table === "deals" && entry.id) {
          const res = await fetchImpl(`${config.url}/rest/v1/deals?id=eq.${entry.id}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ archived_at: now }),
          });
          if (res.ok) patchedDeals++;
          else {
            const text = await res.text().catch(() => "");
            errors.push(`deal ${entry.id}: PATCH失敗 ${res.status} ${text.slice(0, 100)}`);
          }
        } else if (entry.table === "customers" && entry.id) {
          const res = await fetchImpl(`${config.url}/rest/v1/customers?id=eq.${entry.id}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ status: "churned" }),
          });
          if (res.ok) patchedCustomers++;
          else {
            const text = await res.text().catch(() => "");
            errors.push(`customer ${entry.id}: PATCH失敗 ${res.status} ${text.slice(0, 100)}`);
          }
        }
      } else if (action === "patch") {
        // patch: before の値を書き戻す
        if (entry.table === "deals" && entry.id && entry.before) {
          const patchBody = {};
          if (entry.before.status !== undefined) patchBody.status = entry.before.status;
          if (entry.before.progress !== undefined) patchBody.progress = entry.before.progress;
          if (!Object.keys(patchBody).length) {
            errors.push(`deal ${entry.id}: patch undo 対象なし（before に status/progress がない）`);
            continue;
          }
          const res = await fetchImpl(`${config.url}/rest/v1/deals?id=eq.${entry.id}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify(patchBody),
          });
          if (res.ok) patchedState++;
          else {
            const text = await res.text().catch(() => "");
            errors.push(`deal ${entry.id}: state PATCH失敗 ${res.status} ${text.slice(0, 100)}`);
          }
        } else {
          errors.push(`deal ${entry.id}: patch undo 不能（table/id/before 不足）`);
        }
      } else {
        errors.push(`不明なaction: ${action}（table=${entry.table} id=${entry.id} code=${entry.code || "?"}）`);
      }
    } catch (e) { errors.push(`${entry.table} ${entry.id}: ${e.message}`); }
  }

  return { ok: !errors.length, patchedDeals, patchedCustomers, patchedState, errors };
}
