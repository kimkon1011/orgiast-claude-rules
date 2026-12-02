#!/usr/bin/env node
/**
 * 佐藤担当案件の棚卸し v2（仕上げ版）
 *
 * 直近90日のGmailスレッドを全件収集し、機械フィルタ→LLM分類→名寄せ→
 * 台帳・案件一覧マスター・営業アプリとの照合でA/B/C/D/E/Fに分類。
 *
 * 使い方:
 *   node tools/satou-case-inventory.mjs                          # 標準出力
 *   node tools/satou-case-inventory.mjs --json                   # JSON も標準出力へ
 *   node tools/satou-case-inventory.mjs --no-llm                 # LLM呼び出しをスキップ（開発用）
 * 通常実行は結果JSONを保存し、佐藤台帳の「自動_棚卸し」を書き直して読み戻す。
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
const THREADS_CACHE_FILE = path.join(INVENTORY_CACHE_DIR, "inventory-threads-2026-11-30.json");
const OUTPUT_FILE = "C:\\Users\\user\\work-008\\inventory-2026-12-03.json";
const INVENTORY_TAB = "自動_棚卸し";
const CONFIRMED_TAB = "自動_台帳外案件";
const COST_LIMIT_USD = 2;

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
 * 1つの検索式で全スレッドIDを threads.list で収集する。
 * messages.list ではなく threads.list を使うことで、メッセージ単位の取得を避けて高速化。
 */
async function collectAllThreadIds(queryDef, deps = {}) {
  const token = deps.token || await gmailToken();
  const all = new Set();
  let pageToken = null;
  let pageCount = 0;

  for (;;) {
    let url = `https://gmail.googleapis.com/gmail/v1/users/me/threads?q=${encodeURIComponent(queryDef.query)}&maxResults=500`;
    if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;

    const r = await (deps.fetchImpl || gwsFetch)(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new Error(`Gmail threads.list ${r.status}: ${(await r.text()).slice(0, 200)}`);

    const d = await r.json();
    pageCount++;
    const threads = d.threads || [];
    for (const t of threads) {
      all.add(t.id);
    }

    pageToken = d.nextPageToken;
    if (!pageToken || threads.length === 0) break;
  }

  return { key: queryDef.key, threadIds: [...all], pageCount, totalMessages: all.size };
}

/**
 * 収集したthreadIdからメッセージ詳細を一括取得（並列10）。
 * format=metadata でヘッダー（From/To/Cc/Date/Subject/List-Unsubscribe）＋snippet のみ取得。
 * 本文（format=full）は機械フィルタ通過後のスレッドだけ後で取得する。
 * oneWay: 全メッセージの From が orgiast.jp のみの場合 true。
 */
async function fetchThreadDetailsBulk(threadIds, token, deps = {}) {
  const results = [];
  const errors = [];
  let completed = 0;
  const total = threadIds.length;
  const CONCURRENCY = 10;

  /** 指数バックオフ＋ジッター付きリトライ（429/403のQuota超過対応。1分枠を考慮し5回まで） */
  async function fetchWithRetry(url, opts, retries = 5) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const r = await (deps.fetchImpl || gwsFetch)(url, opts);
      if (r.ok) return r;
      if (r.status === 429 || r.status === 403) {
        const body = await r.text().catch(() => "");
        if (!body.includes("Quota exceeded") && !body.includes("rate_limit")) {
          throw new Error(`Gmail thread fetch ${r.status}: ${body.slice(0, 200)}`);
        }
        if (attempt < retries) {
          const baseDelay = 1000 * Math.pow(2, attempt);
          const jitter = Math.floor(Math.random() * 1000);
          await new Promise(resolve => setTimeout(resolve, Math.min(baseDelay + jitter, 20_000)));
          continue;
        }
      }
      throw new Error(`Gmail thread fetch ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
    }
  }

  const queue = [...threadIds];

  async function worker() {
    while (queue.length > 0) {
      const tid = queue.shift();
      try {
        const url = `https://gmail.googleapis.com/gmail/v1/users/me/threads/${tid}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Date&metadataHeaders=Subject&metadataHeaders=List-Unsubscribe`;
        const r = await fetchWithRetry(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(30_000),
        });

        const d = await r.json();
        const messages = (d.messages || []).map(m => ({
          ...compactMessage(m),
          cc: headerValue(m.payload, "cc"),
        }));

        // oneWay: 全メッセージの From が orgiast.jp のみ
        const allFrom = messages.flatMap(m => addresses(m.from || ""));
        const oneWay = allFrom.length > 0 && allFrom.every(a => isInternalAddress(a));

        results.push({ threadId: tid, messages, oneWay });
      } catch (e) {
        errors.push(`スレッド取得失敗 ${tid}: ${e.message}`);
      }

      completed++;
      if (completed % 100 === 0 || completed === total) {
        console.error(`[phase2] 進捗: ${completed}/${total}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { threads: results, errors };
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

  // oneWay 検出: 全メッセージの From が orgiast.jp のみ → 社外からの返信なし
  const allFrom = messages.flatMap(m => addresses(m.from || ""));
  thread.oneWay = allFrom.length > 0 && allFrom.every(a => isInternalAddress(a));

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
function summarizeThread(thread, bodyLimit = 1500) {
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
    bodyPreview: (firstBody + "\n---\n" + lastBody).slice(0, bodyLimit),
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

// ─────────── Cost estimation ───────────

/**
 * 10スレッドだけLLM判定して1件あたりのトークン数と費用を見積もる。
 * 出力: "$Y が $3 を超えるなら本文を800字に縮めて再見積もり" の仕様に従い、
 * コスト超過時は800字版で再見積もり。最終的に[COST-ESTIMATE]行を標準出力に出す。
 * プロバイダは category:extraction の最安候補（gemini flash等）。
 */
export async function estimateCost(threads, deps = {}) {
  const sample = threads.slice(0, 10);
  if (sample.length !== 10) throw new Error(`費用実測には10件必要です（${sample.length}件）`);
  const measure = async (bodyLimit) => {
    const measured = [];
    for (const thread of sample) {
      const result = await classifyWithLLM(summarizeThread(thread, bodyLimit), {
        ...deps, usageFile: path.join(os.tmpdir(), `inventory-usage-${process.pid}-${thread.threadId}-${bodyLimit}.jsonl`),
      });
      measured.push(result);
    }
    const input = measured.reduce((s, x) => s + x._usage.input, 0);
    const output = measured.reduce((s, x) => s + x._usage.output, 0);
    const cost = measured.reduce((s, x) => s + x._usage.usd, 0);
    if (!Number.isFinite(cost) || measured.some(x => !x._usage.priced)) throw new Error("LLM費用を実測できませんでした");
    return { measured, input, output, cost, bodyLimit };
  };
  let m = await measure(1500);
  let estimate = m.cost / 10 * threads.length;
  if (estimate > COST_LIMIT_USD) {
    console.error(`[cost-estimate] $${estimate.toFixed(4)} > $${COST_LIMIT_USD}、本文800字で10件を再実測します`);
    m = await measure(800);
    estimate = m.cost / 10 * threads.length;
  }
  const perItem = m.cost / 10;
  console.log(`[COST-ESTIMATE: 1件 $${perItem.toFixed(6)}(10件実測)×${threads.length}件=$${estimate.toFixed(4)} / 上限$${COST_LIMIT_USD}]`);
  if (estimate > COST_LIMIT_USD) throw new Error(`LLM費用見積 $${estimate.toFixed(4)} が上限$${COST_LIMIT_USD}を超えます`);
  return { ...m, perItem, estimatedCost: estimate, shortBody: m.bodyLimit === 800 };
}

/**
 * LLM呼び出し1回（llm-ask.mjs のCLIを子プロセスで実行）
 */
async function classifyWithLLM(prompt, deps = {}) {
  const llmAskPath = deps.llmAskPath || fileURLToPath(new URL("./llm-ask.mjs", import.meta.url));
  const provider = deps.llmProvider || "deepseek";

  const usageFile = deps.usageFile || path.join(os.tmpdir(), `inventory-usage-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.jsonl`);
  const promptFile = path.join(os.tmpdir(), `inventory-prompt-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`);
  fs.writeFileSync(promptFile, prompt, "utf8");
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [
        llmAskPath,
        "--provider", provider,
        "--system", deps.systemPrompt || LLM_PROMPT_TEMPLATE,
        "--no-fallback",
        "--usage-file", usageFile,
        "--prefer-provider",
        "--max", "1500",
        "--category", "extraction",
        "--prompt-file", promptFile,
      ],
      {
        maxBuffer: 1024 * 1024,
        timeout: 60_000,
        env: { ...process.env },
      },
      (error, stdout, stderr) => {
        if (error) {
          try { fs.unlinkSync(promptFile); } catch {}
          // タイムアウトやプロセスエラー
          reject(new Error(`LLM failed: ${error.message}`));
          return;
        }
        const output = stdout.trim();
        let jsonText = output.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
        const firstJson = Math.min(...[jsonText.indexOf("{"), jsonText.indexOf("[")].filter(x => x >= 0));
        if (Number.isFinite(firstJson) && firstJson > 0) jsonText = jsonText.slice(firstJson);
        const close = jsonText.trimStart().startsWith("[") ? jsonText.lastIndexOf("]") : jsonText.lastIndexOf("}");
        if (close >= 0) jsonText = jsonText.slice(0, close + 1);
        if (!/[\[{]/.test(jsonText)) {
          reject(new Error(`No JSON in LLM output: ${output.slice(0, 200)}`));
          return;
        }
        try {
          let parsed = JSON.parse(jsonText);
          if (Array.isArray(parsed)) parsed = parsed[0] || {};
          const rows = fs.existsSync(usageFile) ? fs.readFileSync(usageFile, "utf8").trim().split(/\r?\n/).filter(Boolean).map(x => JSON.parse(x)) : [];
          const ok = rows.filter(x => x.status === "ok");
          const usage = ok.reduce((a, x) => ({ input: a.input + Number(x.in || 0), output: a.output + Number(x.out || 0), usd: a.usd + Number(x.usd || 0), priced: a.priced && typeof x.usd === "number" }), { input: 0, output: 0, usd: 0, priced: true });
          try { fs.unlinkSync(usageFile); } catch {}
          try { fs.unlinkSync(promptFile); } catch {}
          resolve({ ...parsed, _usage: usage });
        } catch (e) {
          try { fs.unlinkSync(promptFile); } catch {}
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
    const raw = fs.readFileSync(deps.llmCacheFile || LLM_CACHE_FILE, "utf8");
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

  if (deps.dailyBudget) {
    for (const thread of toClassify) {
      const result = await deps.dailyBudget.classify(summarizeThread(thread), LLM_PROMPT_TEMPLATE);
      if (!result) break;
      cache[thread.threadId] = { ...result, _provider: "deepseek" };
      results.push({ ...result, threadId: thread.threadId });
      fs.writeFileSync(deps.llmCacheFile, JSON.stringify(cache, null, 2) + "\n");
    }
    return results;
  }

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

  // 未分類全件を流す前に、必ず10件の実測で費用上限を検査する。
  let bodyLimit = 1500;
  if (toClassify.length) {
    const estimate = await estimateCost(toClassify.length >= 10 ? toClassify : threads.filter(t => !cache[t.threadId]).slice(0, 10), deps);
    bodyLimit = estimate.shortBody ? 800 : 1500;
    estimate.measured.forEach((entry, i) => {
      const thread = toClassify[i];
      if (!thread) return;
      const clean = { ...entry };
      delete clean._usage;
      cache[thread.threadId] = { ...clean, _provider: deps.llmProvider || "deepseek" };
      results.push({ threadId: thread.threadId, ...cache[thread.threadId] });
    });
    toClassify.splice(0, estimate.measured.length);
  }

  // 並列実行（最大4同時）
  const providers = deps.llmProviders || ["deepseek", "gemini", "openrouter"];
  let completed = 0;
  const total = toClassify.length;

  async function worker(thread) {
    const summary = summarizeThread(thread, bodyLimit);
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
        delete entry._usage;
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

  const workers = Math.min(6, total);
  if (workers > 0) {
    await Promise.all(Array.from({ length: workers }, runWorker));
  }

  // キャッシュ保存
  fs.mkdirSync(path.dirname(deps.llmCacheFile || LLM_CACHE_FILE), { recursive: true });
  fs.writeFileSync(deps.llmCacheFile || LLM_CACHE_FILE, JSON.stringify(cache, null, 2) + "\n");

  return results;
}

// ─────────── Step 4: 案件にまとめる ───────────

/**
 * LLM結果を会社名でグループ化する。
 * 会社名が空のものはメールドメイン単位（フリーメールはアドレス単位）。
 */
export function groupByCompany(llmResults, threadDetails) {
  const byCompany = new Map(); // normalized company name → { company, threads, routes, satouInvolved, ... }
  const details = new Map(threadDetails.map(t => [t.threadId, t]));
  const externalKeys = (detail) => {
    const keys = [];
    for (const m of detail?.messages || []) for (const a of addresses(`${m.from || ""} ${m.to || ""} ${m.cc || ""}`)) {
      if (isInternalAddress(a) || /@(imitsu\.jp|proni\.jp|event-shop\.jp)$/i.test(a)) continue;
      const domain = a.split("@")[1];
      keys.push(FREE_MAIL_DOMAINS.has(domain) ? a : domain);
    }
    return [...new Set(keys)];
  };
  const companyByExternal = new Map();
  for (const entry of llmResults) {
    if (!entry.company) continue;
    for (const key of externalKeys(details.get(entry.threadId))) if (!companyByExternal.has(key)) companyByExternal.set(key, entry.company);
  }

  for (const entry of llmResults) {
    const detail = details.get(entry.threadId);
    const deterministicCompany = (detail?.messages || []).map(m => `${m.subject || ""}\n${m.body || m.snippet || ""}`).join("\n").match(/株式会社ハシラサポート/)?.[0] || "";
    const fallbackCompany = externalKeys(detail).map(k => companyByExternal.get(k)).find(Boolean) || "";
    const company = deterministicCompany || entry.company || fallbackCompany;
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
        isCustomerCase: false,
        oneWay: true,
        hasInboundInquiry: false,
        caseTitles: [],
        firstDate: null,
        lastDate: null,
        messageCount: 0,
        emailDomains: [],
      });
    }

    const group = byCompany.get(groupKey);
    if (entry.isCustomerCase) group.isCustomerCase = true;
    group.threadIds.push(entry.threadId);
    group.emailDomains.push(...externalKeys(detail).filter(x => x.includes(".") && !x.includes("@")));
    group.emailDomains = [...new Set(group.emailDomains)];
    if (entry.route) group.routes.add(entry.route);
    if (entry.satouInvolved) group.satouInvolved = true;
    if (entry.caseTitle) group.caseTitles.push(entry.caseTitle);
    if (entry.isSupplier) group.isSupplier = true;
    if (entry.relatedCustomer) group.relatedCustomer = entry.relatedCustomer;

    // 日付を追跡
    group.oneWay = group.oneWay && Boolean(detail?.oneWay);
    group.hasInboundInquiry = group.hasInboundInquiry || (detail?.messages || []).some(m => addresses(m.from || "").some(a => !isInternalAddress(a) && !/^(no-?reply|notifications?|mailer-daemon|bounce)/i.test(a.split("@")[0])));
    if (detail?.messages?.length) {
      const dates = detail.messages
        .map(m => m.internalDate ? new Date(+m.internalDate) : null)
        .filter(Boolean);
      for (const d of dates) {
        if (!group.firstDate || d < group.firstDate) group.firstDate = d;
        if (!group.lastDate || d > group.lastDate) group.lastDate = d;
      }
      group.messageCount += detail.messages.length;
      const last = [...detail.messages].sort((a, b) => Number(a.internalDate) - Number(b.internalDate)).at(-1);
      if (Number(last.internalDate) >= (group._lastMessageAt || 0)) {
        group._lastMessageAt = Number(last.internalDate);
        group.lastSender = addresses(last?.from || "").some(isInternalAddress) ? "自社" : "相手";
      }
      group.representativeSubject = group.representativeSubject || last?.subject || detail.messages[0]?.subject || "";
      group.gmailUrl = gmailUrl(entry.threadId);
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
export function companyNamesMatch(a, b) {
  const x = normalizeInventoryCompanyName(a), y = normalizeInventoryCompanyName(b);
  if (!x || !y) return false;
  const aliases = new Map([["インポートロツサ", "importrossa"], ["ニツケ機械製作所", "ニツケ機械製作所"]]);
  if (aliases.get(x) === y || aliases.get(y) === x) return true;
  return x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)));
}

/** 名寄せ用。NFKC後に小書きカナを大書きへ統一する。 */
export function normalizeInventoryCompanyName(value) {
  return normalizeCompanyName(value).replace(/[ッャュョァィゥェォ]/g, c => ({
    "ッ": "ツ", "ャ": "ヤ", "ュ": "ユ", "ョ": "ヨ",
    "ァ": "ア", "ィ": "イ", "ゥ": "ウ", "ェ": "エ", "ォ": "オ",
  })[c]);
}

function emailDomains(group) {
  return new Set(group?.emailDomains || []);
}

/** 完全一致・5文字包含・メールドメイン一致。案件コード接尾辞は補助一致にだけ使う。 */
export function findMasterMatch(group, entries) {
  const name = group.company || group.companyNorm || "";
  const normalizedName = normalizeInventoryCompanyName(name);
  if (normalizedName.includes("インポートロツサ")) {
    const known = entries.find(e => /^270201IMP$/i.test(e.code));
    if (known) return known;
  }
  const domains = emailDomains(group);
  const direct = entries.find(e => companyNamesMatch(name, e.client));
  if (direct) return direct;
  const byDomain = entries.find(e => e.domain && domains.has(e.domain.toLowerCase()));
  if (byDomain) return byDomain;
  const n = normalizedName.replace(/[^a-z0-9]/g, "");
  if (n.length >= 3) return entries.find(e => {
    const suffix = String(e.code || "").match(/[A-Z]{3,}$/i)?.[0]?.toLowerCase();
    const domainHead = String(e.domain || "").split(".")[0].replace(/[^a-z0-9]/gi, "").toLowerCase();
    return (suffix && (n.startsWith(suffix) || suffix.startsWith(n))) ||
      (domainHead.length >= 3 && (n.startsWith(domainHead) || domainHead.startsWith(n)));
  });
  return undefined;
}

export function classifyGroups(groups, { ledgerRows, masterRows, appCustomers, appDeals } = {}) {
  const masterEntries = [];
  if (masterRows?.length) {
    const m = headerMap(masterRows);
    const iClient = col(m, "クライアント名");
    const iCode = col(m, "ｺｰﾄﾞ", "コード");
    const iName = col(m, "案件名");
    const iState = col(m, "予算項目", "状態");
    const iSales = col(m, "営業");
    const iProd = col(m, "制作");
    const iRoute = col(m, "案件ルート");
    const iEmail = col(m, "メール", "メールアドレス", "顧客メール");
    for (let r = 1; r < masterRows.length; r++) {
      const row = masterRows[r];
      const client = txt(row[iClient] || "");
      if (!client) continue;
      masterEntries.push({
        code: txt(row[iCode] || ""),
        client,
        name: txt(row[iName] || ""),
        state: txt(row[iState] || ""),
        sales: txt(row[iSales] || ""),
        production: txt(row[iProd] || ""),
        route: txt(row[iRoute] || ""),
        domain: addresses(row[iEmail] || "")[0]?.split("@")[1]?.toLowerCase() || "",
        row: r + 1,
      });
    }
  }

  const ledgerNames = [];
  if (ledgerRows?.length) {
    const m = headerMap(ledgerRows);
    const iClient = col(m, "クライアント名", "顧客");
    for (let r = 1; r < ledgerRows.length; r++) {
      const n = normalizeCompanyName(txt(ledgerRows[r][iClient] || ""));
      if (n) ledgerNames.push(txt(ledgerRows[r][iClient] || ""));
    }
  }

  const customersById = new Map((appCustomers || []).map(c => [c.id, c]));
  const activeDeals = (appDeals || []).filter(d => !d.archived_at);

  const results = [];
  for (const group of groups) {
    const nameKey = group.company || group.companyNorm;
    const inMaster = findMasterMatch(group, masterEntries);
    const satouInMaster = inMaster &&
      (norm(inMaster.sales).includes("佐藤優奈") || norm(inMaster.production).includes("佐藤優奈") ||
       /社内イベント百貨店|event-shop/i.test(inMaster.route));

    // Check ledger
    const inLedger = ledgerNames.some(x => companyNamesMatch(nameKey, x));

    // Check app
    const appDealMatches = activeDeals.filter(d => {
      const customer = customersById.get(d.customer_id);
      return companyNamesMatch(nameKey, d.company_name || customer?.company_name || "");
    });
    const inApp = appDealMatches.length > 0;

    let classification, detail;
    if (group.isSupplier || group.isCustomerCase === false) {
      classification = "E";
      detail = group.isSupplier ? "仕入先" : "案件外";
    } else if (inLedger) {
      classification = "A";
      detail = "台帳あり";
    } else if (inMaster && !satouInMaster) {
      classification = "C";
      detail = `マスターあり（担当=${inMaster.sales || inMaster.production || "別"}）`;
    } else if (inApp) {
      classification = "B";
      detail = "アプリのみ";
    } else if (group.oneWay === true && !group.hasInboundInquiry && !companyNamesMatch(nameKey, "株式会社ハシラサポート")) {
      classification = "F";
      detail = "こちらから送信のみ・返信なし";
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
      masterRow: inMaster?.row || "",
      masterOwner: inMaster ? (inMaster.sales || inMaster.production || "") : "",
      appDealStatuses: appDealMatches?.map(d => `${d.status || ""}`).filter(Boolean).join(",") || "",
      threadIds: group.threadIds,
      lastSender: group.lastSender || "",
      representativeSubject: group.representativeSubject || "",
      gmailUrl: group.gmailUrl || "",
    });
  }

  return results;
}

const SECOND_PASS_SYSTEM = `メールグループを案件棚卸ししてください。既存案件一覧も参照し、必ずJSONだけを返してください。
roleは 顧客|仕入先・会場|出店者・出演者募集|学会出展営業|関係会社・社内|採用|その他 のいずれか。
仕入先・会場と出店者・出演者募集ではparentCaseに親案件codeか会社名を入れる。
satouCaseは role=顧客 かつ、佐藤がfrom/to/cc、経路がaimitsu/ipo/event-shop、または本文で佐藤担当の場合だけtrue。
caseTitleは20字以内、reasonは30字以内。
形式: {"role":"顧客","parentCase":"","caseTitle":"案件名","satouCase":true,"reason":"佐藤CC"}`;

function secondPassInput(group, details, recentCases) {
  const byId = new Map(details.map(x => [x.threadId, x]));
  return JSON.stringify({
    company: group.company,
    routes: [...group.routes],
    satouInvolved: group.satouInvolved,
    threads: group.threadIds.slice(0, 5).map(id => {
      const t = byId.get(id);
      return { threadId: id, summary: summarizeThread(t || { threadId: id, messages: [] }, 1000) };
    }),
    existingCases: recentCases.slice(0, 400),
  });
}

async function classifyGroupSecondPass(group, details, recentCases, deps = {}) {
  if (deps.classifyGroup) return deps.classifyGroup(group, details, recentCases);
  const oldSystem = deps.systemPrompt;
  return classifyWithLLM(secondPassInput(group, details, recentCases), { ...deps, systemPrompt: oldSystem || SECOND_PASS_SYSTEM });
}

function parseDateValue(v) {
  const d = v instanceof Date ? v : typeof v === "number" && v > 20_000
    ? new Date(Date.UTC(1899, 11, 30) + v * 86_400_000)
    : new Date(String(v || ""));
  return Number.isNaN(d.valueOf()) ? null : d;
}

/** マスターの指定ルート・直近90日・未完了行を抽出する。 */
export function masterRouteCandidates(masterRows, now = NOW) {
  if (!masterRows?.length) return [];
  const h = headerMap(masterRows);
  const idx = (...n) => col(h, ...n);
  const iClient = idx("クライアント名"), iCode = idx("ｺｰﾄﾞ", "コード"), iName = idx("案件名");
  const iRoute = idx("案件ルート"), iState = idx("予算項目", "状態"), iSales = idx("営業"), iProd = idx("制作");
  // 現行マスターには登録日・更新日列が無いため、発行日を登録相当として扱う。
  const dateCols = [idx("登録日", "作成日", "発行日"), idx("更新日", "最終更新日"), idx("納品日")].filter(i => i >= 0);
  const cutoff = new Date(now); cutoff.setDate(cutoff.getDate() - 90);
  return masterRows.slice(1).flatMap((row, z) => {
    const route = txt(row[iRoute]);
    const state = txt(row[iState]);
    const dates = dateCols.map(i => parseDateValue(row[i])).filter(Boolean);
    if (!/アイミツ|社内イベント百貨店|event-shop|IPO|上場/i.test(route) || /失注|納品完了/.test(state)) return [];
    if (dates.length && !dates.some(d => d >= cutoff && d <= now)) return [];
    return [{
      company: txt(row[iClient]), caseTitle: txt(row[iName]), code: txt(row[iCode]), route,
      reason: /アイミツ/i.test(route) ? "アイミツ" : /IPO|上場/i.test(route) ? "IPO" : "百貨店",
      masterRow: z + 2, masterOwner: txt(row[iSales] || row[iProd]), state,
      role: "顧客", parentCase: "", satouCase: true, source: "master-route",
      lastDate: dates.length ? new Date(Math.max(...dates.filter(d => d <= now).map(d => +d))).toISOString() : "",
    }];
  });
}

/** satouCase=true かつ自動_案件に無い確定リストを作る。 */
export function confirmedOutsideLedger(candidates, ledgerRows = []) {
  const names = ledgerRows.length ? ledgerRows.slice(1).map(r => txt(r[0])).filter(Boolean) : [];
  const out = [];
  for (const c of candidates) {
    if (!c.satouCase || c.role !== "顧客") continue;
    if (names.some(n => companyNamesMatch(c.company, n))) continue;
    const key = `${normalizeInventoryCompanyName(c.company)}|${c.code || c.inMasterCode || c.caseTitle || ""}`;
    if (out.some(x => x._key === key)) continue;
    out.push({ ...c, _key: key });
  }
  return out.map(({ _key, ...x }) => x);
}

export async function runSecondPass(groups, classified, threadDetails, masterRows, ledgerRows, deps = {}) {
  const recentCases = masterRows.slice(1).map(row => ({ code: row[1] || "", client: row[2] || row[0] || "", name: row[3] || "", state: row[4] || "" }));
  const targets = groups.map((g, i) => ({ g, c: classified[i] })).filter(({ g, c }) =>
    ["C", "D"].includes(c.classification) || (c.classification === "E" && [...g.routes].some(x => ["aimitsu", "ipo", "event-shop"].includes(x))));
  const secondCacheFile = deps.llmCacheFile || LLM_CACHE_FILE;
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(secondCacheFile, "utf8")); } catch {}
  const cacheKey = g => `group-v2:${normalizeInventoryCompanyName(g.company)}:${[...g.threadIds].sort().join(",")}`;
  const saveTarget = target => {
    target.c.caseTitle = txt(target.c.caseTitle).slice(0, 20);
    target.c.reason = txt(target.c.reason).slice(0, 30);
    cache[cacheKey(target.g)] = { role: target.c.role, parentCase: target.c.parentCase, caseTitle: target.c.caseTitle, satouCase: target.c.satouCase, reason: target.c.reason };
    fs.mkdirSync(path.dirname(secondCacheFile), { recursive: true });
    fs.writeFileSync(secondCacheFile, JSON.stringify(cache, null, 2) + "\n");
  };
  const uncached = [];
  for (const target of targets) {
    const prefix = `group-v2:${normalizeInventoryCompanyName(target.g.company)}:`;
    const hit = deps.forceReclassify ? null : (cache[cacheKey(target.g)] ||
      (deps.dailyBudget && Object.entries(cache).find(([key]) => key.startsWith(prefix))?.[1]));
    if (hit) Object.assign(target.c, hit);
    else uncached.push(target);
  }
  if (deps.dailyBudget) {
    for (const target of uncached) {
      const result = await deps.dailyBudget.classify(secondPassInput(target.g, threadDetails, recentCases), SECOND_PASS_SYSTEM);
      if (!result) {
        // 未判定を顧客と仮定して件数・同期へ流さない。
        Object.assign(target.c, { satouCase: false, reason: "費用上限・判定保留" });
        continue;
      }
      Object.assign(target.c, result);
      saveTarget(target);
    }
  } else if (uncached.length && !deps.skipLLM) {
    const sample = uncached.slice(0, 10);
    const measured = [];
    for (const { g } of sample) measured.push(await classifyGroupSecondPass(g, threadDetails, recentCases, deps));
    const cost = measured.reduce((s, x) => s + Number(x._usage?.usd || 0), 0);
    const estimate = sample.length ? cost / sample.length * uncached.length : 0;
    console.log(`[COST-ESTIMATE: 1件 $${(cost / Math.max(1, sample.length)).toFixed(6)}(${sample.length}件実測)×${uncached.length}件=$${estimate.toFixed(4)} / 上限$${COST_LIMIT_USD}]`);
    if (estimate > COST_LIMIT_USD) throw new Error(`2回目LLM費用見積 $${estimate.toFixed(4)} が上限$${COST_LIMIT_USD}を超えます`);
    for (let i = 0; i < sample.length; i++) { Object.assign(uncached[i].c, measured[i]); saveTarget(uncached[i]); }
    for (let i = sample.length; i < uncached.length; i++) {
      Object.assign(uncached[i].c, await classifyGroupSecondPass(uncached[i].g, threadDetails, recentCases, deps));
      saveTarget(uncached[i]);
      if ((i + 1) % 20 === 0 || i + 1 === uncached.length) console.error(`[LLM-2] 進捗: ${i + 1}/${uncached.length}`);
    }
  }
  for (const c of classified) {
    c.role ||= c.classification === "E" ? "その他" : "顧客";
    c.parentCase ||= "";
    c.caseTitle ||= c.caseTitles || c.representativeSubject?.slice(0, 20) || "";
    c.satouCase = Boolean(c.satouCase ?? (c.role === "顧客" && (c.satouInvolved || c.routes.some(x => ["aimitsu", "ipo", "event-shop"].includes(x)))));
    c.reason ||= c.satouCase ? (c.routes.includes("aimitsu") ? "アイミツ" : c.routes.includes("ipo") ? "IPO" : c.routes.includes("event-shop") ? "百貨店" : "佐藤関与") : "対象外";
    const label = `${c.company} ${c.caseTitle} ${c.caseTitles}`;
    if (/乃木温泉|郡山ビューホテル|古滝屋|母畑温泉|八幡屋|あだたら温泉|水織音の宿|山水荘|ボナリの森|陽日の郷|あづま館|グランパークホテル.*福島|ホテル福島グリーンパレス|ホテルサンバレー那須/.test(label)) {
      Object.assign(c, { role: "仕入先・会場", parentCase: "270224BIGT", satouCase: false, reason: "270224BIGT会場候補" });
    } else if (/廣榮堂|千秋庵|吉山商店|竹田食品|マルカツ魚長食品|梅の花|ひがしやま|ライダーズカフェ|村上商店|北海道物産展出店|物産展出店相談/.test(label)) {
      Object.assign(c, { role: "出店者・出演者募集", parentCase: "ボートレース尼崎", satouCase: false, reason: "北海道物産展出店者" });
    } else if (/ネクサスエージェント/.test(label)) {
      Object.assign(c, { role: "その他", parentCase: "", satouCase: false, reason: "kim個人の保険代理店" });
    } else if (/学会|学術集会|BCVR|ISHR|研究会.*出展|企業展示の出展/.test(label)) {
      Object.assign(c, { role: "学会出展営業", parentCase: "", satouCase: false, reason: "自社の学会出展営業" });
    } else if (/東邦鋼業/.test(label)) {
      Object.assign(c, { role: "関係会社・社内", parentCase: "", satouCase: false, reason: "関係会社" });
    } else if (/Direct\s*Net|株式会社ダイレクトネットワーク山口/i.test(label)) {
      Object.assign(c, { role: "仕入先・会場", parentCase: "270301FDL", satouCase: false, reason: "270301FDL QR食券の仕入先" });
    } else if (c.company === "(不明)" && c.routes.includes("aimitsu") && /新着案件|未回答案件|PRONIアイミツ案件/.test(label)) {
      Object.assign(c, { role: "その他", parentCase: "", satouCase: false, reason: "当選前の新着通知" });
    }
  }
  const master = masterRouteCandidates(masterRows, deps.now || NOW);
  const customerDealNames = classified.filter(c => c.appDealStatuses).map(c => c.company);
  const confirmed = categorizeOutsideCases(confirmedOutsideLedger([...classified, ...master], ledgerRows), threadDetails, { customerDealNames });
  return { all: classified, confirmed, master };
}

export const OUTSIDE_CATEGORIES = ["確定", "営業中（返事なし）", "仕入先の疑い"];

const AUTO_ACK_RE = /(?:受付|受け付け|承りました|お問い合わせ(?:頂き|いただき)?(?:誠に)?(?:ありがとう|有難う)|お問い?合わ?せありがとうございます|自動送信|自動返信|送信専用|折り返しご連絡|問い合わせ確認メール)/i;
const DECLINE_RE = /(?:折角|せっかく|見送り|お断り|ご遠慮|ご期待に添え|今回は.{0,10}(?:見合わせ|控え)|採用.{0,6}(?:できかね|いたしかね)|お応えいたしかね)/s;
const HUMAN_REPLY_RE = /(?:見積.{0,10}(?:お願い|ください|いただけ)|ご依頼|発注|お打ち?合わ?せ|日程|ご相談させて|進めて|お願いしたく|検討したい)/s;
const HUMAN_DETAIL_RE = /(?:候補日|日時|予算|金額|数量|部数|納期|会場|仕様|添付|資料.{0,10}(?:送付|お送り|ください|いただけ)|[?？])/s;
const SELF_SUPPLIER_REQUEST_RE = /(?:見積(?:もり)?(?:の)?(?:ご)?依頼|お見積り?(?:を)?(?:お願い|いただけ(?:ます|ない)でしょうか|ご提示)|(?:発注|注文)(?:いたします|させていただきます|をお願い)|納品(?:を)?お願い)/s;
const SELF_QUOTE_DELIVERY_RE = /お?見積書を?(?:お送り|送付|添付)|お?見積書.{0,12}ご確認(?:ください|いただ)/s;
const PURCHASE_INQUIRY_RE = /(?:(?:弁当|ケータリング|レンタル|印刷|施工|設営|配送|手配|備品|機材).{0,30}(?:問い合わせ|見積|注文|依頼|手配|お願い)|(?:問い合わせ|見積|注文|依頼|手配|お願い).{0,30}(?:弁当|ケータリング|レンタル|印刷|施工|設営|配送|備品|機材))/s;

function messageText(m) {
  return `${txt(m.subject).replace(/^(?:Re:|Fwd?:)\s*/gi, "")}\n${txt(m.body || m.snippet)}`;
}

function isAutomatedAcknowledgement(text) {
  if (!AUTO_ACK_RE.test(text)) return false;
  // 定型受付の中に相手自身の具体的な提案・質問・日程がある場合は人の返事を優先する。
  return !(HUMAN_REPLY_RE.test(text) && HUMAN_DETAIL_RE.test(text) && !/(?:お問い合わせ内容|送信内容|以下の内容)/.test(text));
}

function customerDealNamesMatch(a, b) {
  if (companyNamesMatch(a, b)) return true;
  // 「医療法人」と「医療法人社団」など、法人種別の表記差だけなら同一顧客として扱う。
  const key = value => normalizeInventoryCompanyName(value).replace(/^(?:社団|財団)/, "");
  const ak = key(a), bk = key(b);
  return ak.length >= 3 && bk.length >= 3 && (ak === bk || ak.includes(bk) || bk.includes(ak));
}

/** 件名だけの見積・発注は顧客にもあるため、必ず送受信方向と提供側の文言を照合。 */
export function categorizeOutsideCases(candidates, threadDetails = [], { customerDealNames = [] } = {}) {
  const byId = new Map(threadDetails.map(t => [t.threadId, t]));
  return candidates.map(c => {
    const messages = (c.threadIds || []).flatMap(id => byId.get(id)?.messages || []);
    let inboundCount = 0, supplierEvidence = "", demandEvidence = "", platformEvidence = "";
    let firstBusinessDirection = "";
    for (const m of messages) {
      const external = addresses(m.from).some(a => !isInternalAddress(a));
      const fullText = messageText(m);
      const body = txt(m.body || m.snippet).split(/\n(?:On .*wrote:|>+|差出人:|From:|---------- Forwarded message)/i)[0];
      const subject = txt(m.subject).replace(/^(?:Re:|Fwd?:)\s*/gi, "");
      const platform = addresses(m.from).some(a => /@(imitsu\.jp|proni\.jp|event-shop\.jp)$/i.test(a));
      const rejected = external && DECLINE_RE.test(subject + body);
      const automated = external && isAutomatedAcknowledgement(subject + body);
      const meaningfulInbound = external && !rejected && !automated;
      if (!firstBusinessDirection && !automated && !rejected) firstBusinessDirection = external ? "external" : "internal";
      if (platform && /当選|紹介|問い合わせ|お問合せ|お問い合わせ|お申し込み|申込/.test(subject + body)) platformEvidence ||= "紹介サイトの当選・紹介・問い合わせ通知";
      if (meaningfulInbound && (!platform || platformEvidence)) {
        inboundCount++;
        if (HUMAN_REPLY_RE.test(subject + body)) demandEvidence ||= "社外返信に需要を示す文言";
      }
      if (platform) continue;
      if (external && !rejected && ((/請求書/.test(subject) && !/依頼|お願い|ください/.test(subject)) || /(?:請求書|マニュアル).{0,30}(?:送付します|送付いたし|添付します|添付いたし|お送りします|お送りいたし|送信しま)/s.test(body) ||
          /(?:納品|納入|納め).{0,20}(?:いたしま|しました|させて|可能|できます)/s.test(body) ||
          /(?:ご発注|ご注文).{0,20}(?:ありがとう|承り|承知)/s.test(body) || /(?:入金の処理|入金予定)/.test(body) ||
          /(?:資料|マニュアル|機材|端末|タブレット|PC).{0,30}(?:手元|お渡し|提供|送付)/s.test(body))) supplierEvidence ||= "相手が請求・納品・受注する本文";
      if (!external && addresses(m.to).some(a => !isInternalAddress(a)) &&
          !SELF_QUOTE_DELIVERY_RE.test(subject + body) && SELF_SUPPLIER_REQUEST_RE.test(subject + body)) supplierEvidence ||= "自社が見積・発注・納品を依頼する本文";
      // フォーム受付は受信返信には数えないが、引用された自社の購買問い合わせは仕入先判定に使う。
      if (external && automated && PURCHASE_INQUIRY_RE.test(fullText + "\n" + (c.caseTitle || c.caseTitles || ""))) supplierEvidence ||= "問い合わせ内容が商品・サービスの購入手配";
    }
    const parentCode = /\b\d{6}[A-Z]{2,}\d*\b/i.test(c.parentCase || "");
    if (c.role === "仕入先・会場" || parentCode) supplierEvidence ||= parentCode ? "既存案件の親codeあり" : "仕入先・会場role";
    // 営業アプリの有効dealは、会社名正規化済みの顧客照合結果。仕入先らしい定型語より優先する。
    const knownCustomerWithDeal = Boolean(c.appDealStatuses) || customerDealNames.some(name => customerDealNamesMatch(c.company, name));
    if (knownCustomerWithDeal) supplierEvidence = "";
    const confirmedReason = c.source === "master-route" ? "マスタールート" :
      platformEvidence || (firstBusinessDirection === "external" ? "最初の有効メッセージが社外から" : demandEvidence);
    const category = supplierEvidence ? "仕入先の疑い" : confirmedReason ? "確定" : "営業中（返事なし）";
    return { ...c, category, inboundCount, categoryReason: supplierEvidence || confirmedReason || "有効な社外需要返信なし" };
  }).sort((a, b) => OUTSIDE_CATEGORIES.indexOf(a.category) - OUTSIDE_CATEGORIES.indexOf(b.category) || String(b.lastDate || "").localeCompare(String(a.lastDate || "")));
}

export function outsideCategorySummary(candidates = []) {
  const counts = Object.fromEntries(OUTSIDE_CATEGORIES.map(category => [category, candidates.filter(c => c.category === category).length]));
  return { counts, text: [
    `[台帳外区分] ${Object.entries(counts).map(([k, v]) => `${k} ${v}件`).join("／")}`,
    ...candidates.filter(c => c.category !== "確定").map(c => `  ${c.category} | ${c.company} | ${c.caseTitle || c.caseTitles || ""} | ${c.categoryReason}`),
  ].join("\n") };
}

/** 1日合計$0.5。呼出前に最大枠を永続予約し、失敗・費用不明時は返金しない。 */
export function createDailyInventoryBudget(file, deps = {}) {
  const limit = 0.5, reservation = 0.05;
  let ledger = { charged: 0, calls: 0 };
  if (fs.existsSync(file)) ledger = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Number.isFinite(ledger.charged) || ledger.charged < 0) throw new Error("棚卸し費用台帳が不正");
  const budget = {
    stopped: false,
    get charged() { return ledger.charged; },
    async classify(prompt, systemPrompt) {
      if (ledger.charged + reservation > limit + 1e-9) { budget.stopped = true; return null; }
      // DeepSeek固定・fallbackなし・最大1500出力。入力も32KBに制限し1回$0.05枠内に抑える。
      while (Buffer.byteLength(prompt + systemPrompt, "utf8") > 32_000) prompt = prompt.slice(0, Math.floor(prompt.length * 0.9));
      ledger.charged += reservation;
      ledger.calls++;
      fs.writeFileSync(file, JSON.stringify(ledger) + "\n");
      try {
        const result = await (deps.classifyLLM || classifyWithLLM)(prompt, { llmProvider: "deepseek", systemPrompt });
        const usage = result._usage;
        if (usage?.priced && Number.isFinite(usage.usd) && usage.usd >= 0) {
          ledger.charged += usage.usd - reservation;
          fs.writeFileSync(file, JSON.stringify(ledger) + "\n");
        }
        return result;
      } catch (error) {
        // 失敗も課金されうるため予約額を維持し、この回は再試行しない。
        budget.error = error.message;
        return null;
      }
    },
  };
  return budget;
}

/** キャッシュ全体＋直近7日の差分だけ取得。書き込み先はローカルキャッシュのみ。 */
export async function refreshDailyInventory(deps = {}) {
  const now = deps.now || new Date();
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now);
  const primary = deps.cacheDir || path.join(deps.home || os.homedir(), ".claude", "satou-secretary");
  const fallback = deps.fallbackCacheDir || "C:\\Users\\user\\work-008";
  const dirs = [...new Set([primary, fallback])];
  let dir, lock;
  for (const candidate of dirs) {
    try {
      fs.mkdirSync(candidate, { recursive: true });
      lock = fs.openSync(path.join(candidate, "inventory-daily.lock"), "wx");
      dir = candidate;
      break;
    } catch (e) {
      if (e.code === "EEXIST" && fs.existsSync(path.join(candidate, "inventory-daily.lock"))) throw new Error("棚卸し差分更新が既に実行中（費用枠を共有）");
      if (candidate === dirs.at(-1)) throw e;
    }
  }
  try {
    const cached = new Map();
    const cacheFiles = dirs.flatMap(d => {
      try { return fs.readdirSync(d).filter(f => /^inventory-threads-.*\.json$/.test(f)).map(f => path.join(d, f)); }
      catch { return []; }
    }).sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
    for (const file of cacheFiles) {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const [threadId, t] of Object.entries(data.threads || {})) cached.set(threadId, { ...t, threadId });
    }
    const llmCacheFile = path.join(dir, "inventory-llm-cache.json");
    if (!fs.existsSync(llmCacheFile)) {
      const seed = dirs.map(d => path.join(d, "inventory-llm-cache.json")).find(f => fs.existsSync(f));
      fs.writeFileSync(llmCacheFile, seed ? fs.readFileSync(seed) : "{}\n");
    }
    const token = await (deps.getGmailToken || gmailToken)();
    const ids = new Set();
    for (const q of SEARCH_QUERIES) {
      const result = await (deps.collectThreadIds || collectAllThreadIds)({ ...q, query: q.query.replace("newer_than:90d", "newer_than:7d") }, { ...deps, token });
      result.threadIds.forEach(id => ids.add(id));
    }
    const fetched = await (deps.fetchThreads || fetchThreadDetailsBulk)([...ids], token, deps);
    if (fetched.errors.length) throw new Error(fetched.errors.join(" / "));
    for (const t of fetched.threads) {
      const previous = new Map((cached.get(t.threadId)?.messages || []).map(m => [m.id, m]));
      t.messages = t.messages.map(m => ({ ...previous.get(m.id), ...m }));
      cached.set(t.threadId, t);
    }
    const cutoff = +now - 90 * 86_400_000;
    const threads = [...cached.values()].filter(t => t.messages.some(m => Number(m.internalDate) >= cutoff));
    // 新しいスレッドの本文を保存してから判定。再実行時も原文と判定を再利用できる。
    const llmCache = JSON.parse(fs.readFileSync(llmCacheFile, "utf8"));
    for (const t of threads.filter(t => !llmCache[t.threadId] && mechanicalFilter(t))) {
      const last = t.messages.at(-1);
      if (!last?.id || last.body) continue;
      const r = await (deps.fetchImpl || gwsFetch)(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${last.id}?format=full`, {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
      });
      if (!r.ok) throw new Error(`棚卸し本文取得 ${r.status}`);
      last.body = extractBody((await r.json()).payload, 3000);
    }
    fs.writeFileSync(path.join(dir, `inventory-threads-${day}.json`), JSON.stringify({ date: day, threads: Object.fromEntries(threads.map(t => [t.threadId, t])) }) + "\n");
    const dailyBudget = createDailyInventoryBudget(path.join(dir, `inventory-cost-${day}.json`), deps);
    const result = await run({ ...deps, now, threadDetails: threads, llmCacheFile, dailyBudget });
    result.budgetNote = dailyBudget.stopped ? "棚卸しLLM判定は1日$0.5の費用枠に達したため保留（キャッシュ分のみ反映）" : dailyBudget.error ? "棚卸しLLM判定失敗（キャッシュ分のみ反映・未判定は保留）" : "";
    if (dailyBudget.error) result.errors.push(dailyBudget.error);
    result.costUsd = dailyBudget.charged;
    result.refreshedThreads = fetched.threads.length;
    fs.writeFileSync(path.join(dir, `inventory-${day}.json`), JSON.stringify(result, null, 2) + "\n");
    return result;
  } finally {
    fs.closeSync(lock);
    fs.unlinkSync(path.join(dir, "inventory-daily.lock"));
  }
}

// ─────────── main ───────────

export async function run(deps = {}) {
  const errors = [];
  const phase = deps.phase || "full";
  const now = Date.now();

  // === Phase 1+2: スレッド収集（threads.list）＋詳細取得（threads.get metadata） ===
  const refresh = deps.refresh || process.argv.includes("--refresh");
  let allThreads = new Map();
  let totalSearched = 0;
  let threadDetails = deps.threadDetails || [];
  let oneWayCount = 0;

  // キャッシュ読み取り（同じ日の再実行では再取得しない）
  if (deps.threadDetails) {
    allThreads = new Map(threadDetails.map(t => [t.threadId, t]));
    totalSearched = threadDetails.length;
    oneWayCount = threadDetails.filter(t => t.oneWay).length;
  } else if (!refresh) {
    try {
      const cachedRaw = fs.readFileSync(THREADS_CACHE_FILE, "utf8");
      const cached = JSON.parse(cachedRaw);
      if (cached.date === "2026-11-30") {
        console.error(`[cache] キャッシュ使用: ${Object.keys(cached.threads).length}スレッド`);
        for (const [tid, data] of Object.entries(cached.threads)) {
          allThreads.set(tid, {
            threadId: tid,
            messages: data.messages,
            sourceKeys: new Set(data.sourceKeys),
          });
          threadDetails.push({ threadId: tid, messages: data.messages, oneWay: data.oneWay });
          if (data.oneWay) oneWayCount++;
        }
        totalSearched = cached.queries ? Object.values(cached.queries).reduce((s, q) => s + q.count, 0) : allThreads.size;
        console.error(`[phase1] 検索結果: ${allThreads.size}スレッド`);
        console.error(`[phase2] 取得完了（キャッシュ）: ${threadDetails.length}スレッド（oneWay: ${oneWayCount}）`);
      }
    } catch { /* キャッシュなし */ }
  }

  // キャッシュがない／--refresh の場合は新規収集
  if (!deps.threadDetails && threadDetails.length === 0) {
    console.error("[phase1] スレッド収集開始（threads.list）");
    const token = await gmailToken();

    for (const queryDef of SEARCH_QUERIES) {
      const result = await collectAllThreadIds(queryDef, { ...deps, token });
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

    // Phase 2: threads.get format=metadata 並列10
    console.error("[phase2] スレッド詳細取得開始（format=metadata・並列10）");
    const { threads: fetched, errors: fetchErrors } = await fetchThreadDetailsBulk(
      [...allThreads.keys()], token, deps
    );
    errors.push(...fetchErrors);
    threadDetails = fetched;

    // メッセージを allThreads にマージ
    for (const d of threadDetails) {
      const entry = allThreads.get(d.threadId);
      if (entry) {
        entry.messages = d.messages;
        if (d.oneWay) oneWayCount++;
      }
    }

    console.error(`[phase2] 取得完了: ${threadDetails.length}スレッド（oneWay: ${oneWayCount}）`);

    // キャッシュ保存
    const cacheData = {
      date: new Date().toISOString().slice(0, 10),
      queries: {},
      threads: {},
    };
    for (const [tid, entry] of allThreads) {
      if (entry.messages) {
        cacheData.threads[tid] = {
          messages: entry.messages,
          sourceKeys: [...entry.sourceKeys],
          oneWay: threadDetails.find(d => d.threadId === tid)?.oneWay || false,
        };
      }
    }
    for (const qd of SEARCH_QUERIES) {
      cacheData.queries[qd.key] = {
        count: [...allThreads.values()].filter(e => e.sourceKeys.has(qd.key)).length,
      };
    }
    fs.mkdirSync(INVENTORY_CACHE_DIR, { recursive: true });
    fs.writeFileSync(THREADS_CACHE_FILE, JSON.stringify(cacheData, null, 2) + "\n");
    console.error(`[cache] 保存: ${THREADS_CACHE_FILE}`);
  }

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

  // === Phase 3.5: LLM用本文取得（filteredスレッドの最新メッセージ1通だけ format=full） ===
  console.error(refresh ? "[phase3.5] LLM用本文取得開始（format=full・並列10）" : "[phase3.5] キャッシュ利用のためGmail再取得を省略");
  const bodyToken = refresh ? await gmailToken() : null;
  const bodyQueue = [...filtered];
  let bodyDone = 0;
  async function bodyWorker() {
    while (bodyQueue.length > 0) {
      const thread = bodyQueue.shift();
      const lastMsg = thread.messages?.[thread.messages.length - 1];
      if (!lastMsg) { bodyDone++; continue; }
      try {
        if (!refresh) { bodyDone++; continue; }
        const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${lastMsg.id}?format=full`;
        const r = await (deps.fetchImpl || gwsFetch)(url, {
          headers: { Authorization: `Bearer ${bodyToken}` },
          signal: AbortSignal.timeout(30_000),
        });
        if (r.ok) {
          const d = await r.json();
          lastMsg.body = extractBody(d.payload, 1500);
        }
      } catch { /* 非致命: body が無くても snippet を使う */ }
      bodyDone++;
    }
  }
  await Promise.all(Array.from({ length: 10 }, bodyWorker));
  console.error(`[phase3.5] 本文取得完了: ${bodyDone}/${filtered.length}スレッド`);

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
    if (deps.readLedger) ledgerRows = await deps.readLedger();
    else {
      const [cases, appOnly] = await Promise.all([
        readSheet(LEDGER_ID, "'自動_案件'!A:Z", deps),
        readSheet(LEDGER_ID, "'自動_営業アプリのみ'!A:Z", deps),
      ]);
      const caseHeader = headerMap(cases);
      const caseClient = col(caseHeader, "クライアント名", "顧客");
      const appHeader = headerMap(appOnly);
      const appClient = col(appHeader, "会社名", "クライアント名", "顧客");
      ledgerRows = [["顧客"], ...cases.slice(1).map(r => [r[caseClient] || ""]), ...appOnly.slice(1).map(r => [r[appClient] || ""])];
    }
  } catch (e) { errors.push(`台帳読み取り: ${e.message}`); }

  let masterRows = [];
  try {
    masterRows = await (deps.readMaster || (() =>
      readSheet(MASTER_ID, "'案件一覧'!A:CL", deps)
    ))();
  } catch (e) { errors.push(`マスター読み取り: ${e.message}`); }

  let appCustomers = deps.appCustomers || [];
  let appDeals = deps.appDeals || [];
  try {
    const cfg = (deps.loadSalesAppConfig || loadSalesAppConfig)();
    if (!deps.appCustomers && cfg && cfg.url) {
      const sf = deps.supabaseSelect || supabaseSelect;
      appCustomers = await sf(cfg, "customers", {
        select: "id,company_name,email",
        limit: 5000,
        fetchImpl: deps.fetchImpl,
      }).catch(e => { errors.push(`Supabase customers: ${e.message}`); return []; });
      appDeals = deps.fetchDeals ? await deps.fetchDeals(cfg) : await sf(cfg, "deals", {
        select: "id,customer_id,deal_code,deal_title,status,archived_at",
        limit: 5000,
        fetchImpl: deps.fetchImpl,
      });
    }
  } catch (e) { errors.push(`営業アプリ接続: ${e.message}`); }

  // === Phase 7: 分類 ===
  console.error("[phase7] 分類");
  const classified = classifyGroups(groups, { ledgerRows, masterRows, appCustomers, appDeals });
  const secondPass = await runSecondPass(groups, classified, threadDetails, masterRows, ledgerRows, { ...deps, skipLLM: deps.skipLLM });

  const sortKey = { D: 0, C: 1, A: 2, B: 3, E: 4, F: 5 };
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
  const hasSenshukai = classified.some(c => nameMatches(c.company, ["阡周会"]));
  const hasBaika = classified.some(c => nameMatches(c.company, ["梅華会"]));
  const hasSenko = classified.some(c => nameMatches(c.company, ["センコーグループ", "senko group"]));

  const verification = {
    hashiraSupport: hasHashira ? "found" : "NOT_FOUND",
    berryInc: hasBerry ? "found" : "NOT_FOUND",
    tokium: hasTokium ? "found" : "NOT_FOUND",
    bigTohoku: hasBigTohoku ? "found" : "NOT_FOUND",
    palace: hasPalace ? "found" : "NOT_FOUND",
    cocolive: hasCocolive ? "found" : "NOT_FOUND",
    senshukai: hasSenshukai ? "found" : "NOT_FOUND",
    baika: hasBaika ? "found" : "NOT_FOUND",
    senko: hasSenko ? "found" : "NOT_FOUND",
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
  verification.senshukaiInA = classified.some(c => c.classification === "A" && nameMatches(c.company, ["阡周会"])) ? "found_in_A" : "NOT_IN_A";
  verification.baikaInAorB = isInAorB(classified, ["梅華会"]) ? "found_in_AB" : "NOT_IN_AB";
  verification.senkoInAorB = isInAorB(classified, ["センコーグループ", "senko group"]) ? "found_in_AB" : "NOT_IN_AB";
  const hashiraRows = classified.filter(c => nameMatches(c.company, ["ハシラサポート", "hashirasupport"]));
  verification.hashiraClass = hashiraRows.some(c => ["C", "D"].includes(c.classification)) ? "found_in_CD" : "NOT_IN_CD";
  verification.hashiraNotSenko = hashiraRows.every(c => !nameMatches(c.company, ["センコー", "senko"])) ? "separate" : "MIXED";

  const result = {
    generatedAt: (deps.now || NOW).toISOString(),
    stats: {
      totalSearchedMessages: totalSearched,
      totalUniqueThreads: allThreads.size,
      afterFilter: filtered.length,
      llmClassified: llmResults.length,
      customerCases: customerCases.length,
      groupsAfterMerge: groups.length,
      totalCandidates: classified.length,
      oneWayThreads: oneWayCount,
    },
    byCategory: {
      A: classified.filter(c => c.classification === "A").length,
      B: classified.filter(c => c.classification === "B" || c.classification === "B2").length,
      C: classified.filter(c => c.classification === "C" || c.classification === "C2").length,
      D: classified.filter(c => c.classification === "D").length,
      E: classified.filter(c => c.classification === "E").length,
      F: classified.filter(c => c.classification === "F").length,
    },
    verification,
    candidates: classified,
    confirmed: secondPass.confirmed,
    masterRouteCandidates: secondPass.master,
    errors,
  };

  return result;
}

// ─────────── output ───────────

const ROUTE_LABELS = { direct: "佐藤送信", aimitsu: "アイミツ", ipo: "IPO", "event-shop": "百貨店", other: "佐藤CC" };
export function inventoryRows(candidates) {
  return [["分類", "会社名", "案件内容", "経路(佐藤CC/佐藤送信/アイミツ/IPO/百貨店)", "スレッド数", "最初の日", "最後の日", "最後の送信者(自社/相手)", "マスター行・担当", "アプリ状態", "代表件名", "Gmail URL", "role", "parentCase", "satouCase", "reason"],
    ...candidates.map(c => [
      c.classification, c.company, c.caseTitle || c.caseTitles, (c.routes || []).map(x => ROUTE_LABELS[x] || x).join("/"), c.threadCount,
      c.firstDate?.slice(0, 10) || "", c.lastDate?.slice(0, 10) || "", c.lastSender,
      [c.masterRow ? `行${c.masterRow}` : "", c.masterOwner].filter(Boolean).join("・"), c.appDealStatuses,
      c.representativeSubject, c.gmailUrl, c.role, c.parentCase, c.satouCase ? "TRUE" : "FALSE", c.reason,
    ])];
}

export function confirmedRows(candidates) {
  const sorted = [...candidates].sort((a, b) => OUTSIDE_CATEGORIES.indexOf(a.category) - OUTSIDE_CATEGORIES.indexOf(b.category) || String(b.lastDate || "").localeCompare(String(a.lastDate || "")));
  return [["会社名", "案件内容", "code", "根拠", "最後のやり取り日", "最後の送信者", "マスター行・担当", "営業アプリ状態", "Gmail URL", "区分"],
    ...sorted.map(c => [
      c.company, c.caseTitle || c.caseTitles || "", c.code || c.inMasterCode || "", c.reason || "",
      c.lastDate?.slice(0, 10) || "", c.lastSender || "",
      [c.masterRow ? `行${c.masterRow}` : "", c.masterOwner].filter(Boolean).join("・"),
      c.appDealStatuses || c.state || "", c.gmailUrl || "", c.category || "",
    ])];
}

export async function writeInventorySheet(candidates, confirmed = [], deps = {}) {
  const tables = [{ title: INVENTORY_TAB, rows: inventoryRows(candidates) }, { title: CONFIRMED_TAB, rows: confirmedRows(confirmed) }];
  const token = await (deps.getSheetsToken || (() => getDriveToken({ scope: "https://www.googleapis.com/auth/spreadsheets", impersonate: USER })))();
  const fetchImpl = deps.fetchImpl || gwsFetch;
  const request = async (url, options = {}) => {
    const r = await fetchImpl(url, { ...options, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(options.headers || {}) } });
    if (!r.ok) throw new Error(`Sheets ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return r.json();
  };
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${LEDGER_ID}`;
  const meta = await request(`${base}?fields=sheets.properties`);
  const verified = {};
  for (const table of tables) {
    let sheet = meta.sheets?.find(x => x.properties.title === table.title)?.properties;
    if (!sheet) {
      const added = await request(`${base}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: table.title, gridProperties: { rowCount: Math.max(1000, table.rows.length + 10), columnCount: Math.max(16, table.rows[0].length), frozenRowCount: 1 } } } }] }) });
      sheet = added.replies?.[0]?.addSheet?.properties;
    }
    if ((sheet.gridProperties?.columnCount || 0) < table.rows[0].length || (sheet.gridProperties?.rowCount || 0) < table.rows.length) {
      await request(`${base}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ updateSheetProperties: {
        properties: { sheetId: sheet.sheetId, gridProperties: { rowCount: Math.max(sheet.gridProperties?.rowCount || 0, table.rows.length + 10), columnCount: Math.max(sheet.gridProperties?.columnCount || 0, table.rows[0].length) } },
        fields: "gridProperties(rowCount,columnCount)",
      } }] }) });
    }
    const values = table.rows.map(r => ({ values: r.map(v => ({ userEnteredValue: typeof v === "number" ? { numberValue: v } : { stringValue: String(v ?? "") } })) }));
    await request(`${base}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [
      { repeatCell: { range: { sheetId: sheet.sheetId }, cell: {}, fields: "userEnteredValue" } },
      { updateCells: { range: { sheetId: sheet.sheetId, startRowIndex: 0, startColumnIndex: 0 }, rows: values, fields: "userEnteredValue" } },
    ] }) });
    const readBack = await readSheet(LEDGER_ID, `'${table.title}'!A:Z`, { getSheetsToken: async () => token, fetchImpl });
    if (readBack.length !== table.rows.length) throw new Error(`${table.title}読み戻し件数不一致: write=${table.rows.length} read=${readBack.length}`);
    verified[table.title] = table.rows.length - 1;
    console.log(`[SHEET-VERIFY: ${table.title} ${table.rows.length - 1}件 / 読み戻し一致]`);
  }
  return verified;
}

function outputTable(results) {
  const groups = { C: [], D: [] };
  for (const c of results.candidates) {
    const key = c.classification === "C2" ? "C" : c.classification === "B2" ? "B" : c.classification;
    if (groups[key]) groups[key].push(c);
    else if (c.classification === "C") groups.C.push(c);
  }

  const lines = [];
  lines.push(`=== 佐藤担当案件 棚卸し結果 (${results.generatedAt.slice(0, 10)}) ===`);
  lines.push(`合計候補: ${results.stats.totalCandidates}件（スレッド${results.stats.totalUniqueThreads}本から抽出、うちoneWay: ${results.stats.oneWayThreads}件）`);
  lines.push(`  A (台帳あり): ${results.byCategory.A}件`);
  lines.push(`  B (アプリのみ): ${results.byCategory.B}件`);
  lines.push(`  C (マスター別担当): ${results.byCategory.C}件`);
  lines.push(`  D (未登録): ${results.byCategory.D}件`);
  lines.push(`  E (仕入先など): ${results.byCategory.E}件`);
  lines.push(`  F (送信のみ・返信なし): ${results.byCategory.F}件`);
  lines.push(outsideCategorySummary(results.confirmed).text);
  lines.push("");
  lines.push("--- 確定リスト（全件） ---");
  for (const c of results.confirmed || []) lines.push(`  ${c.company} | ${c.code || c.inMasterCode || ""} | ${c.caseTitle || c.caseTitles || ""} | ${c.reason || ""}`);
  lines.push("");
  lines.push("--- 要確認（全件） ---");
  for (const c of results.candidates.filter(x => x.satouCase == null || /不明|迷/.test(x.reason || ""))) lines.push(`  ${c.company} | ${c.reason || "判定なし"}`);
  lines.push("");
  lines.push("--- マスター担当を佐藤に直す候補 ---");
  for (const c of results.confirmed.filter(x => x.masterRow && !/佐藤優奈/.test(x.masterOwner || ""))) lines.push(`  行${c.masterRow} ${c.company} ${c.code || c.inMasterCode || ""} | 現担当=${c.masterOwner || "空"}`);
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
  if (process.argv.includes("--refresh")) deps.refresh = true;
  run(deps)
    .then(async result => {
      if (!result.candidates) {
        console.log(JSON.stringify(result));
        return;
      }
      fs.mkdirSync(INVENTORY_CACHE_DIR, { recursive: true });
      fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
      fs.writeFileSync(OUTPUT_FILE, JSON.stringify(result, null, 2) + "\n");
      if (!deps.skipLLM && !process.argv.includes("--dry-run")) await writeInventorySheet(result.candidates, result.confirmed);
      console.log(outputTable(result));
      if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));

      // 必須チェック
      const failed = [];
      const confirmedBlob = (result.confirmed || []).map(x => normalizeInventoryCompanyName(x.company));
      if (!confirmedBlob.some(x => x.includes("ハシラサポート"))) failed.push("確定リストにハシラサポートがない");
      if (!confirmedBlob.some(x => x.includes("berry") || x.includes("ベリー"))) failed.push("確定リストに株式会社Berryがない");
      const forbidden = result.confirmed.filter(x => /乃木温泉|郡山ビューホテル|古滝屋|母畑温泉|八幡屋|あだたら温泉|水織音の宿|山水荘|ボナリの森|陽日の郷|あづま館|グランパークホテル.*福島|ホテル福島グリーンパレス|ホテルサンバレー那須|廣榮堂|千秋庵|吉山商店|竹田食品|マルカツ|梅の花|ひがしやま|学会|東邦鋼業|ネクサスエージェント/.test(x.company));
      if (forbidden.length) failed.push(`除外対象が確定リスト入り: ${forbidden.map(x => x.company).join("、")}`);
      if (companyNamesMatch("ホテル福島グリーンパレス", "合同会社パレス")) failed.push("ホテル福島グリーンパレス誤一致");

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
