import test from "node:test";
import assert from "node:assert/strict";
import {
  extractCandidatesFromMessages,
  mergeCandidates,
  classifyCandidates,
  extractAimitsuLeads,
} from "./satou-case-inventory.mjs";

// ─────────── extractCandidatesFromMessages ───────────

test("extractCandidatesFromMessages: satou@ 経由の社外メールから候補を抽出する", () => {
  const msgs = [
    {
      id: "msg1",
      threadId: "th1",
      internalDate: "1700000000000",
      from: "satou@orgiast.jp",
      to: "client@example.com",
      subject: "見積のご提案",
      snippet: "株式会社テストへの見積書を送付します",
    },
  ];
  const result = extractCandidatesFromMessages(msgs);
  assert.equal(result.length, 1);
  assert.ok(result[0].externalAddresses.some(e => e.address === "client@example.com"));
  assert.deepEqual(result[0].categories, [1]);
});

test("extractCandidatesFromMessages: 社内だけのスレッドは除外する", () => {
  const msgs = [
    {
      id: "msg2",
      threadId: "th2",
      internalDate: "1700000000000",
      from: "satou@orgiast.jp",
      to: "kim@orgiast.jp",
      subject: "内部連絡",
      snippet: "確認お願いします",
    },
  ];
  const result = extractCandidatesFromMessages(msgs);
  assert.equal(result.length, 0);
});

test("extractCandidatesFromMessages: bot/ニュースレターは除外する", () => {
  const msgs = [
    {
      id: "msg3",
      threadId: "th3",
      internalDate: "1700000000000",
      from: "notifications@github.com",
      to: "satou@orgiast.jp",
      subject: "LEAD: PR update",
      snippet: "automated notification",
    },
  ];
  const result = extractCandidatesFromMessages(msgs);
  assert.equal(result.length, 0);
});

test("extractCandidatesFromMessages: アイミツ通知から抽出する", () => {
  const msgs = [
    {
      id: "msg4",
      threadId: "th4",
      internalDate: "1700000000000",
      from: "info@imitsu.jp",
      to: "satou@orgiast.jp",
      subject: "【アイミツ】新規案件のご紹介",
      snippet: "企業名: 株式会社ハシラサポート",
    },
  ];
  const result = extractCandidatesFromMessages(msgs);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].categories, [3]);
});

test("extractCandidatesFromMessages: フリーメールアドレスも社外として扱う", () => {
  const msgs = [
    {
      id: "msg5",
      threadId: "th5",
      internalDate: "1700000000000",
      from: "satou@orgiast.jp",
      to: "tanaka@gmail.com",
      subject: "ご連絡",
      snippet: "tanaka@gmail.com 様",
    },
  ];
  const result = extractCandidatesFromMessages(msgs);
  assert.equal(result.length, 1);
  assert.ok(result[0].externalAddresses.some(e => e.address === "tanaka@gmail.com"));
});

test("extractCandidatesFromMessages: 同じスレッドの複数メッセージは1候補にまとまる", () => {
  const msgs = [
    {
      id: "msg6a",
      threadId: "th6",
      internalDate: "1700000000000",
      from: "client@example.com",
      to: "satou@orgiast.jp",
      subject: "お問い合わせ",
      snippet: "見積もりをお願いします",
    },
    {
      id: "msg6b",
      threadId: "th6",
      internalDate: "1700001000000",
      from: "satou@orgiast.jp",
      to: "client@example.com",
      subject: "Re: お問い合わせ",
      snippet: "見積書を送付します",
    },
  ];
  const result = extractCandidatesFromMessages(msgs);
  assert.equal(result.length, 1);
  assert.equal(result[0].messageCount, 2);
});

test("extractCandidatesFromMessages: IPO問い合わせを抽出する", () => {
  const msgs = [
    {
      id: "msg7",
      threadId: "th7",
      internalDate: "1700000000000",
      from: "ceo@startup-example.co.jp",
      to: "info@orgiast.jp",
      subject: "上場の鐘レンタルのお問い合わせ",
      snippet: "上場セレモニーで鐘を借りたい",
    },
  ];
  const result = extractCandidatesFromMessages(msgs);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].categories, [4]);
});

test("extractCandidatesFromMessages: イベント百貨店の問い合わせを抽出する", () => {
  const msgs = [
    {
      id: "msg8",
      threadId: "th8",
      internalDate: "1700000000000",
      from: "vendor@some-company.jp",
      to: "info@event-shop.jp",
      subject: "社内イベント百貨店への出店希望",
      snippet: "出店を希望します",
    },
  ];
  const result = extractCandidatesFromMessages(msgs);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].categories, [5]);
});

// ─────────── mergeCandidates ───────────

test("mergeCandidates: 同じcorporateドメインの候補を統合する", () => {
  const candidates = [
    {
      threadId: "th1",
      companyName: "テスト株式会社",
      externalAddresses: [{ address: "info@test-corp.jp", key: "test-corp.jp" }],
      categories: [1],
      messageCount: 2,
      firstDate: new Date("2026-11-01"),
      lastDate: new Date("2026-11-10"),
      lastFromSelf: true,
      subject: "件名1",
      representativeSubject: "件名1",
      url: "https://mail.google.com/#all/th1",
      threadIds: ["th1"],
    },
    {
      threadId: "th2",
      companyName: "",
      externalAddresses: [{ address: "tanaka@test-corp.jp", key: "test-corp.jp" }],
      categories: [2],
      messageCount: 1,
      firstDate: new Date("2026-11-05"),
      lastDate: new Date("2026-11-15"),
      lastFromSelf: false,
      subject: "件名2",
      representativeSubject: "件名2",
      url: "https://mail.google.com/#all/th2",
      threadIds: ["th2"],
    },
  ];
  const result = mergeCandidates(candidates);
  assert.equal(result.length, 1);
  assert.equal(result[0].threadIds.length, 2);
  assert.ok(result[0].categories.includes(1) && result[0].categories.includes(2));
  assert.equal(result[0].companyName, "テスト株式会社");
});

test("mergeCandidates: フリーメールはアドレス単位で別扱い", () => {
  const candidates = [
    {
      threadId: "th1",
      companyName: "田中宏",
      externalAddresses: [{ address: "tanaka.h@gmail.com", key: "tanaka.h@gmail.com" }],
      categories: [1],
      messageCount: 1,
      firstDate: new Date("2026-11-01"),
      lastDate: new Date("2026-11-01"),
      lastFromSelf: true,
      subject: "件名1",
      representativeSubject: "件名1",
      url: "https://mail.google.com/#all/1",
      threadIds: ["th1"],
    },
    {
      threadId: "th2",
      companyName: "鈴木一郎",
      externalAddresses: [{ address: "suzuki.i@gmail.com", key: "suzuki.i@gmail.com" }],
      categories: [2],
      messageCount: 1,
      firstDate: new Date("2026-11-05"),
      lastDate: new Date("2026-11-05"),
      lastFromSelf: false,
      subject: "件名2",
      representativeSubject: "件名2",
      url: "https://mail.google.com/#all/2",
      threadIds: ["th2"],
    },
  ];
  const result = mergeCandidates(candidates);
  assert.equal(result.length, 2); // different addresses → separate
});

// ─────────── classifyCandidates ───────────

test("classifyCandidates: A=台帳＋アプリ両方にある", () => {
  const candidates = [
    {
      companyName: "テスト株式会社",
      externalAddresses: [{ address: "info@test-corp.jp", key: "test-corp.jp" }],
      categories: [1],
      threadIds: ["th1"],
      messageCount: 2,
      firstDate: new Date("2026-11-01"),
      lastDate: new Date("2026-11-10"),
      lastFromSelf: true,
      representativeSubject: "件名",
      url: "",
    },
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
  const result = classifyCandidates(candidates, { ledgerRows, masterRows, appCustomers, appDeals });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "A");
});

test("classifyCandidates: B=アプリのみ", () => {
  const candidates = [
    {
      companyName: "アプリのみ株式会社",
      externalAddresses: [{ address: "info@app-only.jp", key: "app-only.jp" }],
      categories: [1],
      threadIds: ["th1"],
      messageCount: 1,
      representativeSubject: "件名",
      url: "",
    },
  ];
  const ledgerRows = [
    ["クライアント名"],
    ["別の会社"],
  ];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["別の会社", "C002", "別案件", "確定", "佐藤優奈", "", "直"],
  ];
  const appCustomers = [{ id: "c1", company_name: "アプリのみ株式会社" }];
  const appDeals = [{ id: "d1", company_name: "アプリのみ株式会社", status: "進行中", archived_at: null }];
  const result = classifyCandidates(candidates, { ledgerRows, masterRows, appCustomers, appDeals });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "B");
});

test("classifyCandidates: C=マスター別担当（佐藤以外）", () => {
  const candidates = [
    {
      companyName: "別担当株式会社",
      externalAddresses: [{ address: "info@other.jp", key: "other.jp" }],
      categories: [1],
      threadIds: ["th1"],
      messageCount: 1,
      representativeSubject: "件名",
      url: "",
    },
  ];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["別担当株式会社", "C003", "案件", "確定", "山田太郎", "", "直"],
  ];
  const result = classifyCandidates(candidates, { ledgerRows: [], masterRows, appCustomers: [], appDeals: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "C");
});

test("classifyCandidates: D=どこにもない", () => {
  const candidates = [
    {
      companyName: "未知の株式会社",
      externalAddresses: [{ address: "info@unknown.co.jp", key: "unknown.co.jp" }],
      categories: [1],
      threadIds: ["th1"],
      messageCount: 1,
      representativeSubject: "件名",
      url: "",
    },
  ];
  const result = classifyCandidates(candidates, { ledgerRows: [], masterRows: [], appCustomers: [], appDeals: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "D");
});

test("classifyCandidates: 空の会社名でもエラーにならない", () => {
  const candidates = [
    {
      companyName: "",
      externalAddresses: [{ address: "someone@gmail.com", key: "someone@gmail.com" }],
      categories: [1],
      threadIds: ["th1"],
      messageCount: 1,
      representativeSubject: "件名",
      url: "",
    },
  ];
  const result = classifyCandidates(candidates, { ledgerRows: [], masterRows: [], appCustomers: [], appDeals: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].classification, "D");
});

test("classifyCandidates: イベント百貨店ルートは佐藤担当とみなす", () => {
  const candidates = [
    {
      companyName: "百貨店出店社",
      externalAddresses: [{ address: "info@deptstore.jp", key: "deptstore.jp" }],
      categories: [5],
      threadIds: ["th1"],
      messageCount: 1,
      representativeSubject: "件名",
      url: "",
    },
  ];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["百貨店出店社", "C005", "百貨店案件", "確定", "", "", "社内イベント百貨店"],
  ];
  const result = classifyCandidates(candidates, {
    ledgerRows: [["クライアント名"], []],
    masterRows,
    appCustomers: [],
    appDeals: [],
  });
  // 百貨店ルート→佐藤担当だが台帳未反映→C2
  // ただし台帳の「自動_案件」には無い→マスターで佐藤ルート→C2
  assert.equal(result[0].classification, "C2");
});

// ─────────── extractAimitsuLeads ───────────

test("extractAimitsuLeads: アイミツ当選通知から企業名を抽出する", () => {
  const msgs = [
    {
      threadId: "th1",
      from: "info@imitsu.jp",
      subject: "【アイミツ】案件紹介",
      snippet: "案件 No: ABC-123 企業名: 株式会社ハシラサポート マッチングが成立しました",
    },
  ];
  const result = extractAimitsuLeads(msgs);
  assert.equal(result.length, 1);
  assert.equal(result[0].caseNo, "ABC-123");
  assert.equal(result[0].company, "株式会社ハシラサポート");
});

test("extractAimitsuLeads: 未回答案件は除外する", () => {
  const msgs = [
    {
      threadId: "th2",
      from: "info@imitsu.jp",
      subject: "【アイミツ】未回答案件のお知らせ",
      snippet: "回答期限が迫っています",
    },
  ];
  const result = extractAimitsuLeads(msgs);
  // "未回答" or "回答期限" が含まれるが、当選・マッチング・ご紹介のキーワードがない
  assert.equal(result.length, 0);
});

test("extractAimitsuLeads: 重複排除", () => {
  const msgs = [
    {
      threadId: "th1",
      from: "info@imitsu.jp",
      subject: "【アイミツ】案件紹介",
      snippet: "案件 No: ABC-123 企業名: 株式会社テスト ご紹介がありました",
    },
    {
      threadId: "th1",
      from: "info@imitsu.jp",
      subject: "Re: 【アイミツ】案件紹介",
      snippet: "案件 No: ABC-123 企業名: 株式会社テスト",
    },
  ];
  const result = extractAimitsuLeads(msgs);
  assert.equal(result.length, 1); // duplicate by thread+no+company
});

// ─────────── 名前正規化の境界 ───────────

test("classifyCandidates: 会社名の正規化で前後の空白を除去", () => {
  const candidates = [
    {
      companyName: " テスト株式会社 ",
      externalAddresses: [{ address: "info@test.jp", key: "test.jp" }],
      categories: [1],
      threadIds: ["th1"],
      messageCount: 1,
      representativeSubject: "件名",
      url: "",
    },
  ];
  const masterRows = [
    ["クライアント名", "ｺｰﾄﾞ", "案件名", "予算項目", "営業", "制作", "案件ルート"],
    ["テスト株式会社", "C010", "案件", "確定", "佐藤優奈", "", "直"],
  ];
  const result = classifyCandidates(candidates, { ledgerRows: [], masterRows, appCustomers: [], appDeals: [] });
  assert.equal(result[0].classification, "C2");
});