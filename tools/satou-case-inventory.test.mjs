import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  mechanicalFilter,
  groupByCompany,
  classifyGroups,
  companyNamesMatch,
  normalizeInventoryCompanyName,
  findMasterMatch,
  masterRouteCandidates,
  confirmedOutsideLedger,
  runSecondPass,
  inventoryRows,
  categorizeOutsideCases,
  confirmedRows,
  outsideCategorySummary,
  refreshDailyInventory,
  createDailyInventoryBudget,
} from "./satou-case-inventory.mjs";

test("区分: グループ全スレッドの社外受信・通知・マスタールートを使う", () => {
  const cases = [
    { company: "大場建設", threadIds: ["out"] },
    { company: "返信社", threadIds: ["out", "in"] },
    { company: "紹介社", threadIds: ["platform"] },
    { company: "百貨店社", threadIds: ["shop"] },
    { company: "マスター社", source: "master-route" },
  ];
  const threads = [
    { threadId: "out", messages: [{ from: "satou@orgiast.jp", to: "client@example.jp", subject: "ご提案" }] },
    { threadId: "in", messages: [{ from: "client@example.jp", subject: "お打ち合わせをお願いしたい" }] },
    { threadId: "platform", messages: [{ from: "noreply@proni.jp", subject: "当選・案件ご紹介" }] },
    { threadId: "shop", messages: [{ from: "info@event-shop.jp", subject: "お問い合わせ通知" }] },
  ];
  const got = categorizeOutsideCases(cases, threads);
  assert.equal(got.find(c => c.company === "大場建設").category, "営業中（返事なし）");
  assert.equal(got.filter(c => c.category === "確定").length, 4);
  assert.equal(outsideCategorySummary(got).counts["営業中（返事なし）"], 1);
  assert.match(outsideCategorySummary(got).text, /大場建設/);
});

test("区分: 自動受付・辞退・受領だけは確定にせず、具体的な需要返信だけ確定にする", () => {
  const cases = [
    { company: "自動受付", threadIds: ["auto"] },
    { company: "辞退", threadIds: ["decline"] },
    { company: "受領のみ", threadIds: ["thanks"] },
    { company: "需要あり", threadIds: ["demand"] },
  ];
  const threads = [
    { threadId: "auto", messages: [{ from: "form@example.jp", subject: "お問い合わせ受付のお知らせ", body: "以下の内容で承りました。折り返しご連絡します。" }] },
    { threadId: "decline", messages: [{ from: "person@example.jp", subject: "ご提案について", body: "折角ご提案いただきましたが、今回は見送ります。" }] },
    { threadId: "thanks", messages: [
      { from: "satou@orgiast.jp", to: "city@example.jp", subject: "ご提案" },
      { from: "city@example.jp", subject: "Re: ご提案", body: "資料をお送りいただき、ありがとうございます。参考にいたします。" },
    ] },
    { threadId: "demand", messages: [
      { from: "satou@orgiast.jp", to: "client@example.jp", subject: "ご提案" },
      { from: "client@example.jp", subject: "Re: ご提案", body: "一度お打ち合わせをお願いしたく、日程をご相談させてください。" },
    ] },
  ];
  const got = categorizeOutsideCases(cases, threads);
  assert.equal(got.find(c => c.company === "自動受付").category, "営業中（返事なし）");
  assert.equal(got.find(c => c.company === "辞退").category, "営業中（返事なし）");
  assert.equal(got.find(c => c.company === "受領のみ").category, "営業中（返事なし）");
  assert.equal(got.find(c => c.company === "需要あり").category, "確定");
  assert.match(got.find(c => c.company === "需要あり").categoryReason, /需要/);
});

test("区分: 提供方向・親codeで仕入先を検出し、顧客の見積依頼は確定", () => {
  const samples = [
    ["Direct Net", "satou@orgiast.jp", "見積依頼", "QR食券の見積書をお願いします", "仕入先の疑い"],
    ["グリーンエンタープライズ", "vendor@example.jp", "請求書", "送付します", "仕入先の疑い"],
    ["銀寿", "vendor@example.jp", "お弁当", "ご注文ありがとうございます。納品いたします", "仕入先の疑い"],
    ["顧客", "client@example.jp", "見積依頼", "見積書をお願いします", "確定"],
    ["顧客2", "client@example.jp", "請求書送付のお願い", "請求書をください", "確定"],
    ["提案", "satou@orgiast.jp", "見積書送付", "見積書を送付します", "営業中（返事なし）"],
    ["提案確認", "satou@orgiast.jp", "お見積書", "お見積書をご確認ください", "営業中（返事なし）"],
  ];
  for (const [company, from, subject, body, expected] of samples) {
    const got = categorizeOutsideCases([{ company, role: "顧客", threadIds: ["t"] }], [{ threadId: "t", messages: [{ from, to: "other@example.jp", subject, body }] }]);
    assert.equal(got[0].category, expected, company);
  }
  assert.equal(categorizeOutsideCases([{ company: "親案件あり", parentCase: "261201FDL", source: "master-route" }])[0].category, "仕入先の疑い");
});

test("区分: 顧客dealを仕入先語より優先し、フォーム内の購買問い合わせを仕入先にする", () => {
  const customer = categorizeOutsideCases(
    [{ company: "既存顧客", appDealStatuses: "受注", threadIds: ["customer"] }],
    [{ threadId: "customer", messages: [{ from: "client@example.jp", subject: "請求書", body: "請求書を送付します。納品しました。" }] }],
  )[0];
  assert.notEqual(customer.category, "仕入先の疑い");
  const customerAlias = categorizeOutsideCases(
    [{ company: "医療法人社団梅華会", threadIds: ["customer"] }],
    [{ threadId: "customer", messages: [{ from: "client@example.jp", subject: "請求書", body: "請求書を送付します。納品しました。" }] }],
    { customerDealNames: ["医療法人梅華会"] },
  )[0];
  assert.notEqual(customerAlias.category, "仕入先の疑い");

  const vendor = categorizeOutsideCases(
    [{ company: "弁当会社", caseTitle: "弁当問い合わせ", threadIds: ["vendor"] }],
    [{ threadId: "vendor", messages: [{ from: "form@example.jp", subject: "お問い合わせ受付", body: "お問い合わせいただきありがとうございます。内容確認後、折り返しご連絡します。" }] }],
  )[0];
  assert.equal(vendor.category, "仕入先の疑い");
  assert.match(vendor.categoryReason, /購入手配/);
});

test("区分列: 区分→最終日降順で並ぶ", () => {
  const rows = confirmedRows([
    { company: "営業", category: "営業中（返事なし）", lastDate: "2026-12-03" },
    { company: "古い", category: "確定", lastDate: "2026-11-01" },
    { company: "新しい", category: "確定", lastDate: "2026-12-01" },
  ]);
  assert.equal(rows[0].at(-1), "区分");
  assert.deepEqual(rows.slice(1).map(r => r[0]), ["新しい", "古い", "営業"]);
});

test("日次費用: 再実行と失敗を通算し、枠不足では呼ばない", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "satou-budget-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "cost.json");
  let calls = 0;
  const deps = { classifyLLM: async () => { calls++; return { _usage: { priced: false } }; } };
  for (let i = 0; i < 11; i++) await createDailyInventoryBudget(file, deps).classify("入力", "system");
  assert.equal(calls, 10);
  assert.ok(JSON.parse(fs.readFileSync(file)).charged <= 0.50000001);
  const failFile = path.join(dir, "failed.json");
  await createDailyInventoryBudget(failFile, { classifyLLM: async () => { throw Error("timeout"); } }).classify("x", "y");
  assert.equal(JSON.parse(fs.readFileSync(failFile)).charged, 0.05);
});

test("差分更新: 7日検索・返信反映・90日除外・キャッシュ再判定なし・fallback", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "satou-delta-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const blocked = path.join(dir, "not-a-directory"); fs.writeFileSync(blocked, "x");
  const old = { threadId: "old", messages: [{ id: "old-m", from: "client@example.jp", internalDate: String(+new Date("2026-08-01")) }] };
  const cached = { threadId: "cached", messages: [{ id: "out", from: "satou@orgiast.jp", to: "client@example.jp", internalDate: String(+new Date("2026-12-01")) }] };
  fs.writeFileSync(path.join(dir, "inventory-threads-2026-12-01.json"), JSON.stringify({ threads: { old, cached } }));
  fs.writeFileSync(path.join(dir, "inventory-llm-cache.json"), JSON.stringify({ cached: { company: "返信社", isCustomerCase: true, satouInvolved: true, route: "direct" },
    "group-v2:返信社:cached": { role: "顧客", satouCase: true, parentCase: "", caseTitle: "相談" } }));
  const queries = [];
  const got = await refreshDailyInventory({
    now: new Date("2026-12-03"), cacheDir: blocked, fallbackCacheDir: dir,
    getGmailToken: async () => "test",
    collectThreadIds: async q => { queries.push(q.query); return { threadIds: ["cached"] }; },
    fetchThreads: async ids => { assert.deepEqual(ids, ["cached"]); return { errors: [], threads: [{ ...cached, messages: [...cached.messages, { id: "reply", from: "client@example.jp", subject: "返信", body: "お打ち合わせをお願いしたいです", internalDate: String(+new Date("2026-12-03")) }] }] }; },
    classifyLLM: async () => assert.fail("キャッシュを再判定しない"),
    fetchImpl: async () => assert.fail("追加のAPIアクセスなし"),
    readLedger: async () => [["顧客"]], readMaster: async () => [],
    appCustomers: [], appDeals: [], loadSalesAppConfig: () => null,
  });
  assert.equal(queries.length, 5);
  assert.ok(queries.every(q => q.startsWith("newer_than:7d")));
  assert.equal(got.stats.totalUniqueThreads, 1);
  assert.equal(got.confirmed[0].category, "確定");
  assert.equal(got.costUsd, 0);
  assert.ok(fs.existsSync(path.join(dir, "inventory-threads-2026-12-03.json")));
});

test("名寄せ: 小書きカナ統一・5文字包含・3文字包含廃止", () => {
  assert.equal(normalizeInventoryCompanyName("ニッケ機械製作所"), normalizeInventoryCompanyName("ニツケ機械製作所"));
  assert.equal(companyNamesMatch("ニツケ機械製作所", "ニッケ機械製作所"), true);
  assert.equal(companyNamesMatch("ホテル福島グリーンパレス", "合同会社パレス"), false);
  assert.equal(companyNamesMatch("ABC長い会社名", "ABC"), false);
  assert.equal(companyNamesMatch("テストイベント企画", "イベント企画"), true);
});

test("名寄せ: メールドメイン一致と案件コード接尾辞", () => {
  const entries = [{ client: "別表記会社", code: "270201IMP", domain: "importrossa.jp" }];
  assert.equal(findMasterMatch({ company: "インポートロッサ", emailDomains: ["importrossa.jp"] }, entries), entries[0]);
  assert.equal(findMasterMatch({ company: "株式会社インポートロッサ", emailDomains: [] }, entries), entries[0]);
});

test("マスタールート: 指定ルート・90日・未完了だけ拾う", () => {
  const rows = [["クライアント名", "コード", "案件名", "状態", "営業", "案件ルート", "更新日"],
    ["株式会社A", "A1", "案件A", "提案中", "", "アイミツ", "2026-12-01"],
    ["株式会社E", "E1", "案件E", "提案中", "", "IPO", 46357],
    ["株式会社B", "B1", "案件B", "納品完了", "", "IPO", "2026-12-01"],
    ["株式会社C", "C1", "案件C", "提案中", "", "直接", "2026-12-01"],
    ["株式会社D", "D1", "案件D", "提案中", "", "社内イベント百貨店", "2026-01-01"]];
  const got = masterRouteCandidates(rows, new Date("2026-12-03T00:00:00+09:00"));
  assert.deepEqual(got.map(x => x.code), ["A1", "E1"]);
});

test("確定リスト: satou顧客かつ台帳外だけ", () => {
  const got = confirmedOutsideLedger([
    { company: "株式会社Berry", role: "顧客", satouCase: true },
    { company: "東邦鋼業", role: "関係会社・社内", satouCase: false },
    { company: "既存社", role: "顧客", satouCase: true },
  ], [["顧客"], ["既存社"]]);
  assert.deepEqual(got.map(x => x.company), ["株式会社Berry"]);
});

test("2回目判定: LLMモックのrole・parentCaseを反映", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "satou-inventory-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const groups = [{ company: "会場社", companyNorm: "会場社", threadIds: ["t1"], routes: new Set(["direct"]), satouInvolved: true }];
  const classified = [{ company: "会場社", classification: "D", routes: ["direct"], satouInvolved: true, caseTitles: "会場見積" }];
  const got = await runSecondPass(groups, classified, [{ threadId: "t1", messages: [] }], [], [["顧客"]], {
    llmCacheFile: path.join(dir, "cache.json"), forceReclassify: true,
    classifyGroup: async () => ({ role: "仕入先・会場", parentCase: "CASE1", caseTitle: "会場見積", satouCase: false, reason: "会場候補", _usage: { usd: 0, priced: true } }),
  });
  assert.equal(got.all[0].role, "仕入先・会場");
  assert.equal(got.all[0].parentCase, "CASE1");
  assert.equal(got.confirmed.length, 0);
});

// ─────────── mechanicalFilter ───────────

test("mechanicalFilter: 社外アドレスがあるスレッドは通過", () => {
  const thread = {
    threadId: "th1",
    messages: [
      {
        id: "m1",
        from: "satou@orgiast.jp",
        to: "client@example.com",
        subject: "見積",
        snippet: "見積書送付します",
        internalDate: "1700000000000",
      },
    ],
  };
  assert.equal(mechanicalFilter(thread), true);
});

test("mechanicalFilter: 社内だけのスレッドは除外", () => {
  const thread = {
    threadId: "th2",
    messages: [
      {
        id: "m2",
        from: "satou@orgiast.jp",
        to: "kim@orgiast.jp",
        subject: "内部連絡",
        snippet: "確認お願いします",
        internalDate: "1700000000000",
      },
    ],
  };
  assert.equal(mechanicalFilter(thread), false);
});

test("mechanicalFilter: noreply系だけのスレッドは除外", () => {
  const thread = {
    threadId: "th3",
    messages: [
      {
        id: "m3",
        from: "notifications@github.com",
        to: "satou@orgiast.jp",
        subject: "PR update",
        snippet: "automated notification",
        internalDate: "1700000000000",
      },
    ],
  };
  assert.equal(mechanicalFilter(thread), false);
});

test("mechanicalFilter: imitsu.jp通知は社外アドレスが無くても通過", () => {
  const thread = {
    threadId: "th4",
    messages: [
      {
        id: "m4",
        from: "info@imitsu.jp",
        to: "satou@orgiast.jp",
        subject: "【アイミツ】案件紹介",
        snippet: "企業紹介",
        internalDate: "1700000000000",
        payload: { headers: [{ name: "List-Unsubscribe", value: "<mailto:unsub@imitsu.jp>" }] },
      },
    ],
  };
  assert.equal(mechanicalFilter(thread), true);
});

test("mechanicalFilter: event-shop.jp通知は通過", () => {
  const thread = {
    threadId: "th5",
    messages: [
      {
        id: "m5",
        from: "info@event-shop.jp",
        to: "satou@orgiast.jp",
        subject: "出店申込",
        snippet: "申込がありました",
        internalDate: "1700000000000",
      },
    ],
  };
  assert.equal(mechanicalFilter(thread), true);
});

test("mechanicalFilter: oneWay flag when all From are internal", () => {
  const thread = {
    threadId: "th-oneway",
    messages: [
      {
        id: "m1",
        from: "satou@orgiast.jp",
        to: "client@example.com",
        subject: "ご提案",
        snippet: "提案書送付します",
        internalDate: "1700000000000",
      },
    ],
  };
  // Thread has external in To → passes filter
  assert.equal(mechanicalFilter(thread), true);
  // But all From are internal → oneWay
  assert.equal(thread.oneWay, true);
});

test("mechanicalFilter: not oneWay when external replies", () => {
  const thread = {
    threadId: "th-not-oneway",
    messages: [
      {
        id: "m1",
        from: "satou@orgiast.jp",
        to: "client@example.com",
        subject: "ご提案",
        snippet: "提案書送付します",
        internalDate: "1700000000000",
      },
      {
        id: "m2",
        from: "client@example.com",
        to: "satou@orgiast.jp",
        subject: "Re: ご提案",
        snippet: "検討します",
        internalDate: "1700001000000",
      },
    ],
  };
  assert.equal(mechanicalFilter(thread), true);
  assert.equal(thread.oneWay, false);
});

test("mechanicalFilter: internal-only thread gets oneWay but is excluded", () => {
  const thread = {
    threadId: "th-internal-only",
    messages: [
      {
        id: "m1",
        from: "satou@orgiast.jp",
        to: "kim@orgiast.jp",
        subject: "内部連絡",
        snippet: "確認",
        internalDate: "1700000000000",
      },
    ],
  };
  // No external address → excluded by filter
  assert.equal(mechanicalFilter(thread), false);
  // But oneWay is still set (all From are internal)
  assert.equal(thread.oneWay, true);
});

test("mechanicalFilter: List-Unsubscribeだけでもimitsuなら通過", () => {
  const thread = {
    threadId: "th6",
    messages: [
      {
        id: "m6",
        from: "info@imitsu.jp",
        to: "satou@orgiast.jp",
        subject: "【PRONI】案件",
        snippet: "紹介",
        internalDate: "1700000000000",
        payload: { headers: [{ name: "list-unsubscribe", value: "<mailto:unsub>" }] },
      },
    ],
  };
  assert.equal(mechanicalFilter(thread), true);
});

// ─────────── groupByCompany ───────────

test("groupByCompany: 同じ会社名を統合する", () => {
  const llmResults = [
    { threadId: "th1", isCustomerCase: true, company: "株式会社テスト", caseTitle: "案件A", route: "direct", satouInvolved: true, isSupplier: false, relatedCustomer: "" },
    { threadId: "th2", isCustomerCase: true, company: "株式会社テスト", caseTitle: "案件B", route: "aimitsu", satouInvolved: true, isSupplier: false, relatedCustomer: "" },
  ];
  const threadDetails = [
    { threadId: "th1", messages: [{ internalDate: "1700000000000" }] },
    { threadId: "th2", messages: [{ internalDate: "1700001000000" }] },
  ];
  const result = groupByCompany(llmResults, threadDetails);
  assert.equal(result.length, 1);
  assert.equal(result[0].threadIds.length, 2);
  assert.ok(result[0].routes.has("direct"));
  assert.ok(result[0].routes.has("aimitsu"));
});

test("groupByCompany: 異なる会社は別グループ", () => {
  const llmResults = [
    { threadId: "th1", isCustomerCase: true, company: "株式会社A", caseTitle: "", route: "direct", satouInvolved: true, isSupplier: false, relatedCustomer: "" },
    { threadId: "th2", isCustomerCase: true, company: "株式会社B", caseTitle: "", route: "direct", satouInvolved: false, isSupplier: false, relatedCustomer: "" },
  ];
  const threadDetails = [
    { threadId: "th1", messages: [] },
    { threadId: "th2", messages: [] },
  ];
  const result = groupByCompany(llmResults, threadDetails);
  assert.equal(result.length, 2);
});

test("groupByCompany: isCustomerCase=falseもE分類用に保持", () => {
  const llmResults = [
    { threadId: "th1", isCustomerCase: false, company: "スパム株式会社", caseTitle: "", route: "other", satouInvolved: false, isSupplier: false, relatedCustomer: "" },
  ];
  const threadDetails = [{ threadId: "th1", messages: [] }];
  const result = groupByCompany(llmResults, threadDetails);
  assert.equal(result.length, 1);
  assert.equal(result[0].isCustomerCase, false);
});

test("groupByCompany: 会社名が空でもエラーにならない", () => {
  const llmResults = [
    { threadId: "th1", isCustomerCase: true, company: "", caseTitle: "", route: "direct", satouInvolved: true, isSupplier: false, relatedCustomer: "" },
  ];
  const threadDetails = [{ threadId: "th1", messages: [] }];
  const result = groupByCompany(llmResults, threadDetails);
  assert.equal(result.length, 1);
  assert.ok(result[0].companyNorm === "" || result[0].companyNorm.startsWith("__unknown__") || result[0].companyNorm.startsWith("__domain__"));
});

// ─────────── classifyGroups ───────────

test("classifyGroups: A=台帳＋アプリ両方にある", () => {
  const groups = [
    { company: "テスト株式会社", companyNorm: "テスト", threadIds: ["th1"], routes: new Set(["direct"]), satouInvolved: true, isSupplier: false, caseTitles: [], messageCount: 1 },
  ];
  const ledgerRows = [
    ["クライアント名", "コード", "案件名", "状態"],
    ["テスト株式会社", "CODE001", "テスト案件", "確定"],
  ];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["テスト株式会社", "CODE001", "テスト案件", "確定", "佐藤優奈", "", "直"],
  ];
  const appCustomers = [{ id: "c1", company_name: "テスト株式会社" }];
  const appDeals = [{ id: "d1", company_name: "テスト株式会社", status: "受注", archived_at: null }];
  const result = classifyGroups(groups, { ledgerRows, masterRows, appCustomers, appDeals });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "A");
});

test("classifyGroups: B=アプリのみ", () => {
  const groups = [
    { company: "アプリのみ株式会社", companyNorm: "アプリのみ", threadIds: ["th1"], routes: new Set(["direct"]), satouInvolved: true, isSupplier: false, caseTitles: [], messageCount: 1 },
  ];
  const ledgerRows = [["クライアント名"], ["別の会社"]];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["別の会社", "C002", "別案件", "確定", "佐藤優奈", "", "直"],
  ];
  const appCustomers = [{ id: "c1", company_name: "アプリのみ株式会社" }];
  const appDeals = [{ id: "d1", company_name: "アプリのみ株式会社", status: "進行中", archived_at: null }];
  const result = classifyGroups(groups, { ledgerRows, masterRows, appCustomers, appDeals });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "B");
});

test("classifyGroups: C=マスター別担当", () => {
  const groups = [
    { company: "別担当株式会社", companyNorm: "別担当", threadIds: ["th1"], routes: new Set(["direct"]), satouInvolved: false, isSupplier: false, caseTitles: [], messageCount: 1 },
  ];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["別担当株式会社", "C003", "案件", "確定", "山田太郎", "", "直"],
  ];
  const result = classifyGroups(groups, { ledgerRows: [], masterRows, appCustomers: [], appDeals: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "C");
});

test("classifyGroups: D=どこにもない", () => {
  const groups = [
    { company: "未知の株式会社", companyNorm: "未知の", threadIds: ["th1"], routes: new Set(["direct"]), satouInvolved: true, isSupplier: false, caseTitles: [], messageCount: 1 },
  ];
  const result = classifyGroups(groups, { ledgerRows: [], masterRows: [], appCustomers: [], appDeals: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "D");
});

test("classifyGroups: E=仕入先", () => {
  const groups = [
    { company: "仕入業者", companyNorm: "仕入業者", threadIds: ["th1"], routes: new Set(["direct"]), satouInvolved: false, isSupplier: true, caseTitles: [], messageCount: 1 },
  ];
  const result = classifyGroups(groups, { ledgerRows: [], masterRows: [], appCustomers: [], appDeals: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "E");
});

test("classifyGroups: 百貨店ルートは佐藤担当扱い", () => {
  const groups = [
    { company: "百貨店出店社", companyNorm: "百貨店出店社", threadIds: ["th1"], routes: new Set(["event-shop"]), satouInvolved: true, isSupplier: false, caseTitles: [], messageCount: 1 },
  ];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["百貨店出店社", "C005", "百貨店案件", "確定", "", "", "社内イベント百貨店"],
  ];
  const result = classifyGroups(groups, {
    ledgerRows: [["クライアント名"], []],
    masterRows,
    appCustomers: [],
    appDeals: [],
  });
  assert.equal(result[0].classification, "D");
});

test("classifyGroups: 空の会社名でもエラーにならない", () => {
  const groups = [
    { company: "", companyNorm: "", threadIds: ["th1"], routes: new Set(["direct"]), satouInvolved: false, isSupplier: false, caseTitles: [], messageCount: 1 },
  ];
  const result = classifyGroups(groups, { ledgerRows: [], masterRows: [], appCustomers: [], appDeals: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "D");
});

test("classifyGroups: 会社名の正規化で前後の空白を除去", () => {
  const groups = [
    { company: " テスト株式会社 ", companyNorm: "テスト", threadIds: ["th1"], routes: new Set(["direct"]), satouInvolved: false, isSupplier: false, caseTitles: [], messageCount: 1 },
  ];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["テスト株式会社", "C010", "案件", "確定", "佐藤優奈", "", "直"],
  ];
  const result = classifyGroups(groups, { ledgerRows: [], masterRows, appCustomers: [], appDeals: [] });
  assert.equal(result[0].classification, "D");
});

test("classifyGroups: 営業アプリのみのdealでB分類", () => {
  const groups = [
    { company: "アプリ顧客", companyNorm: "アプリ顧客", threadIds: ["th1"], routes: new Set(["direct"]), satouInvolved: true, isSupplier: false, caseTitles: [], messageCount: 1 },
  ];
  const ledgerRows = [["クライアント名"], ["別の会社"]];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["別の会社", "C001", "別案件", "確定", "", "", "直"],
  ];
  const appCustomers = [{ id: "c1", company_name: "アプリ顧客" }];
  const appDeals = [{ id: "d1", company_name: "アプリ顧客", status: "進行中", archived_at: null }];
  const result = classifyGroups(groups, { ledgerRows, masterRows, appCustomers, appDeals });
  assert.equal(result[0].classification, "B");
});

test("companyNamesMatch: 法人格・空白・大小文字を除去し3文字以上の包含一致", () => {
  assert.equal(companyNamesMatch("株式会社 TOKIUM", "tokium"), true);
  assert.equal(companyNamesMatch("医療法人 阡周会", "阡周会"), true);
  assert.equal(companyNamesMatch("株式会社ハシラサポート", "センコーグループ"), false);
});

test("必須会社の固定データをA/B/C/Dへ照合できる", () => {
  const names = ["株式会社TOKIUM", "株式会社ビッグ東北", "合同会社パレス", "Cocolive株式会社", "医療法人阡周会", "医療法人梅華会", "センコーグループ", "株式会社Berry", "株式会社ハシラサポート"];
  const groups = names.map((company, i) => ({ company, companyNorm: company, threadIds: [`t${i}`], routes: new Set(["direct"]), satouInvolved: true, isSupplier: false, isCustomerCase: true, oneWay: false, caseTitles: ["案件"], messageCount: 1 }));
  const ledgerRows = [["クライアント名"], ...names.slice(0, 5).map(x => [x])];
  const masterRows = [["クライアント名", "営業"], ["株式会社ハシラサポート", "山田"]];
  const appCustomers = [{ id: "baika", company_name: "医療法人梅華会" }, { id: "senko", company_name: "センコーグループ" }];
  const appDeals = [{ id: "d1", customer_id: "baika", status: "進行中" }, { id: "d2", customer_id: "senko", status: "進行中" }];
  const got = classifyGroups(groups, { ledgerRows, masterRows, appCustomers, appDeals });
  const byName = new Map(got.map(x => [x.company, x.classification]));
  assert.equal(byName.get("株式会社TOKIUM"), "A");
  assert.equal(byName.get("医療法人梅華会"), "B");
  assert.equal(byName.get("センコーグループ"), "B");
  assert.equal(byName.get("株式会社ハシラサポート"), "C");
  assert.equal(byName.get("株式会社Berry"), "D");
});

test("inventoryRows: 2回目判定4列を含む16列でD/C順を保持", () => {
  const rows = inventoryRows([{ classification: "D", company: "株式会社Berry", caseTitles: "催事", routes: ["direct"], threadCount: 1, firstDate: "2026-11-01", lastDate: "2026-11-30", lastSender: "相手", masterRow: "", masterOwner: "", appDealStatuses: "", representativeSubject: "件名", gmailUrl: "https://mail.google.com/" }]);
  assert.equal(rows[0].length, 16);
  assert.equal(rows[1][0], "D");
  assert.equal(rows[1][3], "佐藤送信");
});
