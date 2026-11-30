#!/usr/bin/env node
/**
 * 佐藤担当案件の棚卸し v2
 *
 * 直近90日のGmailスレッドを全件収集し、機械フィルタ→LLM分類→名寄せ→
 * 台帳・案件一覧マスター・営業アプリとの照合でA/B/C/D/Eに分類。
 *
 * 使い方:
 *   node tools/satou-case-inventory.mjs          # 標準出力
 *   node tools/satou-case-inventory.mjs --json   # JSON も標準出力へ
 *   node tools/satou-case-inventory.mjs --no-llm # LLM呼び出しをスキップ（開発用）
 *
 * 読み取り専用。Gmail・Sheets・Supabase に書き込まない。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isEntry } from "./is-entry.mjs";
import { getDriveToken } from "./lib/drive-auth.mjs";
import { gwsFetch } from "./lib/gws-proxy.mjs";
import { searchGmail, compactMessage, extractBody, headerValue } from "./gmail-search.mjs";
import { readSheet } from "./satou-secretary-daily.mjs";
import {
  normalizeCompanyName,
  loadSalesAppConfig,
  supabaseSelect,
  fetchSatoRelatedDeals,
} from "./lib/sales-app-read.mjs";

const USER = "seisaku-team@orgiast.jp";
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const NOW = new Date();
const LEDGER_ID = "17h_x-1kdxI_92H_dXBydclLsxUmYKa-ut0P3begM_j0";
const MASTER_ID = "14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY";
const FREE_MAIL_DOMAINS = new Set([
  "gmail.com","googlemail.com","yahoo.co.jp","yahoo.com",
  "outlook.com","outlook.jp","hotmail.com","hotmail.co.jp",
  "icloud.com","me.com","live.jp","aol.com","msn.com",
  "proton.me","protonmail.com",
]);
const INVENTORY_CACHE_DIR = path.join(os.homedir(), ".claude", "satou-secretary");
const LLM_CACHE_FILE = path.join(INVENTORY_CACHE_DIR, "inventory-llm-cache.json");

/** 検索式（5本）: 全件をpageTokenで最後まで収集する */
const SEARCH_QUERIES = [
  { key: "satou", query: `newer_than:90d (from:satou@orgiast.jp OR to:satou@orgiast.jp OR cc:satou@orgiast.jp OR "佐藤 優奈" OR "佐藤優奈" OR "佐藤")` },
  { key: "aimitsu", query: `newer_than:90d (from:imitsu.jp OR from:proni.jp OR アイミツ OR PRONI)` },
  { key: "ipo", query: `newer_than:90d (IPO OR 上場の鐘 OR 上場セレモニー OR 上場記念 OR 鐘レンタル)` },
  { key: "event_shop", query: `newer_than:90d ("社内イベント百貨店" OR from:event-shop.jp OR event-shop)` },
  { key: "eigyou", query: `newer_than:90d (from:eigyou@orgiast.jp OR アイミツ OR ご紹介 OR 案件紹介)` },
];

// ─────────── helpers ───────────

const txt = (x) => String(x ?? "").trim();
const norm = (x) => txt(x).normalize("NFKC").replace(/[\s　]+/g, "");

function addresses(value) {
  return String(value || "").toLowerCase().match(/[\w.+-]+@[\w.-]+/g) || [];
}

function isInternalAddress(email) {
  return /@orgiast\.jp$/i.test(email);
}

function isCustomerAddress(email) {
  const [local, domain] = email.split("@");
  if (!domain) return false;
  if (/(orgiast\.jp|event-shop\.jp|imitsu\.jp|proni\.jp)$/.test(domain)) return false;
  if (FREE_MAIL_DOMAINS.has(domain)) return true;
  if (/^(no-?reply|notifications?|mailer-daemon|bounce)/.test(local)) return false;
  return true;
}

function sender(emailString) {
  const s = txt(emailString || "");
  return {
    name: (s.match(/^(.*?)\s*</)?.[1] || s).replace(/^"|"$/g, ""),
    email: s.match(/[\w.+-]+@[\w.-]+/)?.[0] || "",
  };
}

const gmailUrl = (id) =>
  `https://mail.google.com/mail/?authuser=${encodeURIComponent(USER)}#all/${id}`;

// ─────────── Step 1: スレッド収集（全件） ───────────

/**
 * 1つの検索式で全件をpageTokenで最後まで収集する。
 * gmail-search.mjs の searchGmail を繰り返し呼び、nextPageToken が無くなるまで続ける。
 */
async function collectAllThreadIds(queryDef, deps = {}) {
  const all = new Map(); // threadId → first message id
  let pageToken = null;
  let pageCount = 0;
  const searchImpl = deps.searchGmail || searchGmail;

  for (;;) {
    const result = await searchImpl({
      user: USER,
      query: queryDef.query,
      max: 500,
      pageToken,
      withBody: false,
      concurrency: 3,
    });
    pageCount++;
    const msgs = result.messages || [];
    for (const m of msgs) {
      if (!all.has(m.threadId)) {
        all.set(m.threadId, m.id);
      }
    }
    pageToken = result.nextPageToken;
    if (!pageToken || msgs.length === 0) break;
  }

  return { key: queryDef.key, threadIds: [...all.keys()], pageCount, totalMessages: all.size };
}

/**
 * 収集したthreadIdからメッセージ詳細を一括取得。
 * 1スレッドに複数メッセージがあるため、各スレッドの代表メッセージを取得する。
 */
async function fetchThreadDetails(threadId, deps = {}) {
  const token = deps.token || await gmailToken();
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?format=full`;
  const r = await (deps.fetchImpl || gwsFetch)(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`Gmail thread fetch ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const d = await r.json();
  const messages = (d.messages || []).map(m => ({
    ...compactMessage(m),
    cc: headerValue(m.payload, "cc"),
    body: extractBody(m.payload, 8000),
  }));
  return { threadId, messages };
}

async function gmailToken() {
  return getDriveToken({ scope: SCOPE, impersonate: USER, signal: AbortSignal.timeout(20_000) });
}

// ─────────── Step 2: 機械フィルタ ───────────

/**
 * 機械フィルタ:
 * - List-Unsubscribe があるメッセージだけのスレッド → 除外
 * - From が noreply/no-reply/mailer-daemon/notifications@github.com/google 系だけ → 除外
 * - 社外アドレスが1つも無いスレッド → 除外
 * - ただし imitsu.jp / proni.jp / event-shop.jp の通知は除外しない
 */
export function mechanicalFilter(thread) {
  const messages = thread.messages || [];

  // 社外アドレスの有無をチェック
  const hasExternal = messages.some(m => {
    const all = [...addresses(m.from || ""), ...addresses(m.to || ""), ...addresses(m.cc || "")];
    return all.some(a => isCustomerAddress(a) && !isInternalAddress(a));
  });

  // imitsu/proni/event-shop の通知は社外アドレスが無くても保持
  const isPlatformNotification = messages.some(m => {
    const fromAddr = addresses(m.from || "")[0] || "";
    return /@(imitsu\.jp|proni\.jp|event-shop\.jp)$/i.test(fromAddr);
  });

  if (!hasExternal && !isPlatformNotification) return false;

  // List-Unsubscribe だけのスレッド → 除外（imitsu/proni/event-shop除く）
  const allHaveListUnsubscribe = messages.length > 0 && messages.every(m => {
    // compactMessage が listUnsubscribe を平坦化している。payload から直接読むのもサポート。
    return !!(m.listUnsubscribe || headerValue(m.payload || {}, "list-unsubscribe"));
  });
  if (allHaveListUnsubscribe && !isPlatformNotification) return false;

  // From が noreply/no-reply/mailer-daemon/bounce 系だけ → 除外
  const allFromNoReply = messages.length > 0 && messages.every(m => {
    const fromAddr = addresses(m.from || "")[0] || "";
    return /^(no-?reply|notifications?|mailer-daemon|bounce)/i.test(fromAddr) ||
           /@(github\.com|google\.com|slack\.com|discord\.com)$/i.test(fromAddr);
  });
  if (allFromNoReply && !isPlatformNotification) return false;

  return true;
}

// ─────────── Step 3: LLM 分類 ───────────

/**
 * スレッドの要約を作成（件名・送受信者・本文先頭1500字）
 */
function summarizeThread(thread) {
  const msgs = thread.messages || [];
  if (!msgs.length) return "";

  const first = msgs[0];
  const last = msgs[msgs.length - 1];
  const subjects = msgs.map(m => txt(m.subject || "")).filter(Boolean);
  const uniqueSubjects = [...new Set(subjects)];

  // 送受信者のサマリ
  const allFrom = msgs.map(m => sender(m.from || "")).filter(s => s.email);
  const allTo = msgs.flatMap(m => addresses(m.to || ""));
  const externalTo = [...new Set(allTo.filter(a => isCustomerAddress(a) && !isInternalAddress(a)))];

  // 本文先頭（最新＋最古）
  const bodies = msgs.map(m => txt(m.body || m.snippet || "")).filter(Boolean);
  const lastBody = bodies[bodies.length - 1] || "";
  const firstBody = bodies[0] || "";

  const summary = {
    threadId: thread.threadId,
    subjectCount: uniqueSubjects.length,
    subjects: uniqueSubjects.slice(0, 5),
    messageCount: msgs.length,
    fromNames: [...new Set(allFrom.map(s => s.name).filter(Boolean))].slice(0, 5),
    fromEmails: [...new Set(allFrom.map(s => s.email))].slice(0, 5),
    externalTo: externalTo.slice(0, 5),
    firstDate: first.internalDate ? new Date(+first.internalDate).toISOString() : "",
    lastDate: last.internalDate ? new Date(+last.internalDate).toISOString() : "",
    bodyPreview: (firstBody + "\n---\n" + lastBody).slice(0, 1500),
  };

  return JSON.stringify(summary, null, 2);
}

const LLM_PROMPT_TEMPLATE = `あなたはメールの仕分けアシスタントです。以下のメールスレッドの要約を読み、JSON で回答してください。

判断基準:
- isCustomerCase: お客様・見込み客との案件のやり取りなら true。自社への売り込み（一方的な営業メール）・自動通知・社内連絡・採用・仕入先だけの連絡は false。
- company: お客様の正式な会社名。署名・宛名・通知本文から特定。分からなければ空文字。
- caseTitle: 案件の内容を20字以内。
- route: どの経路でこの案件を知ったか。"aimitsu"（アイミツ）| "ipo"（上場の鐘）| "event-shop"（社内イベント百貨店）| "direct"（直接）| "other"（その他）。
- satouInvolved: satou@ が from/to/cc にある、または本文で佐藤が担当として出てくるなら true。
- isSupplier: 仕入先・外注先（イルミネーション設営の職人・ホテルの見積が仕入れ用途など）なら true。isCustomerCase と同時に true にはなりません。
- relatedCustomer: isSupplier=true の場合、どのお客様案件の仕入れか分かれば会社名を。分からなければ空文字。

注意: アイミツ通知（差出人が@imitsu.jp）の場合、本文の「ご紹介案件」「当選」等の会社名を company にしてください。1通に複数社ある場合は配列で返しても構いません。

必ず以下のJSON形式で返してください（他のテキストは出力しない）:
{"isCustomerCase": true/false, "company": "...", "caseTitle": "...", "route": "aimitsu|ipo|event-shop|direct|other", "satouInvolved": true/false, "isSupplier": false, "relatedCustomer": ""}`;

/**
 * LLM呼び出し1回（llm-ask.mjs のCLIを子プロセスで実行）
 */
async function classifyWithLLM(prompt, deps = {}) {
  const llmAskPath = deps.llmAskPath || fileURLToPath(new URL("./llm-ask.mjs", import.meta.url));
  const provider = deps.llmProvider || "gemini";

  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [
        llmAskPath,
        "--provider", provider,
        "--system", LLM_PROMPT_TEMPLATE,
        "--no-fallback",
        "--no-persist",
        "--category", "extraction",
        prompt,
      ],
      {
        maxBuffer: 1024 * 1024,
        timeout: 60_000,
        env: { ...process.env },
      },
      (error, stdout, stderr) => {
        if (error) {
          // タイムアウトやプロセスエラー
          reject(new Error(`LLM failed: ${error.message}`));
          return;
        }
        const output = stdout.trim();
        // JSON を抽出（LLMが余分なテキストを出力する場合がある）
        const jsonMatch = output.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
          reject(new Error(`No JSON in LLM output: ${output.slice(0, 200)}`));
          return;
        }
        try {
          resolve(JSON.parse(jsonMatch[0]));
        } catch (e) {
          reject(new Error(`LLM JSON parse error: ${e.message}, output: ${output.slice(0, 200)}`));
        }
      },
    );
  });
}

/**
 * スレッドをLLMで分類する（キャッシュ付き・並列4）
 * 失敗時はフォールバックプロバイダで再試行
 */
async function classifyThreads(threads, deps = {}) {
  // キャッシュ読み込み
  let cache = {};
  try {
    const raw = fs.readFileSync(LLM_CACHE_FILE, "utf8");
    cache = JSON.parse(raw);
  } catch { /* 初回は空 */ }

  const skipLLM = deps.skipLLM || process.argv.includes("--no-llm");
  const results = [];
  const toClassify = [];

  for (const thread of threads) {
    const cached = cache[thread.threadId];
    if (cached && !deps.forceReclassify) {
      results.push({ threadId: thread.threadId, ...cached });
    } else {
      toClassify.push(thread);
    }
  }

  console.error(`[LLM] キャッシュhit: ${results.length}件 / 未分類: ${toClassify.length}件`);

  if (skipLLM) {
    // スキップ時は簡易分類
    for (const thread of toClassify) {
      results.push({
        threadId: thread.threadId,
        isCustomerCase: true,
        company: "",
        caseTitle: "",
        route: "other",
        satouInvolved: true,
        isSupplier: false,
        relatedCustomer: "",
        _skipped: true,
      });
    }
    return results;
  }

  // 並列実行（最大4同時）
  const providers = deps.llmProviders || ["gemini", "groq", "deepseek"]; // フォールバック順
  let completed = 0;
  const total = toClassify.length;

  async function worker(thread) {
    const summary = summarizeThread(thread);
    let lastError = null;

    for (const provider of providers) {
      try {
        const depsWithProvider = { ...deps, llmProvider: provider };
        const result = await classifyWithLLM(summary, depsWithProvider);
        const entry = {
          threadId: thread.threadId,
          ...result,
          _provider: provider,
        };
        // キャッシュに保存
        cache[thread.threadId] = entry;
        return entry;
      } catch (error) {
        lastError = error;
        console.error(`[LLM] ${provider} failed for ${thread.threadId}: ${error.message}`);
      }
    }

    // 全プロバイダ失敗 → フォールバック
    console.error(`[LLM] All providers failed for ${thread.threadId}: ${lastError.message}`);
    return {
      threadId: thread.threadId,
      isCustomerCase: null, // 不明
      company: "",
      caseTitle: "",
      route: "other",
      satouInvolved: false,
      isSupplier: false,
      relatedCustomer: "",
      _error: lastError.message,
    };
  }

  // 並列実行（最大4同時）
  const queue = [...toClassify];
  async function runWorker() {
    while (queue.length > 0) {
      const thread = queue.shift();
      const result = await worker(thread);
      results.push(result);
      completed++;
      if (completed % 20 === 0 || completed === total) {
        console.error(`[LLM] 進捗: ${completed}/${total}`);
      }
    }
  }

  const workers = Math.min(4, total);
  if (workers > 0) {
    await Promise.all(Array.from({ length: workers }, runWorker));
  }

  // キャッシュ保存
  fs.mkdirSync(INVENTORY_CACHE_DIR, { recursive: true });
  fs.writeFileSync(LLM_CACHE_FILE, JSON.stringify(cache, null, 2) + "\n");

  return results;
}

// ─────────── Step 4: 案件にまとめる ───────────

/**
 * LLM結果を会社名でグループ化する。
 * 会社名が空のものはメールドメイン単位（フリーメールはアドレス単位）。
 */
export function groupByCompany(llmResults, threadDetails) {
  const byCompany = new Map(); // normalized company name → { company, threads, routes, satouInvolved, ... }

  for (const entry of llmResults) {
    if (!entry.isCustomerCase) continue;

    const company = entry.company || "";
    const companyNorm = company ? normalizeCompanyName(company) : "";

    // 会社名が空 → メールドメインでグループ化
    let groupKey;
    if (companyNorm) {
      groupKey = companyNorm;
    } else {
      // threadDetailsからメールドメインを取得
      const detail = threadDetails.find(t => t.threadId === entry.threadId);
      if (detail && detail.messages?.length) {
        const domains = new Set();
        for (const m of detail.messages) {
          const addrs = addresses(`${m.from || ""} ${m.to || ""} ${m.cc || ""}`);
          for (const a of addrs) {
            const domain = a.split("@")[1];
            if (domain && !isInternalAddress(a) && !FREE_MAIL_DOMAINS.has(domain)) {
              domains.add(domain);
            }
          }
        }
        const domainList = [...domains];
        groupKey = domainList.length > 0 ? `__domain__${domainList[0]}` : `__unknown__${entry.threadId}`;
      } else {
        groupKey = `__unknown__${entry.threadId}`;
      }
    }

    if (!byCompany.has(groupKey)) {
      byCompany.set(groupKey, {
        company: company || "",
        companyNorm,
        threadIds: [],
        routes: new Set(),
        satouInvolved: false,
        isSupplier: entry.isSupplier || false,
        relatedCustomer: entry.relatedCustomer || "",
        caseTitles: [],
        firstDate: null,
        lastDate: null,
        messageCount: 0,
      });
    }

    const group = byCompany.get(groupKey);
    group.threadIds.push(entry.threadId);
    if (entry.route) group.routes.add(entry.route);
    if (entry.satouInvolved) group.satouInvolved = true;
    if (entry.caseTitle) group.caseTitles.push(entry.caseTitle);
    if (entry.isSupplier) group.isSupplier = true;
    if (entry.relatedCustomer) group.relatedCustomer = entry.relatedCustomer;

    // 日付を追跡
    const detail = threadDetails.find(t => t.threadId === entry.threadId);
    if (detail?.messages?.length) {
      const dates = detail.messages
        .map(m => m.internalDate ? new Date(+m.internalDate) : null)
        .filter(Boolean);
      for (const d of dates) {
        if (!group.firstDate || d < group.firstDate) group.firstDate = d;
        if (!group.lastDate || d > group.lastDate) group.lastDate = d;
      }
      group.messageCount += detail.messages.length;
    }
  }

  return [...byCompany.values()];
}

// ─────────── Step 5: 照合・分類 ───────────

function headerMap(rows) {
  return new Map(rows[0].map((x, i) => [norm(x), i]));
}

function col(m, ...names) {
  for (const n of names) {
    const k = norm(n);
    if (m.has(k)) return m.get(k);
  }
  return -1;
}

/**
 * 各グループを台帳・マスター・アプリと照合しA/B/C/D/Eに分類。
 *
 * A = 台帳にもアプリにもある
 * B = アプリにだけある
 * C = マスターにあるが佐藤担当になっていない
 * D = どこにも無い（新規案件）
 * E = 仕入先など案件外
 */
export function classifyGroups(groups, { ledgerRows, masterRows, appCustomers, appDeals } = {}) {
  const masterMap = new Map();
  if (masterRows?.length) {
    const m = headerMap(masterRows);
    const iClient = col(m, "クライアント名");
    const iCode = col(m, "ｺｰﾄﾞ", "コード");
    const iName = col(m, "案件名");
    const iState = col(m, "予算項目", "状態");
    const iSales = col(m, "営業");
    const iProd = col(m, "制作");
    const iRoute = col(m, "案件ルート");
    for (let r = 1; r < masterRows.length; r++) {
      const row = masterRows[r];
      const client = txt(row[iClient] || "");
      if (!client) continue;
      masterMap.set(normalizeCompanyName(client), {
        code: txt(row[iCode] || ""),
        client,
        name: txt(row[iName] || ""),
        state: txt(row[iState] || ""),
        sales: txt(row[iSales] || ""),
        production: txt(row[iProd] || ""),
        route: txt(row[iRoute] || ""),
        row: r + 1,
      });
    }
  }

  const ledgerNormSet = new Set();
  if (ledgerRows?.length) {
    const m = headerMap(ledgerRows);
    const iClient = col(m, "クライアント名", "顧客");
    for (let r = 1; r < ledgerRows.length; r++) {
      const n = normalizeCompanyName(txt(ledgerRows[r][iClient] || ""));
      if (n) ledgerNormSet.add(n);
    }
  }

  const appCustomerNormSet = new Set();
  const appDealByCompany = new Map();
  if (appCustomers?.length) {
    for (const c of appCustomers) {
      const n = normalizeCompanyName(c.company_name || "");
      if (n) appCustomerNormSet.add(n);
    }
  }
  if (appDeals?.length) {
    for (const d of appDeals) {
      if (d.archived_at) continue;
      const n = normalizeCompanyName(d.company_name || "");
      if (n) {
        if (!appDealByCompany.has(n)) appDealByCompany.set(n, []);
        appDealByCompany.get(n).push(d);
      }
    }
  }

  const results = [];
  for (const group of groups) {
    if (group.isSupplier && !group.companyNorm) {
      // 仕入先で会社名不明→E
      results.push({
        company: group.company || "(仕入先)",
        classification: "E",
        detail: "仕入先",
        routes: [...group.routes],
        threadCount: group.threadIds.length,
        firstDate: group.firstDate ? group.firstDate.toISOString() : "",
        lastDate: group.lastDate ? group.lastDate.toISOString() : "",
        satouInvolved: group.satouInvolved,
        caseTitles: group.caseTitles.slice(0, 3).join(", "),
        threadIds: group.threadIds,
      });
      continue;
    }

    const nameKey = group.companyNorm;

    // Check master
    const inMaster = nameKey && masterMap.get(nameKey);
    const satouInMaster = inMaster &&
      (norm(inMaster.sales).includes("佐藤優奈") || norm(inMaster.production).includes("佐藤優奈") ||
       /社内イベント百貨店|event-shop/i.test(inMaster.route));

    // Check ledger
    const inLedger = nameKey && ledgerNormSet.has(nameKey);

    // Check app
    const appDealMatches = nameKey ? appDealByCompany.get(nameKey) : [];
    const inApp = appDealMatches && appDealMatches.length > 0;

    let classification, detail;
    if (group.isSupplier) {
      classification = "E";
      detail = "仕入先";
    } else if (inLedger && inApp) {
      classification = "A";
      detail = "台帳＋アプリ";
    } else if (inApp) {
      classification = "B";
      detail = "アプリのみ";
    } else if (inMaster && !satouInMaster) {
      classification = "C";
      detail = `マスターあり（担当=${inMaster.sales || inMaster.production || "別"}）`;
    } else if (inMaster && satouInMaster) {
      classification = "C2";
      detail = "マスターで佐藤担当だが台帳未反映";
    } else if (inLedger) {
      classification = "B2";
      detail = "台帳のみ（アプリ未登録）";
    } else {
      classification = "D";
      detail = "どこにも無い";
    }

    results.push({
      company: group.company || nameKey || "(不明)",
      classification,
      detail,
      routes: [...group.routes],
      threadCount: group.threadIds.length,
      firstDate: group.firstDate ? group.firstDate.toISOString() : "",
      lastDate: group.lastDate ? group.lastDate.toISOString() : "",
      satouInvolved: group.satouInvolved,
      caseTitles: group.caseTitles.slice(0, 3).join(", "),
      inMasterCode: inMaster?.code || "",
      inMasterState: inMaster?.state || "",
      appDealStatuses: appDealMatches?.map(d => `${d.status || ""}`).filter(Boolean).join(",") || "",
      threadIds: group.threadIds,
    });
  }

  return results;
}

// ─────────── main ───────────

export async function run(deps = {}) {
  const errors = [];
  const phase = deps.phase || "full";
  const now = Date.now();

  // === Phase 1: スレッド収集 ===
  console.error("[phase1] スレッド収集開始");
  const allThreads = new Map(); // threadId → { threadId, messages, sourceKeys }
  let totalSearched = 0;

  for (const queryDef of SEARCH_QUERIES) {
    const result = await collectAllThreadIds(queryDef, deps);
    totalSearched += result.totalMessages;
    for (const tid of result.threadIds) {
      if (!allThreads.has(tid)) {
        allThreads.set(tid, { threadId: tid, sourceKeys: new Set() });
      }
      allThreads.get(tid).sourceKeys.add(queryDef.key);
    }
  }

  console.error(`[phase1] 検索結果: ${allThreads.size}スレッド（${totalSearched}メッセージ）`);

  if (phase === "search-only") {
    return { totalThreads: allThreads.size, totalMessages: totalSearched, errors };
  }

  // === Phase 2: スレッド詳細取得 ===
  console.error("[phase2] スレッド詳細取得開始");
  const token = await gmailToken();
  const threadDetails = [];
  const threadIds = [...allThreads.keys()];
  let fetchedCount = 0;

  // 並列5で取得
  const fetchQueue = [...threadIds];
  async function fetchWorker() {
    while (fetchQueue.length > 0) {
      const tid = fetchQueue.shift();
      try {
        const detail = await fetchThreadDetails(tid, { ...deps, token });
        threadDetails.push(detail);
      } catch (e) {
        errors.push(`スレッド取得失敗 ${tid}: ${e.message}`);
      }
      fetchedCount++;
      if (fetchedCount % 50 === 0) console.error(`[phase2] 進捗: ${fetchedCount}/${threadIds.length}`);
    }
  }
  await Promise.all(Array.from({ length: 5 }, fetchWorker));
  console.error(`[phase2] 取得完了: ${threadDetails.length}スレッド`);

  if (phase === "fetch-only") {
    return { totalThreads: threadDetails.length, errors };
  }

  // === Phase 3: 機械フィルタ ===
  console.error("[phase3] 機械フィルタ開始");
  const filtered = threadDetails.filter(mechanicalFilter);
  console.error(`[phase3] フィルタ後: ${filtered.length}スレッド（${threadDetails.length - filtered.length}件除外）`);

  if (phase === "filter-only") {
    return { beforeFilter: threadDetails.length, afterFilter: filtered.length, errors };
  }

  // === Phase 4: LLM 分類 ===
  console.error("[phase4] LLM分類開始");
  const llmResults = await classifyThreads(filtered, deps);
  const customerCases = llmResults.filter(r => r.isCustomerCase);
  console.error(`[phase4] 分類完了: ${customerCases.length}件が顧客案件`);

  // === Phase 5: グループ化 ===
  console.error("[phase5] グループ化");
  const groups = groupByCompany(llmResults, filtered);
  console.error(`[phase5] グループ化後: ${groups.length}グループ`);

  // === Phase 6: 台帳・マスター・アプリ読み取り ===
  console.error("[phase6] 台帳・マスター・アプリ読み取り");
  let ledgerRows = [];
  try {
    ledgerRows = await (deps.readLedger || (() =>
      readSheet(LEDGER_ID, "'自動_案件'!A:Z", deps)
    ))();
  } catch (e) { errors.push(`台帳読み取り: ${e.message}`); }

  let masterRows = [];
  try {
    masterRows = await (deps.readMaster || (() =>
      readSheet(MASTER_ID, "'案件一覧'!A:CL", deps)
    ))();
  } catch (e) { errors.push(`マスター読み取り: ${e.message}`); }

  let appCustomers = [];
  let appDeals = [];
  try {
    const cfg = (deps.loadSalesAppConfig || loadSalesAppConfig)();
    if (cfg && cfg.url) {
      const sf = deps.supabaseSelect || supabaseSelect;
      appCustomers = await sf(cfg, "customers", {
        select: "id,company_name,email",
        limit: 5000,
        fetchImpl: deps.fetchImpl,
      }).catch(e => { errors.push(`Supabase customers: ${e.message}`); return []; });
      appDeals = await (deps.fetchDeals || fetchSatoRelatedDeals)(cfg, {
        fetchImpl: deps.fetchImpl,
      }).catch(e => { errors.push(`Supabase deals: ${e.message}`); return []; });
    }
  } catch (e) { errors.push(`営業アプリ接続: ${e.message}`); }

  // === Phase 7: 分類 ===
  console.error("[phase7] 分類");
  const classified = classifyGroups(groups, { ledgerRows, masterRows, appCustomers, appDeals });

  const sortKey = { A: 0, B: 1, B2: 2, C: 3, C2: 4, D: 5, E: 6 };
  classified.sort((a, b) => {
    const sk = (sortKey[a.classification] ?? 9) - (sortKey[b.classification] ?? 9);
    if (sk !== 0) return sk;
    return (b.lastDate || "").localeCompare(a.lastDate || "");
  });

  // === 必須チェック ===
  console.error("[verify] 必須チェック");
  function nameMatches(company, patterns) {
    const blob = normalizeCompanyName(company);
    return patterns.some(p => blob.includes(normalizeCompanyName(p)));
  }

  const hasHashira = classified.some(c => nameMatches(c.company, ["ハシラサポート", "hashirasupport"]));
  const hasBerry = classified.some(c => nameMatches(c.company, ["berry", "ベリー", "berryinc"]));
  const hasTokium = classified.some(c => nameMatches(c.company, ["tokium", "トキウム", "TOKIUM"]));
  const hasBigTohoku = classified.some(c => nameMatches(c.company, ["ビッグ東北", "big東北", "bigtohoku", "bigt"]));
  const hasPalace = classified.some(c => nameMatches(c.company, ["パレス", "palace"]));
  const hasCocolive = classified.some(c => nameMatches(c.company, ["cocolive", "ココライブ"]));

  const verification = {
    hashiraSupport: hasHashira ? "found" : "NOT_FOUND",
    berryInc: hasBerry ? "found" : "NOT_FOUND",
    tokium: hasTokium ? "found" : "NOT_FOUND",
    bigTohoku: hasBigTohoku ? "found" : "NOT_FOUND",
    palace: hasPalace ? "found" : "NOT_FOUND",
    cocolive: hasCocolive ? "found" : "NOT_FOUND",
  };

  // A/B チェック
  const inA = classified.filter(c => c.classification === "A");
  const inB = classified.filter(c => c.classification === "B" || c.classification === "B2");

  function isInAorB(results, patterns) {
    return results.some(c =>
      (c.classification === "A" || c.classification === "B" || c.classification === "B2") &&
      nameMatches(c.company, patterns)
    );
  }

  verification.tokiumInAorB = isInAorB(classified, ["tokium", "トキウム", "TOKIUM"]) ? "found_in_AB" : "NOT_IN_AB";
  verification.bigTohokuInAorB = isInAorB(classified, ["ビッグ東北", "big東北", "bigtohoku", "bigt"]) ? "found_in_AB" : "NOT_IN_AB";
  verification.palaceInAorB = isInAorB(classified, ["パレス", "palace"]) ? "found_in_AB" : "NOT_IN_AB";
  verification.cocoliveInAorB = isInAorB(classified, ["cocolive", "ココライブ"]) ? "found_in_AB" : "NOT_IN_AB";

  const result = {
    generatedAt: NOW.toISOString(),
    stats: {
      totalSearchedMessages: totalSearched,
      totalUniqueThreads: allThreads.size,
      afterFilter: filtered.length,
      llmClassified: llmResults.length,
      customerCases: customerCases.length,
      groupsAfterMerge: groups.length,
      totalCandidates: classified.length,
    },
    byCategory: {
      A: classified.filter(c => c.classification === "A").length,
      B: classified.filter(c => c.classification === "B" || c.classification === "B2").length,
      C: classified.filter(c => c.classification === "C" || c.classification === "C2").length,
      D: classified.filter(c => c.classification === "D").length,
      E: classified.filter(c => c.classification === "E").length,
    },
    verification,
    candidates: classified,
    errors,
  };

  return result;
}

// ─────────── output ───────────

function outputTable(results) {
  const groups = { A: [], B: [], C: [], D: [], E: [] };
  for (const c of results.candidates) {
    const key = c.classification === "C2" ? "C" : c.classification === "B2" ? "B" : c.classification;
    if (groups[key]) groups[key].push(c);
    else if (c.classification === "E") groups.E.push(c);
    else groups.D.push(c);
  }

  const lines = [];
  lines.push(`=== 佐藤担当案件 棚卸し結果 (${results.generatedAt.slice(0, 10)}) ===`);
  lines.push(`合計候補: ${results.stats.totalCandidates}件（スレッド${results.stats.totalUniqueThreads}本から抽出）`);
  lines.push(`  A (台帳＋アプリ): ${results.byCategory.A}件`);
  lines.push(`  B (アプリのみ/台帳のみ): ${results.byCategory.B}件`);
  lines.push(`  C (マスター別担当): ${results.byCategory.C}件`);
  lines.push(`  D (未登録): ${results.byCategory.D}件`);
  lines.push(`  E (仕入先など): ${results.byCategory.E}件`);
  lines.push("");
  lines.push("確認結果:");
  for (const [key, val] of Object.entries(results.verification)) {
    lines.push(`  ${key}: ${val}`);
  }
  lines.push(`エラー: ${results.errors.length}件`);
  if (results.errors.length) for (const e of results.errors) lines.push(`  - ${e}`);
  lines.push("");

  for (const [label, group] of Object.entries(groups)) {
    if (!group.length) continue;
    lines.push(`--- ${label}: 要確認案件 ---`);
    for (const c of group) {
      const routes = [...new Set(c.routes || [])].join(",");
      const last = c.lastDate ? c.lastDate.slice(0, 10) : "";
      lines.push(`  ${c.company} | ${c.classification} | ${c.detail} | 最終${last} | ${routes} | ${(c.caseTitles || "").slice(0, 40)}`);
    }
    lines.push("");
  }

  if (results.errors.length) {
    lines.push("--- エラー詳細 ---");
    for (const e of results.errors) lines.push(`  ${e}`);
  }

  return lines.join("\n");
}

function cliPhase() {
  const idx = process.argv.indexOf("--phase");
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return undefined;
}

if (isEntry(import.meta.url)) {
  const deps = {};
  const phase = cliPhase();
  if (phase) deps.phase = phase;
  if (process.argv.includes("--no-llm")) deps.skipLLM = true;
  run(deps)
    .then(result => {
      fs.mkdirSync(INVENTORY_CACHE_DIR, { recursive: true });
      const jsonPath = path.join(INVENTORY_CACHE_DIR, "inventory-2026-11-30.json");
      fs.writeFileSync(jsonPath, JSON.stringify(result, null, 2) + "\n");
      console.log(outputTable(result));
      if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));

      // 必須チェック
      const failed = [];
      if (result.verification.hashiraSupport !== "found") failed.push("ハシラサポート");
      if (result.verification.berryInc !== "found") failed.push("株式会社Berry");
      if (result.verification.tokiumInAorB !== "found_in_AB") failed.push("株式会社TOKIUMがA/Bにない");
      if (result.verification.bigTohokuInAorB !== "found_in_AB") failed.push("ビッグ東北がA/Bにない");
      if (result.verification.palaceInAorB !== "found_in_AB") failed.push("合同会社パレスがA/Bにない");
      if (result.verification.cocoliveInAorB !== "found_in_AB") failed.push("CocoliveがA/Bにない");

      if (failed.length) {
        console.error(`警告: 以下の必須チェックが不合格: ${failed.join(", ")}`);
        process.exitCode = 1;
      }
    })
    .catch(e => {
      console.error(`satou-case-inventory v2 failed: ${e.message}`);
      process.exitCode = 1;
    });
}