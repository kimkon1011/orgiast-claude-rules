import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  generateSyncPlan,
  ledgerStateToAppStatus,
  majoritySalesOwner,
  majorityProductType,
  syncPlanReportLine,
  applySyncPlan,
  undoSync,
} from "./sales-app-sync.mjs";

test("台帳外toApp: 確定のみ・会社名重複防止・既存customer/product_type再利用", () => {
  const outsideCases = [
    { company: "株式会社既存顧客", category: "確定", role: "顧客", caseTitle: "相談" },
    { company: "別担当社", category: "確定", role: "顧客" },
    { company: "新規社", category: "確定", role: "顧客" },
    { company: "株式会社新規社", category: "確定", role: "顧客" },
    { company: "送信のみ", category: "営業中（返事なし）", role: "顧客" },
    { company: "仕入先", category: "仕入先の疑い", role: "仕入先・会場" },
    { company: "終了社", category: "確定", role: "顧客", state: "失注" },
    { company: "起業予定", category: "確定", role: "顧客" },
    { company: "Direct Net", category: "確定", role: "仕入先・会場", parentCase: "270301FDL" },
  ];
  const opts = { outsideCases, customerById: new Map([
    ["c1", { company_name: "既存顧客株式会社" }], ["c2", { company_name: "別担当社" }],
  ]), allDeals: [
    { customer_id: "c1", deal_code: "OLD", archived_at: "2026-01-01", product_type: "レンタル" },
    { customer_id: "c2", deal_code: "OTHER", sales_owner: "別担当", archived_at: null },
  ] };
  const plan = generateSyncPlan({}, [], null, opts);
  assert.equal(plan.toApp.length, 2);
  assert.equal(plan.toApp[0].customerId, "c1");
  assert.equal(plan.toApp[0].productType, "レンタル");
  assert.equal(plan.toApp[0].appStatus, "進行中", "区分の確定を受注と混同しない");
  assert.deepEqual(plan.toApp[1].newCustomer, { company_name: "新規社" });
  assert.equal(plan.toApp[1].code, null, "台帳にcodeが無い案件へ作り物codeを付けない");
  assert.ok(plan.skipped.some(x => x.company === "別担当社" && x.reasons.includes("b")));
});

test("台帳外toApp: 台帳から同会社を追加予定なら重ねない", () => {
  const plan = generateSyncPlan({ rows: [{ code: "C001", discrepancy: "営業アプリ未登録", matchMethod: "一致なし" }] },
    [{ code: "C001", client: "重複社", name: "案件", state: "提案中" }], null,
    { outsideCases: [{ company: "株式会社重複社", category: "確定", role: "顧客" }] });
  assert.equal(plan.toApp.length, 1);
});

test("台帳外apply: 計画後に同会社のdealができていたらPOSTしない", async () => {
  const plan = generateSyncPlan({}, [], null, { outsideCases: [{ company: "株式会社同社", category: "確定", role: "顧客" }] });
  const result = await applySyncPlan(plan, { url: "https://test.supabase.co", key: "test" }, {
    undoDir: "/tmp",
    fetchImpl: async (url, init) => {
      assert.equal(init.method, "GET");
      return Response.json(url.includes("/customers") ? [{ id: "c1", company_name: "同社株式会社" }] : [{ id: "d1", customer_id: "c1", archived_at: null }]);
    },
  });
  assert.equal(result.applied, 0);
  assert.equal(result.skipped, 1);
});

// ─────────── ledgerStateToAppStatus ───────────

test("ledgerStateToAppStatus: 確定は受注", () => {
  assert.equal(ledgerStateToAppStatus("確定"), "受注");
});

test("ledgerStateToAppStatus: 納品完了は受注", () => {
  assert.equal(ledgerStateToAppStatus("納品完了"), "受注");
});

test("ledgerStateToAppStatus: アプローチリストは進行中", () => {
  assert.equal(ledgerStateToAppStatus("アプローチリスト"), "進行中");
});

test("ledgerStateToAppStatus: 提案中は進行中", () => {
  assert.equal(ledgerStateToAppStatus("提案中"), "進行中");
});

test("ledgerStateToAppStatus: 空欄は進行中", () => {
  assert.equal(ledgerStateToAppStatus(""), "進行中");
});

// ─────────── majoritySalesOwner ───────────

test("majoritySalesOwner: 最頻の担当者を返す", () => {
  const deals = [
    { sales_owner: "佐藤優奈" },
    { sales_owner: "佐藤優奈" },
    { sales_owner: "佐藤太郎" },
  ];
  assert.equal(majoritySalesOwner(deals), "佐藤優奈");
});

test("majoritySalesOwner: 空ならデフォルト", () => {
  assert.equal(majoritySalesOwner([]), "佐藤優奈");
});

test("majoritySalesOwner: 空のsales_ownerは無視", () => {
  const deals = [{ sales_owner: "" }, { sales_owner: "" }];
  assert.equal(majoritySalesOwner(deals), "佐藤優奈");
});

// ─────────── majorityProductType ───────────

test("majorityProductType: 最頻の種別を返す", () => {
  const deals = [
    { product_type: "イベント" },
    { product_type: "イベント" },
    { product_type: "Reブース" },
  ];
  assert.equal(majorityProductType(deals), "イベント");
});

test("majorityProductType: 空ならデフォルト", () => {
  assert.equal(majorityProductType([]), "イベント");
});

// ─────────── generateSyncPlan: toApp ───────────

test("generateSyncPlan: 営業アプリ未登録の案件をtoAppに含める", () => {
  const reconcile = {
    rows: [
      {
        code: "261125TUM",
        company: "TOKIUM株式会社",
        name: "TOKIUM上場撮影",
        masterState: "確定",
        matchMethod: "一致なし",
        discrepancy: "営業アプリ未登録",
      },
    ],
    appOnlyDeals: [],
  };
  const cases = [{ code: "261125TUM", client: "TOKIUM株式会社", name: "TOKIUM上場撮影", state: "確定" }];
  const config = {};
  const plan = generateSyncPlan(reconcile, cases, config, {
    allDeals: [{ sales_owner: "佐藤優奈" }],
    customerById: new Map(),
  });
  assert.equal(plan.toApp.length, 1);
  assert.equal(plan.toApp[0].code, "261125TUM");
  assert.equal(plan.toApp[0].appStatus, "受注");
  // productType が入っている（佐藤dealはproduct_type無し→デフォルト）
  assert.equal(plan.toApp[0].productType, "イベント");
});

test("generateSyncPlan: 失注案件はtoAppに含めない", () => {
  const reconcile = {
    rows: [{
      code: "LOST",
      company: "ロスト社",
      name: "失注案件",
      masterState: "失注",
      matchMethod: "一致なし",
      discrepancy: "営業アプリ未登録",
    }],
    appOnlyDeals: [],
  };
  const cases = [{ code: "LOST", client: "ロスト社", name: "失注案件", state: "失注" }];
  const plan = generateSyncPlan(reconcile, cases, null, {
    allDeals: [],
    customerById: new Map(),
  });
  assert.equal(plan.toApp.length, 0);
});

test("generateSyncPlan: アプリに同deal_codeが既にあるならtoAppに含めない", () => {
  const reconcile = {
    rows: [{
      code: "261125TUM",
      company: "TOKIUM株式会社",
      name: "TOKIUM上場撮影",
      masterState: "確定",
      matchMethod: "一致なし",
      discrepancy: "営業アプリ未登録",
    }],
    appOnlyDeals: [],
  };
  const cases = [{ code: "261125TUM", client: "TOKIUM株式会社", name: "TOKIUM上場撮影", state: "確定" }];
  const plan = generateSyncPlan(reconcile, cases, null, {
    allDeals: [{ deal_code: "261125TUM", sales_owner: "佐藤優奈", customer_id: "c1" }],
    customerById: new Map(),
  });
  assert.equal(plan.toApp.length, 0, "同deal_codeがあるので追加しない");
  assert.equal(plan.skipped.length, 1, "skipped に記録される");
  assert.deepEqual(plan.skipped[0].reasons, ["a"], "理由a");
});

test("generateSyncPlan: 前金/残金はbaseCodeで1件にまとまる", () => {
  const reconcile = {
    rows: [
      {
        code: "261125TUM",
        company: "TOKIUM株式会社",
        name: "TOKIUM上場撮影（前金）",
        masterState: "確定",
        matchMethod: "一致なし",
        discrepancy: "営業アプリ未登録",
      },
      {
        code: "261125TUM_2",
        company: "TOKIUM株式会社",
        name: "TOKIUM上場撮影（残金）",
        masterState: "確定",
        matchMethod: "一致なし",
        discrepancy: "営業アプリ未登録",
      },
    ],
    appOnlyDeals: [],
  };
  const cases = [
    { code: "261125TUM", client: "TOKIUM株式会社", name: "TOKIUM上場撮影（前金）", state: "確定" },
    { code: "261125TUM_2", client: "TOKIUM株式会社", name: "TOKIUM上場撮影（残金）", state: "確定" },
  ];
  const plan = generateSyncPlan(reconcile, cases, null, {
    allDeals: [],
    customerById: new Map(),
  });
  assert.equal(plan.toApp.length, 1, "前金/残金は1件にまとまる");
  assert.equal(plan.toApp[0].code, "261125TUM");
});

test("generateSyncPlan: マスター内重複はtoAppに含めない", () => {
  const reconcile = {
    rows: [{
      code: "270224BIGT",
      company: "ビッグ東北",
      name: "BIGT全社員大会",
      masterState: "提案中",
      matchMethod: "一致なし",
      discrepancy: "営業アプリ未登録 / マスター内で重複（行1086/1096）",
    }],
    appOnlyDeals: [],
  };
  const cases = [
    { code: "270224BIGT", client: "ビッグ東北", name: "BIGT全社員大会", state: "提案中", masterRow: 1086 },
  ];
  const plan = generateSyncPlan(reconcile, cases, null, {
    allDeals: [],
    customerById: new Map(),
  });
  assert.equal(plan.toApp.length, 0, "マスター内で重複している行は追加しない");
});

// ─────────── generateSyncPlan: 二重登録防止 (b) ───────────

test("generateSyncPlan: 同会社にdeal_code空の有効dealがある→toAppに入れない(b)", () => {
  const reconcile = {
    rows: [{
      code: "261125TUM",
      company: "TOKIUM株式会社",
      name: "TOKIUM上場撮影",
      masterState: "確定",
      matchMethod: "一致なし",
      discrepancy: "営業アプリ未登録",
    }],
    appOnlyDeals: [],
  };
  const cases = [{ code: "261125TUM", client: "TOKIUM株式会社", name: "TOKIUM上場撮影", state: "確定" }];
  const plan = generateSyncPlan(reconcile, cases, null, {
    allDeals: [
      { deal_code: "", sales_owner: "佐藤優奈", customer_id: "c_tokium", archived_at: null },
    ],
    customerById: new Map([
      ["c_tokium", { company_name: "TOKIUM株式会社" }],
    ]),
  });
  assert.equal(plan.toApp.length, 0, "同会社に有効dealがあるので追加しない");
  assert.equal(plan.skipped.length, 1);
  assert.deepEqual(plan.skipped[0].reasons, ["b"], "理由b");
});

test("generateSyncPlan: 同会社でもarchived_atが空でなければtoAppに入る(b)", () => {
  const reconcile = {
    rows: [{
      code: "261125TUM",
      company: "TOKIUM株式会社",
      name: "TOKIUM上場撮影",
      masterState: "確定",
      matchMethod: "一致なし",
      discrepancy: "営業アプリ未登録",
    }],
    appOnlyDeals: [],
  };
  const cases = [{ code: "261125TUM", client: "TOKIUM株式会社", name: "TOKIUM上場撮影", state: "確定" }];
  const plan = generateSyncPlan(reconcile, cases, null, {
    allDeals: [
      { deal_code: "", sales_owner: "佐藤優奈", customer_id: "c_tokium", archived_at: "2026-11-29T00:00:00Z" },
    ],
    customerById: new Map([
      ["c_tokium", { company_name: "TOKIUM株式会社" }],
    ]),
  });
  assert.equal(plan.toApp.length, 1, "アーカイブ済みなら追加可");
  assert.equal(plan.skipped.length, 0);
});

// ─────────── generateSyncPlan: matchMethod 照合済み (c) ───────────

test("generateSyncPlan: 照合結果が一致なし以外ならtoAppに入れない(c)", () => {
  const reconcile = {
    rows: [{
      code: "C001",
      company: "テスト社",
      name: "テスト案件",
      masterState: "確定",
      matchMethod: "会社名一致", // 照合済み（deal_code が空で別dealに当たった）
      discrepancy: "営業アプリ未登録",
    }],
    appOnlyDeals: [],
  };
  const cases = [{ code: "C001", client: "テスト社", name: "テスト案件", state: "確定" }];
  const plan = generateSyncPlan(reconcile, cases, null, {
    allDeals: [{ deal_code: "OTHER", sales_owner: "佐藤優奈", customer_id: "c_other" }],
    customerById: new Map(),
  });
  assert.equal(plan.toApp.length, 0, "照合済みなら追加しない");
  assert.equal(plan.skipped.length, 1);
  assert.deepEqual(plan.skipped[0].reasons, ["c"], "理由c");
});

// ─────────── generateSyncPlan: toLedger ───────────

test("generateSyncPlan: appOnlyDealsをtoLedgerに含める", () => {
  const reconcile = {
    rows: [],
    appOnlyDeals: [
      { company: "医療法人梅華会", title: "梅華会イベント", status: "受注", dealId: "d1", latestAt: "2026-11-28T00:00:00+09:00" },
    ],
  };
  const plan = generateSyncPlan(reconcile, [], null, { customerById: new Map() });
  assert.equal(plan.toLedger.length, 1);
  assert.equal(plan.toLedger[0].company, "医療法人梅華会");
  assert.equal(plan.toLedger[0].dealId, "d1");
});

// ─────────── generateSyncPlan: conflicts ───────────

test("generateSyncPlan: 状態食い違いをconflictsに含める", () => {
  const reconcile = {
    rows: [
      {
        code: "290131NHB",
        company: "日本文教出版",
        name: "案件",
        masterState: "アプローチリスト",
        salesState: "受注",
        latestActivityAt: "2026-11-28T00:00:00+09:00",
        discrepancy: "状態食い違い（マスター=アプローチリスト／アプリ=受注）",
      },
    ],
    appOnlyDeals: [],
  };
  const plan = generateSyncPlan(reconcile, [], null, { customerById: new Map() });
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.conflicts[0].code, "290131NHB");
  assert.equal(plan.conflicts[0].masterState, "アプローチリスト");
  assert.equal(plan.conflicts[0].salesState, "受注");
});

test("generateSyncPlan: 状態食い違い以外のdiscrepancyはconflictsに含めない", () => {
  const reconcile = {
    rows: [{
      code: "C001",
      company: "テスト",
      name: "案件",
      masterState: "失注",
      discrepancy: "マスターは失注だが営業アプリは進行中系",
    }],
    appOnlyDeals: [],
  };
  const plan = generateSyncPlan(reconcile, [], null, { customerById: new Map() });
  assert.equal(plan.conflicts.length, 0);
});

// ─────────── syncPlanReportLine ───────────

test("syncPlanReportLine: 全て0件でも出力", () => {
  const line = syncPlanReportLine({ toApp: [], toLedger: [], conflicts: [] }, false);
  assert.match(line, /同期.*0件.*0件.*0件/);
});

test("syncPlanReportLine: dry-runで（予定）が付く", () => {
  const line = syncPlanReportLine({ toApp: [{}], toLedger: [], conflicts: [] }, true);
  assert.ok(line.includes("（予定）"));
});

test("syncPlanReportLine: dry-runでなければ（予定）が付かない", () => {
  const line = syncPlanReportLine({ toApp: [{}], toLedger: [], conflicts: [] }, false);
  assert.ok(!line.includes("（予定）"));
});

// ─────────── generateSyncPlan: 空入力でエラーにならない ───────────

test("generateSyncPlan: 空入力でも安全", () => {
  const plan = generateSyncPlan({ rows: [], appOnlyDeals: [] }, [], null, { customerById: new Map() });
  assert.equal(plan.toApp.length, 0);
  assert.equal(plan.toLedger.length, 0);
  assert.equal(plan.conflicts.length, 0);
});

// ─────────── applySyncPlan ───────────

test("applySyncPlan: toApp空なら何もしない", async () => {
  const result = await applySyncPlan({ toApp: [] }, { url: "x", key: "y" });
  assert.equal(result.applied, 0);
  assert.equal(result.skipped, 0);
  assert.equal(result.errors.length, 0);
});

test("applySyncPlan: configなしでエラー", async () => {
  const result = await applySyncPlan({ toApp: [{}] }, null);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("接続情報")));
});

test("applySyncPlan: POST後にundoファイルができる（product_type送信確認）", async () => {
  let posted = [];
  const mockFetch = async (url, init = {}) => {
    const u = new URL(url);
    if (init.method === "GET") {
      if (u.pathname.includes("customers")) return { ok: true, json: async () => [] };
      if (u.pathname.includes("deals")) return { ok: true, json: async () => [] };
    }
    if (init.method === "POST") {
      posted.push({ url: u.pathname, body: JSON.parse(init.body || "{}") });
      return { ok: true, json: async () => ({ id: `new_${posted.length}` }) };
    }
    return { ok: true, json: async () => ([]) };
  };
  const plan = {
    toApp: [{
      code: "261125TUM",
      company: "TOKIUM株式会社",
      companyKey: "tokium",
      title: "TOKIUM上場撮影",
      appStatus: "受注",
      salesOwner: "佐藤優奈",
      productType: "イベント",
      customerId: null,
    }],
  };
  const config = { url: "https://test.supabase.co", key: "test-key" };
  const result = await applySyncPlan(plan, config, { fetchImpl: mockFetch, now: new Date("2026-11-30T06:30:00+09:00"), undoDir: "/tmp" });
  assert.equal(result.applied, 1);
  assert.equal(posted.length, 2); // customers POST + deals POST
  assert.ok(result.undoFile);
  // product_type が POST body に入っている
  const dealPost = posted.find((p) => p.url.includes("/deals"));
  assert.ok(dealPost, "deals への POST がある");
  assert.equal(dealPost.body.product_type, "イベント");
});

test("applySyncPlan: 既存deal_codeはスキップ", async () => {
  let posted = [];
  const mockFetch = async (url, init = {}) => {
    const u = new URL(url);
    if (init.method === "GET" && u.pathname.includes("deals")) {
      if (u.searchParams.get("deal_code")) return { ok: true, json: async () => [{ id: "existing" }] };
    }
    if (init.method === "GET" && u.pathname.includes("customers")) return { ok: true, json: async () => [{ id: "c1" }] };
    if (init.method === "POST") {
      posted.push({ url: u.pathname });
      return { ok: true, json: async () => ({ id: `new_${posted.length}` }) };
    }
    return { ok: true, json: async () => ([]) };
  };
  const plan = {
    toApp: [{
      code: "EXISTING",
      company: "既存社",
      companyKey: "kizon",
      title: "既存案件",
      appStatus: "進行中",
      salesOwner: "佐藤優奈",
      productType: "イベント",
      customerId: null,
    }],
  };
  const config = { url: "https://test.supabase.co", key: "test-key" };
  const result = await applySyncPlan(plan, config, { fetchImpl: mockFetch, now: new Date("2026-11-30T06:30:00+09:00"), undoDir: "/tmp" });
  assert.equal(result.skipped, 1);
  assert.equal(result.applied, 0);
});

test("applySyncPlan: product_type空ならPOSTしない", async () => {
  let posted = [];
  const mockFetch = async (url, init = {}) => {
    const u = new URL(url);
    if (init.method === "GET") {
      if (u.pathname.includes("customers")) return { ok: true, json: async () => [] };
      if (u.pathname.includes("deals")) return { ok: true, json: async () => [] };
    }
    if (init.method === "POST") {
      posted.push({ url: u.pathname, body: JSON.parse(init.body || "{}") });
      return { ok: true, json: async () => ({ id: `new_${posted.length}` }) };
    }
    return { ok: true, json: async () => ([]) };
  };
  const plan = {
    toApp: [{
      code: "NO-PTYPE",
      company: "株式会社テスト",
      companyKey: "test",
      title: "テスト案件",
      appStatus: "進行中",
      salesOwner: "佐藤優奈",
      productType: "", // 空
      customerId: null,
    }],
  };
  const config = { url: "https://test.supabase.co", key: "test-key" };
  const result = await applySyncPlan(plan, config, { fetchImpl: mockFetch, now: new Date("2026-11-30T06:30:00+09:00"), undoDir: "/tmp" });
  assert.equal(result.applied, 0);
  assert.equal(result.errors.length, 1);
  assert.ok(result.errors[0].includes("product_type 未決定"));
  assert.equal(posted.length, 0, "POST は実行されない");
});

test("syncPlanReportLine: apply後の結果表示", () => {
  const plan = { toApp: [{}], toLedger: [], conflicts: [] };
  const result = { applied: 1, skipped: 0, errors: [] };
  const line = syncPlanReportLine(plan, false, result);
  assert.ok(line.includes("成功"));
  assert.ok(line.includes("1件"));
});

// ─────────── undoSync ───────────

test("undoSync: 不正な日付でエラー", async () => {
  const result = await undoSync("not-a-date", { url: "x", key: "y" });
  assert.equal(result.ok, false);
});

test("undoSync: configなしでエラー", async () => {
  const result = await undoSync("2026-11-30", null);
  assert.equal(result.ok, false);
});

test("undoSync: undoファイルなしは成功扱い", async () => {
  const result = await undoSync("2026-11-30", { url: "x", key: "y" }, { undoDir: "/tmp/nonexistent" });
  assert.equal(result.ok, true);
  assert.equal(result.patchedDeals, 0);
});

test("undoSync: insert行はarchived_atを設定", async () => {
  let patches = [];
  const mockFetch = async (url, init = {}) => {
    const u = new URL(url);
    if (init.method === "PATCH") {
      patches.push({ url: u.pathname, body: JSON.parse(init.body || "{}") });
      return { ok: true, json: async () => ({}) };
    }
    return { ok: true, json: async () => ([]) };
  };
  const undoDir = "/tmp/undo-test-insert";
  fs.mkdirSync(undoDir, { recursive: true });
  const undoFile = `${undoDir}/sync-undo-2026-11-30.jsonl`;
  fs.writeFileSync(undoFile, [
    JSON.stringify({ table: "deals", id: "d1", action: "insert", code: "T001" }),
    JSON.stringify({ table: "customers", id: "c1", action: "insert", code: "T001" }),
  ].join("\n") + "\n");
  const result = await undoSync("2026-11-30", { url: "https://test.supabase.co", key: "test-key" }, { fetchImpl: mockFetch, undoDir });
  assert.equal(result.patchedDeals, 1);
  assert.equal(result.patchedCustomers, 1);
  assert.equal(result.patchedState, 0);
  // deal には archived_at が設定される
  const dealPatch = patches.find((p) => p.url.includes("/deals"));
  assert.ok(dealPatch.body.archived_at, "deals insert → archived_at");
  // customer には status: churned が設定される
  const custPatch = patches.find((p) => p.url.includes("/customers"));
  assert.equal(custPatch.body.status, "churned");
});

test("undoSync: patch行はbeforeのstatus/progressを書き戻す", async () => {
  let patches = [];
  const mockFetch = async (url, init = {}) => {
    const u = new URL(url);
    if (init.method === "PATCH") {
      patches.push({ url: u.pathname, body: JSON.parse(init.body || "{}") });
      return { ok: true, json: async () => ({}) };
    }
    return { ok: true, json: async () => ([]) };
  };
  const undoDir = "/tmp/undo-test-patch";
  fs.mkdirSync(undoDir, { recursive: true });
  const undoFile = `${undoDir}/sync-undo-2026-11-30.jsonl`;
  fs.writeFileSync(undoFile, [
    JSON.stringify({ table: "deals", id: "d1", action: "patch", before: { status: "進行中", progress: "50%" }, code: "T001" }),
  ].join("\n") + "\n");
  const result = await undoSync("2026-11-30", { url: "https://test.supabase.co", key: "test-key" }, { fetchImpl: mockFetch, undoDir });
  assert.equal(result.patchedDeals, 0);
  assert.equal(result.patchedCustomers, 0);
  assert.equal(result.patchedState, 1, "status/progress を書き戻した");
  const dealPatch = patches.find((p) => p.url.includes("/deals"));
  assert.equal(dealPatch.body.status, "進行中");
  assert.equal(dealPatch.body.progress, "50%");
  assert.equal(dealPatch.body.archived_at, undefined, "archived_at は設定しない");
});

test("undoSync: 不明なactionはerrorsに記録", async () => {
  const mockFetch = async () => ({ ok: true, json: async () => ({}) });
  const undoDir = "/tmp/undo-test-unknown";
  fs.mkdirSync(undoDir, { recursive: true });
  const undoFile = `${undoDir}/sync-undo-2026-11-30.jsonl`;
  fs.writeFileSync(undoFile, [
    JSON.stringify({ table: "deals", id: "d1", action: "unknown_action", code: "T001" }),
  ].join("\n") + "\n");
  const result = await undoSync("2026-11-30", { url: "https://test.supabase.co", key: "test-key" }, { fetchImpl: mockFetch, undoDir });
  assert.equal(result.patchedDeals, 0);
  assert.equal(result.errors.length, 1);
  assert.ok(result.errors[0].includes("unknown_action"));
});
