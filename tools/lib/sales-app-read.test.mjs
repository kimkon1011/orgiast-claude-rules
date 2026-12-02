import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCompanyName,
  isActiveUnmatchedDeal,
  findMatchingDeals,
  detectDiscrepancies,
  reconcileRowsToSheet,
  discrepancySeverity,
  discrepancyReportLines,
  buildReconcileRow,
  reconcileSalesAppWithLedger,
  readSyncCatalog,
} from "./sales-app-read.mjs";

test("同期照合は全担当の顧客・dealをページングしGETのみ", async () => {
  const calls = [];
  const catalog = await readSyncCatalog({ url: "https://test.supabase.co", key: "test" }, {
    fetchImpl: async (url, options) => {
      assert.equal(options.method, "GET");
      const u = new URL(url); calls.push(u);
      const offset = Number(u.searchParams.get("offset"));
      return Response.json(Array.from({ length: offset === 0 ? 500 : 1 }, (_, i) => ({ id: String(offset + i) })));
    },
  });
  assert.equal(catalog.customers.length, 501);
  assert.equal(catalog.deals.length, 501);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(u => !u.searchParams.has("sales_owner")));
});

const NOW = new Date("2026-11-30T06:30:00+09:00");

// ─────────── normalizeCompanyName ───────────

test("normalizeCompanyName: 全角英数を正規化", () => {
  assert.equal(normalizeCompanyName("ＮＯＴＡ株式会社"), "nota");
});

test("normalizeCompanyName: 末尾様を除去", () => {
  assert.equal(normalizeCompanyName("SCYLOG株式会社様"), "scylog");
  assert.equal(normalizeCompanyName("SCYLOG株式会社"), "scylog");
});

test("normalizeCompanyName: 末尾御中を除去", () => {
  assert.equal(normalizeCompanyName("株式会社テスト御中"), "テスト");
});

test("normalizeCompanyName: タブを除去", () => {
  assert.equal(normalizeCompanyName("学校法人駿河台大学\t"), "駿河台大学");
});

test("normalizeCompanyName: 新しい法人格を除去", () => {
  assert.equal(normalizeCompanyName("学校法人駿河台大学"), "駿河台大学");
  assert.equal(normalizeCompanyName("社会福祉法人こうほうえん"), "こうほうえん");
  assert.equal(normalizeCompanyName("一般財団法人日本文化振興会"), "日本文化振興会");
  assert.equal(normalizeCompanyName("公益社団法人日本技術会"), "日本技術会");
  assert.equal(normalizeCompanyName("公益財団法人日本教育協会"), "日本教育協会");
});

test("normalizeCompanyName: 改行を除去", () => {
  assert.equal(
    normalizeCompanyName("株式会社\nテスト\n"),
    "テスト",
  );
});

test("normalizeCompanyName: 全角空白を除去", () => {
  assert.equal(
    normalizeCompanyName("株式会社　テスト"),
    "テスト",
  );
});

test("normalizeCompanyName: 既存の法人格除去が維持される", () => {
  assert.equal(normalizeCompanyName("株式会社テスト"), "テスト");
  assert.equal(normalizeCompanyName("合同会社テスト"), "テスト");
  assert.equal(normalizeCompanyName("有限会社テスト"), "テスト");
  assert.equal(normalizeCompanyName("一般社団法人テスト"), "テスト");
  assert.equal(normalizeCompanyName("医療法人テスト"), "テスト");
});

test("normalizeCompanyName: SCYLOGサンプル", () => {
  // SCYLOG株式会社様 → scylog, SCYLOG株式会社 → scylog
  assert.equal(normalizeCompanyName("SCYLOG株式会社様"), "scylog");
  assert.equal(normalizeCompanyName("SCYLOG株式会社"), "scylog");
});

test("normalizeCompanyName: 駿河台大学サンプル", () => {
  assert.equal(normalizeCompanyName("学校法人駿河台大学\t"), "駿河台大学");
  assert.equal(normalizeCompanyName("学校法人駿河台大学"), "駿河台大学");
});

test("normalizeCompanyName: NOTAサンプル", () => {
  assert.equal(normalizeCompanyName("ＮＯＴＡ株式会社"), "nota");
  assert.equal(normalizeCompanyName("NOTA株式会社"), "nota");
});

// ─────────── isActiveUnmatchedDeal ───────────

test("isActiveUnmatchedDeal: 受注も対象にする", () => {
  const deal = { status: "受注" };
  const activity = { count30d: 5, count14d: 3 };
  assert.equal(
    isActiveUnmatchedDeal(deal, activity, "サンプル株式会社", NOW),
    true,
  );
});

test("isActiveUnmatchedDeal: 受注でやり取りなし・next_contactなしはfalse", () => {
  const deal = { status: "受注" };
  const activity = { count30d: 0, count14d: 0 };
  assert.equal(
    isActiveUnmatchedDeal(deal, activity, "サンプル株式会社", NOW),
    false,
  );
});

test("isActiveUnmatchedDeal: 受注でnext_contact_dateが範囲内ならtrue", () => {
  const deal = { status: "受注", next_contact_date: "2026-11-25" };
  const activity = { count30d: 0, count14d: 0 };
  assert.equal(
    isActiveUnmatchedDeal(deal, activity, "サンプル株式会社", NOW),
    true,
  );
});

test("isActiveUnmatchedDeal: 受注でnext_contact_dateが範囲外ならfalse", () => {
  const deal = { status: "受注", next_contact_date: "2026-10-01" };
  const activity = { count30d: 0, count14d: 0 };
  assert.equal(
    isActiveUnmatchedDeal(deal, activity, "サンプル株式会社", NOW),
    false,
  );
});

test("isActiveUnmatchedDeal: 進行中/追いかけは従来どおり対象", () => {
  const deal = { status: "進行中" };
  const activity = { count30d: 1, count14d: 0 };
  assert.equal(
    isActiveUnmatchedDeal(deal, activity, "サンプル株式会社", NOW),
    true,
  );
});

test("isActiveUnmatchedDeal: テスト会社名は除外", () => {
  const deal = { status: "受注" };
  const activity = { count30d: 5, count14d: 3 };
  assert.equal(
    isActiveUnmatchedDeal(deal, activity, "テスト株式会社", NOW),
    // "テスト株式会社" → normalize → "テスト" → isTestCompanyName → true
    false,
  );
});

test("isActiveUnmatchedDeal: 失注は対象外", () => {
  const deal = { status: "失注" };
  const activity = { count30d: 5, count14d: 3 };
  assert.equal(
    isActiveUnmatchedDeal(deal, activity, "テスト株式会社", NOW),
    false,
  );
});

// ─────────── findMatchingDeals ───────────

test("findMatchingDeals: deal_code一致", () => {
  const caseItem = { code: "261125TUM", client: "TOKIUM株式会社" };
  const deals = [
    { id: "d1", deal_code: "261125TUM", customer_id: "c1" },
    { id: "d2", deal_code: "OTHER", customer_id: "c2" },
  ];
  const customerById = new Map();
  const { deals: matched, methods } = findMatchingDeals(caseItem, deals, {
    customerById,
    linksByDeal: new Map(),
  });
  assert.equal(matched.length, 1);
  assert.equal(matched[0].id, "d1");
  assert.equal(methods[0], "deal_code");
});

test("findMatchingDeals: archived_atありは全照合経路と重複件数から除外", () => {
  const deals = [
    { id: "archived", deal_code: "290131NHB", customer_id: "c1", archived_at: "2026-10-01T00:00:00Z" },
    { id: "active", deal_code: "290131NHB", customer_id: "c1", archived_at: null, status: "長期フォロー" },
  ];
  const got = findMatchingDeals(
    { code: "290131NHB", client: "日本文教出版" },
    deals,
    { customerById: new Map([["c1", { company_name: "日本文教出版" }]]) },
  );
  assert.deepEqual(got.deals.map((d) => d.id), ["active"]);
});

test("findMatchingDeals: 会社名一致で複数deal（営業アプリ内重複の検出）", () => {
  const caseItem = { code: "290131NHB", client: "日本文教出版株式会社" };
  const deals = [
    { id: "d1", deal_code: "290131NHB", customer_id: "c1" },
    { id: "d2", deal_code: "", customer_id: "c1" },
  ];
  const customerById = new Map([
    ["c1", { id: "c1", company_name: "日本文教出版株式会社" }],
  ]);
  const { deals: matched } = findMatchingDeals(caseItem, deals, {
    customerById,
    linksByDeal: new Map(),
  });
  assert.equal(matched.length, 2);
});

test("findMatchingDeals: master_row_linksが別会社のdealは採用しない", () => {
  const caseItem = { code: "290131NHB", client: "日本文教出版株式会社", masterRow: 138 };
  const deals = [
    { id: "d_belte", deal_code: "B001", customer_id: "c_belte" },
  ];
  const customerById = new Map([
    ["c_belte", { id: "c_belte", company_name: "株式会社ベルテックス" }],
  ]);
  const linksByDeal = new Map([
    ["d_belte", [{ last_row_number: 138, missing_since: null }]],
  ]);
  const { deals: matched, methods } = findMatchingDeals(caseItem, deals, {
    customerById,
    linksByDeal,
  });
  // 会社名が一致しないので master_row_links は採用されず、一致なし
  assert.equal(matched.length, 0);
});

test("findMatchingDeals: master_row_linksが同会社なら採用", () => {
  const caseItem = { code: "290131NHB", client: "日本文教出版株式会社", masterRow: 138 };
  // deal_code を一致させない（companyKey 経由で master_row_links がマッチすることを確認）
  const deals = [
    { id: "d_nhb", deal_code: "OTHER_CODE", customer_id: "c_nhb" },
  ];
  const customerById = new Map([
    ["c_nhb", { id: "c_nhb", company_name: "日本文教出版株式会社" }],
  ]);
  const linksByDeal = new Map([
    ["d_nhb", [{ last_row_number: 138, missing_since: null }]],
  ]);
  const { deals: matched, methods } = findMatchingDeals(caseItem, deals, {
    customerById,
    linksByDeal,
  });
  assert.equal(matched.length, 1);
  assert.equal(methods[0], "master_row_links");
});

// ─────────── detectDiscrepancies ───────────

test("detectDiscrepancies: マスター確定前×アプリ受注で状態食い違い", () => {
  const caseItem = { state: "アプローチリスト", client: "テスト" };
  const deal = { status: "受注", id: "d1" };
  const result = detectDiscrepancies(
    { caseItem, deal, activity: { count14d: 5, count30d: 10 } },
    NOW,
  );
  const stateMatch = result.find((r) => r.startsWith("状態食い違い"));
  assert.ok(stateMatch);
  assert.ok(stateMatch.includes("マスターを確定に直す候補"));
});

test("detectDiscrepancies: マスター確定前×アプリ受注で直近14日なしなら候補なし", () => {
  const caseItem = { state: "アプローチリスト", client: "テスト" };
  const deal = { status: "受注", id: "d1" };
  const result = detectDiscrepancies(
    { caseItem, deal, activity: { count14d: 0, count30d: 0 } },
    NOW,
  );
  const stateMatch = result.find((r) => r.startsWith("状態食い違い"));
  assert.ok(stateMatch);
  assert.ok(!stateMatch.includes("マスターを確定に直す候補"));
});

test("detectDiscrepancies: マスター完了系×アプリ進行中で状態食い違い", () => {
  const caseItem = { state: "確定", client: "テスト" };
  const deal = { status: "進行中", id: "d1" };
  const result = detectDiscrepancies(
    { caseItem, deal, activity: { count14d: 0, count30d: 0 } },
    NOW,
  );
  const stateMatch = result.find((r) => r.startsWith("状態食い違い"));
  assert.ok(stateMatch);
  assert.ok(stateMatch.includes("マスター=確定／アプリ=進行中"));
});

test("detectDiscrepancies: 従来の逆転判定が維持される", () => {
  const caseItem = { state: "失注", client: "テスト" };
  const deal = { status: "進行中", id: "d1" };
  const result = detectDiscrepancies(
    { caseItem, deal, activity: { count14d: 0, count30d: 1 } },
    NOW,
  );
  assert.ok(result.some((r) => r.includes("マスターは失注だが営業アプリは進行中系")));
});

test("detectDiscrepancies: 日本文教出版の実例", () => {
  // マスター=アプローチリスト、アプリ=受注
  const caseItem = { state: "アプローチリスト", client: "日本文教出版" };
  const deal = { status: "受注", id: "d1" };
  const result = detectDiscrepancies(
    { caseItem, deal, activity: { count14d: 3, count30d: 10 } },
    NOW,
  );
  assert.ok(result.some((r) => /状態食い違い.*マスター=アプローチリスト.*アプリ=受注/.test(r)));
  assert.ok(result.some((r) => r.includes("マスターを確定に直す候補")));
});

// ─────────── discrepancySeverity ───────────

test("discrepancySeverity: 状態食い違いは severity 1", () => {
  assert.equal(
    discrepancySeverity({ discrepancy: "状態食い違い（マスター=アプローチリスト／アプリ=受注）" }),
    1,
  );
});

test("discrepancySeverity: 次回連絡日は severity 2", () => {
  assert.equal(
    discrepancySeverity({ discrepancy: "次回連絡日 2026-11-01 超過（未対応）" }),
    2,
  );
});

// ─────────── discrepancyReportLines ───────────

test("discrepancyReportLines: 営業アプリ内重複を除外", () => {
  const rows = [
    buildReconcileRow({
      caseItem: { code: "290131NHB", client: "日本文教出版" },
      deal: { id: "d1", status: "受注" },
      discrepancies: [
        "状態食い違い（マスター=アプローチリスト／アプリ=受注）：マスターを確定に直す候補",
        "営業アプリ内で重複（2件）",
      ],
    }),
  ];
  const lines = discrepancyReportLines(rows, 5);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].includes("状態食い違い"));
  assert.ok(!lines[0].includes("営業アプリ内で重複"));
});

test("discrepancyReportLines: マスター内重複は除外", () => {
  const rows = [
    buildReconcileRow({
      caseItem: { code: "270224BIGT", client: "ビッグ東北" },
      deal: { id: "d1", status: "進行中" },
      discrepancies: ["マスター内で重複（行1086/1096）"],
    }),
  ];
  const lines = discrepancyReportLines(rows, 5);
  // マスター内重複だけの行は reportLines に出ない（営業アプリ未登録と同列の扱い）
  // discrepancyReportLines は reportableDiscrepancy でフィルタ→マスター内で重複だけでは通らない
  assert.equal(lines.length, 0);
});

// ─────────── reconcileSalesAppWithLedger → appOnlyDeals ───────────

test("reconcileSalesAppWithLedger: appOnlyDealsをactive判定＋会社名重複排除", async () => {
  const NOW = new Date("2026-11-30T06:30:00+09:00");
  const cfg = { url: "https://test.supabase.co", key: "test-key" };

  // ④ deals（①受注・梅華会 ②進行中・オーディオストック放置 ③a/b 同じ会社の進行中2本）
  const deals = [
    { id: "d1", deal_code: "", deal_title: "梅華会イベント", status: "受注", progress: "", sales_owner: "佐藤太郎", next_contact_date: null, customer_id: "c1", sheet_row_id: null, archived_at: null },
    { id: "d2", deal_code: "", deal_title: "オーディオストック案件", status: "進行中", progress: "", sales_owner: "佐藤太郎", next_contact_date: "2026-08-28", customer_id: "c2", sheet_row_id: null, archived_at: null },
    { id: "d3a", deal_code: "", deal_title: "サンプル案件A", status: "進行中", progress: "", sales_owner: "佐藤太郎", next_contact_date: null, customer_id: "c3", sheet_row_id: null, archived_at: null },
    { id: "d3b", deal_code: "", deal_title: "サンプル案件B", status: "進行中", progress: "", sales_owner: "佐藤太郎", next_contact_date: null, customer_id: "c3", sheet_row_id: null, archived_at: null },
  ];
  const customers = [
    { id: "c1", company_name: "医療法人梅華会" },
    { id: "c2", company_name: "オーディオストック株式会社" },
    { id: "c3", company_name: "合同会社サンプル" },
  ];
  // deal_activities: d1=22件, d2=0, d3a=5, d3b=3（いずれも直近30日以内）
  const activities = [];
  for (let i = 0; i < 22; i++) {
    activities.push({ id: `act-d1-${i}`, deal_id: "d1", activity_date: "2026-11-28T00:00:00+09:00" });
  }
  for (let i = 0; i < 5; i++) {
    activities.push({ id: `act-d3a-${i}`, deal_id: "d3a", activity_date: "2026-11-28T00:00:00+09:00" });
  }
  for (let i = 0; i < 3; i++) {
    activities.push({ id: `act-d3b-${i}`, deal_id: "d3b", activity_date: "2026-11-27T00:00:00+09:00" });
  }

  const mockFetch = async (url) => {
    const u = new URL(url);
    const table = u.pathname.replace(/^\/rest\/v1\//, "");
    if (table === "deals") {
      if (u.searchParams.has("sales_owner")) return { ok: true, status: 200, json: async () => deals };
      return { ok: true, status: 200, json: async () => [] };
    }
    if (table === "customers") return { ok: true, status: 200, json: async () => customers };
    if (table === "deal_activities") return { ok: true, status: 200, json: async () => activities };
    // channel_messages / master_row_links → 空
    return { ok: true, status: 200, json: async () => [] };
  };

  const result = await reconcileSalesAppWithLedger([], {
    now: NOW,
    config: cfg,
    fetchImpl: mockFetch,
  });

  assert.equal(result.appOnlyDeals.length, 2, "appOnlyDeals = ①梅華会 + ③サンプル(1件) = 2件");

  // ① 受注・梅華会 → 含まれる
  const d1Entry = result.appOnlyDeals.find((e) => e.dealId === "d1");
  assert.ok(d1Entry, "梅華会(受注) should be in appOnlyDeals");
  assert.equal(d1Entry.status, "受注");

  // ② オーディオストック（放置・活動0）→ 含まれない
  const d2Entry = result.appOnlyDeals.find((e) => e.dealId === "d2");
  assert.equal(d2Entry, undefined, "オーディオストック(stale) should NOT be in appOnlyDeals");

  // ③ 同じ会社の進行中2本 → 1件だけ
  const d3Entries = result.appOnlyDeals.filter((e) => e.dealId === "d3a" || e.dealId === "d3b");
  assert.equal(d3Entries.length, 1, "同一会社のapp-onlyは1件にまとまる");
});

test("reconcileSalesAppWithLedger: アーカイブ済みdealを照合・重複件数から除外", async () => {
  const NOW = new Date("2026-11-30T06:30:00+09:00");
  const cfg = { url: "https://test.supabase.co", key: "test-key" };

  // 1社に3 deal: 2件は archived_at あり（無効）、1件は有効（長期フォロー）
  const deals = [
    { id: "d_arch1", deal_code: "", deal_title: "日本文教出版(旧)", status: "進行中", progress: "", sales_owner: "佐藤太郎", next_contact_date: null, customer_id: "c1", sheet_row_id: null, archived_at: "2026-10-01T00:00:00Z", product_type: null, updated_at: "2026-09-15T00:00:00Z" },
    { id: "d_arch2", deal_code: "", deal_title: "日本文教出版(放置)", status: "進行中", progress: "", sales_owner: "佐藤太郎", next_contact_date: null, customer_id: "c1", sheet_row_id: null, archived_at: "2026-11-01T00:00:00Z", product_type: null, updated_at: "2026-10-20T00:00:00Z" },
    { id: "d_active", deal_code: "290131NHB", deal_title: "日本文教出版", status: "長期フォロー", progress: "", sales_owner: "佐藤太郎", next_contact_date: "2026-12-15", customer_id: "c1", sheet_row_id: null, archived_at: null, product_type: null, updated_at: "2026-11-28T00:00:00Z" },
  ];
  const customers = [
    { id: "c1", company_name: "日本文教出版株式会社" },
  ];
  const activities = [];

  const ledgerCases = [
    { code: "290131NHB", client: "日本文教出版株式会社", state: "アプローチリスト", name: "日本文教出版", masterRow: 138 },
  ];

  const mockFetch = async (url) => {
    const u = new URL(url);
    const table = u.pathname.replace(/^\/rest\/v1\//, "");
    if (table === "deals") {
      // sales_owner query → all deals (including archived)
      if (u.searchParams.has("sales_owner")) return { ok: true, status: 200, json: async () => deals };
      // deal_code query → return empty (reconcile uses the filtered list)
      return { ok: true, status: 200, json: async () => [] };
    }
    if (table === "customers") return { ok: true, status: 200, json: async () => customers };
    if (table === "deal_activities") return { ok: true, status: 200, json: async () => activities };
    return { ok: true, status: 200, json: async () => [] };
  };

  const result = await reconcileSalesAppWithLedger(ledgerCases, {
    now: NOW,
    config: cfg,
    fetchImpl: mockFetch,
  });

  // 照合されるのは有効deal（長期フォロー）のみ、重複なし
  assert.equal(result.rows.length, 1, "アーカイブ除外後は1行");
  const row = result.rows[0];
  assert.equal(row.salesState, "長期フォロー", "有効dealの状態が反映される");
  assert.ok(!/重複/.test(row.discrepancy), "アーカイブ済みdealは重複カウントから除外");
  assert.equal(row.matchMethod, "deal_code", "deal_codeで照合");
});
