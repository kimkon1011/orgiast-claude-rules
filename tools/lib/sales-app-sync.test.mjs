import test from "node:test";
import assert from "node:assert/strict";
import {
  generateSyncPlan,
  ledgerStateToAppStatus,
  majoritySalesOwner,
  majorityProductType,
  syncPlanReportLine,
} from "./sales-app-sync.mjs";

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
});

test("generateSyncPlan: 失注案件はtoAppに含めない", () => {
  const reconcile = {
    rows: [{
      code: "LOST",
      company: "ロスト社",
      name: "失注案件",
      masterState: "失注",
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
});

test("generateSyncPlan: 前金/残金はbaseCodeで1件にまとまる", () => {
  const reconcile = {
    rows: [
      {
        code: "261125TUM",
        company: "TOKIUM株式会社",
        name: "TOKIUM上場撮影（前金）",
        masterState: "確定",
        discrepancy: "営業アプリ未登録",
      },
      {
        code: "261125TUM_2",
        company: "TOKIUM株式会社",
        name: "TOKIUM上場撮影（残金）",
        masterState: "確定",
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