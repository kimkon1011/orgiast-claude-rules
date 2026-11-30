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
} from "./sales-app-read.mjs";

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