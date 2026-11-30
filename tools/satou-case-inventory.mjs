#!/usr/bin/env node
/**
 * 佐藤担当案件の棚卸し（直近3か月・漏れゼロ）
 *
 * メール・アイミツ・IPO・百貨店から佐藤さんが関わる案件候補を拾い、
 * 台帳・営業アプリ・案件一覧マスターと突き合わせて分類する（A/B/C/D）。
 *
 * 使い方:
 *   node tools/satou-case-inventory.mjs          # 標準出力
 *   node tools/satou-case-inventory.mjs --json   # JSON も標準出力へ
 *
 * 読み取り専用。Gmail・Sheets・Supabase に書き込まない。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isEntry } from "./is-entry.mjs";
import { getDriveToken } from "./lib/drive-auth.mjs";
import { gwsFetch } from "./lib/gws-proxy.mjs";
import { searchGmail, compactMessage, extractBody, headerValue } from "./gmail-search.mjs";
import { readSheet } from "./satou-secretary-daily.mjs";
import {
  normalizeCompanyName,
  isGenericCompanyName,
  isEmptyOrLegalOnlyCompanyName,
  isTestCompanyName,
  loadSalesAppConfig,
  supabaseSelect,
  baseDealCode as normalizeDealCode,
  fetchSatoRelatedDeals,
  fetchDealActivitySummary,
  MASTER_PIPELINE,
} from "./lib/sales-app-read.mjs";
import { routeMailbox } from "./lib/mail-groups.mjs";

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

// ─────────── helpers ───────────

const gmailUrl = (id) =>
  `https://mail.google.com/mail/?authuser=${encodeURIComponent(USER)}#all/${id}`;

const txt = (x) => String(x ?? "").trim();
const norm = (x) => txt(x).normalize("NFKC").replace(/[\s　]+/g, "");
const headerMap = (rows) => new Map(rows[0].map((x, i) => [norm(x), i]));
const col = (m, ...names) => {
  for (const n of names) {
    const k = norm(n);
    if (m.has(k)) return m.get(k);
  }
  return -1;
};

function addresses(value) {
  return String(value || "").toLowerCase().match(/[\w.+-]+@[\w.-]+/g) || [];
}

function isCustomerAddress(email) {
  const [local, domain] = email.split("@");
  if (!domain) return false;
  if (/(orgiast\.jp|event-shop\.jp|imitsu\.jp|proni\.jp|github\.com|google\.com|slack\.com|discord\.com)$/.test(domain)) return false;
  if (FREE_MAIL_DOMAINS.has(domain)) return true; // treat free mail as external at address level
  if (/^(no-?reply|notifications?|mailer-daemon|bounce)/.test(local)) return false;
  return true;
}

function isInternalAddress(email) {
  return /@orgiast\.jp$/i.test(email);
}

function isBotOrNoReply(message) {
  const subj = txt(message.subject || "");
  const from = txt(message.from || "");
  if (/^\s*(?:Fwd?:)|\bLEAD\s*:/i.test(subj)) return true;
  if (/\[bot\]/i.test(from)) return true;
  if (/^(notifications?@github\.com|noreply@|no-reply@)/i.test(addresses(from)[0] || "")) return true;
  return false;
}

function isSatouRelated(message) {
  const all = `${message.from || ""} ${message.to || ""} ${message.cc || ""} ${message.subject || ""} ${message.snippet || ""}`;
  return /satou@orgiast\.jp|佐藤/.test(all);
}

function sender(emailString) {
  const s = txt(emailString || "");
  return {
    name: (s.match(/^(.*?)\s*</)?.[1] || s).replace(/^"|"$/g, ""),
    email: s.match(/[\w.+-]+@[\w.-]+/)?.[0] || "",
  };
}

/** メールアドレスを案件候補のキーに正規化 */
function candidateKey(address) {
  const [local, domain] = address.toLowerCase().split("@");
  if (domain && FREE_MAIL_DOMAINS.has(domain)) return address.toLowerCase(); // gmail etc → full address
  if (domain) return domain; // corporate → domain
  return address.toLowerCase();
}

/** スレッドから社外の相手アドレスを抽出 */
function externalAddresses(threadMessages) {
  const seen = new Set();
  const result = [];
  for (const m of threadMessages) {
    const all = [
      ...addresses(m.from || ""),
      ...addresses(m.to || ""),
      ...addresses(m.cc || ""),
    ];
    for (const addr of all) {
      if (isInternalAddress(addr)) continue;
      if (isBotOrNoReply(m) && /noreply|no-?reply|notification/i.test(addr)) continue;
      const key = candidateKey(addr);
      if (!seen.has(key)) {
        seen.add(key);
        result.push({ address: addr, key });
      }
    }
  }
  return result;
}

/** 法人格を除去して会社名の核を抽出 */
function stripCorpSuffix(name) {
  return txt(name)
    .replace(/株式会社|合同会社|有限会社|一般社団法人|医療法人|学校法人|社会福祉法人|一般財団法人|公益社団法人|公益財団法人|㈱/g, "")
    .replace(/[（(][^)）]*[)）]/g, "")
    .trim();
}

/** オージャスト関連の名前を除去 */
function isOrgiastRef(name) {
  return /オージャスト|orgiast|aujust/i.test(name);
}

/** メールドメインから会社名を推測（corporate domain 限定） */
function domainToCompanyName(domain) {
  if (!domain || FREE_MAIL_DOMAINS.has(domain)) return "";
  // Remove common prefixes like sknet. → extract main domain
  const parts = domain.replace(/^(?:sknet|mail|www|web|smtp|imap|pop)\./, "").split(".");
  if (parts.length >= 2) {
    // berryinc.co.jp → Berry (capitalize first letter of the company part)
    const namePart = parts[0];
    return namePart.charAt(0).toUpperCase() + namePart.slice(1);
  }
  return "";
}

/** 会社名を推測: 表示名・署名・件名・ドメインから */
function guessCompanyName(threadMessages, threadId) {
  // 1) sender display names (prefer non-personal full names with 株式会社 etc)
  const allNames = [];
  const externalEmails = [];
  for (const m of threadMessages) {
    const from = sender(m.from || "");
    const to = sender(m.to || "");
    for (const s of [from, to]) {
      if (s.name && !s.email.endsWith("@orgiast.jp") && !isOrgiastRef(s.name)) {
        const n = txt(s.name);
        if (n.length >= 2) allNames.push(n);
      }
      if (s.email && !s.email.endsWith("@orgiast.jp") && s.email.match(/@/)) {
        const domain = s.email.split("@")[1];
        if (domain && !FREE_MAIL_DOMAINS.has(domain)) externalEmails.push(domain);
      }
    }
  }

  // 1a) Look for 株式会社 etc in display names (excluding orgiast)
  const withCorp = allNames.filter(n => /株式会社|合同会社|有限会社|㈱/.test(n) && !isOrgiastRef(n));
  if (withCorp.length) return withCorp.sort((a, b) => b.length - a.length)[0];

  // 2) Subject line clues (excluding orgiast subjects)
  const subjects = threadMessages.map(m => txt(m.subject || ""));
  for (const s of subjects) {
    const m = s.match(/^[【［]([^】］]+)[】］]/);
    if (m && !isGenericCompanyName(m[1]) && !isOrgiastRef(m[1]) && m[1].length >= 2) return m[1];
  }
  for (const s of subjects) {
    const m = s.match(/^([^\s　]+(?:株式会社|合同会社|有限会社))/);
    if (m && !isOrgiastRef(m[1])) return m[1];
  }

  // 3) Body: last 6 lines for signature
  const bodies = threadMessages.map(m => txt(m.body || m.snippet || ""));
  for (const b of bodies) {
    const lines = b.split(/\r?\n/).filter(l => txt(l)).slice(-6);
    for (const line of lines) {
      const m = line.match(/([^\s]{2,30}(?:株式会社|合同会社|有限会社))/);
      if (m && !isGenericCompanyName(m[1]) && !isOrgiastRef(m[1])) return m[1];
    }
  }

  // 4) Extract from subject after the 【orgiast】prefix — e.g. subject contains real company name
  for (const s of subjects) {
    // Try to find company name patterns in subject after removing the orgiast prefix
    const cleaned = s.replace(/【[^】]*オージャスト[^】]*】/g, "").trim();
    if (cleaned) {
      const m = cleaned.match(/^[【［]([^】］]+)[】］]/);
      if (m && !isGenericCompanyName(m[1]) && !isOrgiastRef(m[1]) && m[1].length >= 2) return m[1];
    }
  }

  // 5) Domain-based company name
  if (externalEmails.length) {
    const domainNames = externalEmails.map(d => domainToCompanyName(d)).filter(Boolean);
    if (domainNames.length) {
      // Prefer longer names
      const best = domainNames.sort((a, b) => b.length - a.length)[0];
      if (best.length >= 3) return best;
    }
  }

  // 6) Longest non-personal display name (excluding orgiast)
  const nonPersonal = allNames.filter(n => n.length >= 3 &&
    !(/^[ぁ-んー]{1,6}$/.test(n) || /^[ァ-ヶー]{1,6}$/.test(n)) &&
    !isOrgiastRef(n));
  if (nonPersonal.length) return nonPersonal.sort((a, b) => b.length - a.length)[0];

  // 7) First external sender's display name
  for (const m of threadMessages) {
    const s = sender(m.from || "");
    if (!s.email.endsWith("@orgiast.jp") && s.name && s.name.length >= 3 && !isOrgiastRef(s.name)) return s.name;
  }

  // 8) fallback: use email domain as company hint
  if (externalEmails.length) return externalEmails[0].split(".")[0] || externalEmails[0];

  return "";
}

function baseCode(code) {
  return txt(code).replace(/_\d+$/, "");
}

/** メールドメインから案件一覧マスターを検索 */
function searchMasterByClient(masterRows, companyName, emailDomain) {
  if (!masterRows.length) return null;
  const m = headerMap(masterRows);
  const iClient = col(m, "クライアント名");
  const iCode = col(m, "ｺｰﾄﾞ", "コード");
  const iSales = col(m, "営業");
  const iProd = col(m, "制作");
  const iRoute = col(m, "案件ルート");
  const iName = col(m, "案件名");
  const iState = col(m, "予算項目");
  if (iClient < 0 || iCode < 0) return null;

  const companyNorm = companyName ? normalizeCompanyName(companyName) : "";
  const domain = emailDomain ? emailDomain.toLowerCase().replace(/^@/, "") : "";

  for (let r = 1; r < masterRows.length; r++) {
    const row = masterRows[r];
    const client = txt(row[iClient] || "");
    if (!client) continue;
    const code = txt(row[iCode] || "");

    // Domain match in name or client
    if (domain) {
      const emailInClient = addresses(client).some(a => a.endsWith(`@${domain}`) || a === domain);
      if (emailInClient) {
        return {
          row: r + 1,
          code,
          client,
          name: txt(row[iName] || ""),
          state: txt(row[iState] || ""),
          sales: txt(row[iSales] || ""),
          production: txt(row[iProd] || ""),
          route: txt(row[iRoute] || ""),
        };
      }
    }

    // Normalized company name match
    if (companyNorm) {
      const clientNorm = normalizeCompanyName(client);
      const nameNorm = normalizeCompanyName(txt(row[iName] || ""));
      const routeNorm = normalizeCompanyName(txt(row[iRoute] || ""));
      if (clientNorm === companyNorm || nameNorm === companyNorm || routeNorm === companyNorm) {
        return {
          row: r + 1,
          code,
          client,
          name: txt(row[iName] || ""),
          state: txt(row[iState] || ""),
          sales: txt(row[iSales] || ""),
          production: txt(row[iProd] || ""),
          route: txt(row[iRoute] || ""),
        };
      }
    }
  }
  return null;
}

function searchLedgerByClient(ledgerRows, companyName) {
  if (!ledgerRows.length) return null;
  const m = headerMap(ledgerRows);
  const iClient = col(m, "クライアント名", "顧客");
  const iCode = col(m, "コード");
  const iName = col(m, "案件名");
  const iState = col(m, "状態");
  if (iClient < 0) return null;

  const companyNorm = companyName ? normalizeCompanyName(companyName) : "";
  if (!companyNorm) return null;

  for (let r = 1; r < ledgerRows.length; r++) {
    const row = ledgerRows[r];
    const client = txt(row[iClient] || "");
    if (!client) continue;
    if (normalizeCompanyName(client) === companyNorm) {
      return {
        row: r + 1,
        code: txt(row[iCode] || ""),
        client,
        name: txt(row[iName] || ""),
        state: txt(row[iState] || ""),
      };
    }
  }
  return null;
}

async function gmailToken() {
  return getDriveToken({ scope: SCOPE, impersonate: USER, signal: AbortSignal.timeout(20_000) });
}

async function fetchThreadMessages(token, threadId) {
  const token2 = token || (await gmailToken());
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?format=full`;
  const r = await gwsFetch(url, { headers: { Authorization: `Bearer ${token2}` }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`Gmail thread fetch ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const d = await r.json();
  return (d.messages || []).map(m => ({
    ...compactMessage(m),
    cc: headerValue(m.payload, "cc"),
    body: extractBody(m.payload, 8000),
  }));
}

// ─────────── category searches ───────────

/** カテゴリ1: 佐藤が関わるメールスレッド全体 */
async function searchCategory1(deps = {}) {
  const q = `newer_than:90d (from:satou@orgiast.jp OR to:satou@orgiast.jp OR cc:satou@orgiast.jp OR "佐藤 優奈" OR "佐藤優奈" OR "佐藤")`;
  const r = await (deps.searchGmail || searchGmail)({
    user: USER,
    query: q,
    max: 1000,
    withBody: false,
    concurrency: 3,
  });
  return r.messages || [];
}

/** カテゴリ2: satou@ がメインのスレッド（from/to/cc に satou@ があるもの）*/
function filterCategory2(messages) {
  return messages.filter(m => {
    const all = `${m.from || ""} ${m.to || ""} ${m.cc || ""}`;
    return /\bsatou@orgiast\.jp\b/i.test(all);
  });
}

/** カテゴリ3: アイミツ関連 */
async function searchCategory3(deps = {}) {
  const q = `newer_than:90d (from:imitsu.jp OR from:proni.jp OR アイミツ OR PRONI)`;
  const r = await (deps.searchGmail || searchGmail)({
    user: USER,
    query: q,
    max: 1000,
    withBody: false,
    concurrency: 3,
  });
  return r.messages || [];
}

/** カテゴリ4: IPO/上場関連 */
async function searchCategory4(deps = {}) {
  const q = `newer_than:90d (IPO OR 上場の鐘 OR 上場セレモニー OR 上場記念 OR 鐘レンタル)`;
  const r = await (deps.searchGmail || searchGmail)({
    user: USER,
    query: q,
    max: 1000,
    withBody: false,
    concurrency: 3,
  });
  return r.messages || [];
}

/** カテゴリ5: イベント百貨店 */
async function searchCategory5(deps = {}) {
  const q = `newer_than:90d ("社内イベント百貨店" OR to:info@event-shop.jp OR from:event-shop.jp OR event-shop)`;
  const r = await (deps.searchGmail || searchGmail)({
    user: USER,
    query: q,
    max: 1000,
    withBody: false,
    concurrency: 3,
  });
  return r.messages || [];
}

// ─────────── candidate extraction ───────────

/**
 * メッセージ群から案件候補を抽出する。
 * 社内のみのスレッド（社外アドレスが1つも無い）・bot/ニュースレターは除外。
 */
export function extractCandidatesFromMessages(messages, { skipNewsletter = true } = {}) {
  const threads = new Map(); // threadId → { messages, categories }
  const addTo = (m, category) => {
    const tid = m.threadId || m.id;
    if (!threads.has(tid)) threads.set(tid, { messages: [], categories: new Set() });
    threads.get(tid).messages.push(m);
    threads.get(tid).categories.add(category);
  };
  for (const m of messages) {
    if (skipNewsletter && isBotOrNoReply(m)) continue;
    // Categorize by source
    const cat1msg = isSatouRelated(m) ? (addresses(`${m.from || ""} ${m.to || ""} ${m.cc || ""}`).some(isCustomerAddress) ? 1 : null) : null;
    const cat2msg = /\bsatou@orgiast\.jp\b/i.test(`${m.from || ""} ${m.to || ""} ${m.cc || ""}`) &&
      addresses(`${m.from || ""} ${m.to || ""} ${m.cc || ""}`).some(isCustomerAddress) ? 2 : null;
    const fromAddr = addresses(m.from || "")[0] || "";
    const cat3msg = /@(imitsu\.jp|proni\.jp)/i.test(fromAddr) && !/\bno-?reply\b/i.test(fromAddr) ? 3 : null;
    const cat4msg = /(IPO|上場の鐘|上場セレモニー|上場記念|鐘レンタル)/i.test(`${m.subject || ""} ${m.snippet || ""}`) &&
      !isInternalAddress(fromAddr) ? 4 : null;
    const cat5msg = /event-shop\.jp|社内イベント百貨店/i.test(`${m.from || ""} ${m.to || ""} ${m.subject || ""}`) ? 5 : null;

    // Also check for customer external addresses — if a thread only has internal, skip
    const allAddrs = addresses(`${m.from || ""} ${m.to || ""} ${m.cc || ""}`);
    const hasExternal = allAddrs.some(a => !isInternalAddress(a));
    if (!hasExternal) continue;

    const added = [cat1msg, cat2msg, cat3msg, cat4msg, cat5msg].filter(Boolean);
    if (added.length) addTo(m, added[0]); // use first matching category
  }

  // Collect thread-level info
  const candidates = [];
  for (const [threadId, thread] of threads) {
    const msgs = thread.messages;
    const categories = [...thread.categories];
    msgs.sort((a, b) => +a.internalDate - +b.internalDate);

    const first = msgs[0];
    const last = msgs[msgs.length - 1];
    const extAddrs = externalAddresses(msgs);
    if (!extAddrs.length) continue; // no external addresses → skip

    const lastSender = sender(last.from || "");
    const selfSent = lastSender.email && lastSender.email.endsWith("@orgiast.jp");

    const companyName = guessCompanyName(msgs, threadId);

    candidates.push({
      threadId,
      companyName,
      externalAddresses: extAddrs,
      categories,
      messageCount: msgs.length,
      firstDate: first.internalDate ? new Date(+first.internalDate) : null,
      lastDate: last.internalDate ? new Date(+last.internalDate) : null,
      lastFromSelf: selfSent,
      subject: txt(last.subject || first.subject || ""),
      representativeSubject: txt(first.subject || last.subject || ""),
      url: gmailUrl(threadId),
      threadIds: [threadId],
    });
  }
  return candidates;
}

/**
 * フリーメールアドレスを統合キーに含めた形で同一相手の候補を統合する。
 * domain が同じ corporate ドメインの候補 → 1つにまとめる。
 * フリーメールはアドレス単位で別扱い（gmail.com の same@gmail.com は統合）。
 */
export function mergeCandidates(candidates) {
  const byKey = new Map(); // key → candidate

  for (const c of candidates) {
    // Primary key: corporate domain, or full email for free mail
    const keys = c.externalAddresses.map(ea => ea.key);
    // Use the first non-free key as group key
    const corpKey = keys.find(k => !FREE_MAIL_DOMAINS.has(k.split("@")[1] || k));
    const groupKey = corpKey || keys[0] || c.threadId;

    if (!byKey.has(groupKey)) {
      byKey.set(groupKey, {
        ...c,
        externalAddresses: [...c.externalAddresses],
        categories: [...c.categories],
        threadIds: [...c.threadIds],
      });
    } else {
      const existing = byKey.get(groupKey);
      // Merge categories
      for (const cat of c.categories) if (!existing.categories.includes(cat)) existing.categories.push(cat);
      // Merge threadIds
      for (const tid of c.threadIds) if (!existing.threadIds.includes(tid)) existing.threadIds.push(tid);
      // Merge threadIds from addresses
      for (const ea of c.externalAddresses) {
        if (!existing.externalAddresses.some(e => e.address === ea.address)) existing.externalAddresses.push(ea);
      }
      // Track earliest and latest
      if (c.firstDate && (!existing.firstDate || c.firstDate < existing.firstDate)) existing.firstDate = c.firstDate;
      if (c.lastDate && (!existing.lastDate || c.lastDate > existing.lastDate)) existing.lastDate = c.lastDate;
      if (c.messageCount) existing.messageCount += c.messageCount;
      // Prefer non-empty company name
      if (!existing.companyName && c.companyName) existing.companyName = c.companyName;
      // Update last from self
      if (c.lastFromSelf) existing.lastFromSelf = true;
    }
  }

  return [...byKey.values()];
}

/**
 * アイミツ通知メールから当選・マッチング案件情報を抽出。
 * satou-secretary-daily.mjs の extractAimitsu と同様のロジック。
 */
export function extractAimitsuLeads(messages) {
  const out = [];
  const seen = new Set();
  for (const m of messages) {
    if (!/@imitsu\.jp/i.test(m.from || "")) continue;
    const h = `${m.subject || ""}\n${m.snippet || ""}\n${m.body || ""}`;
    const no = h.match(/案件\s*(?:No|番号)\s*[:：#]?\s*([\w-]+)/i)?.[1] || "";
    const company = h.match(/企業名\s*[:：]\s*([^\n]{1,60}?)(?:\s*(?:マッチング|当選|ご紹介|の|が成立)|\n|$)/)?.[1]?.trim() ||
      h.match(/([^\n]{1,80})様からのメッセージ/)?.[1]?.trim() || "";
    const matched = /当選|マッチング|ご紹介/.test(h);
    const k = `${no}|${company}`;
    if ((no || company) && matched && !seen.has(k)) {
      seen.add(k);
      out.push({ caseNo: no, company, threadId: m.threadId });
    }
  }
  return out;
}

/**
 * IPO問い合わせメールから社外の問い合わせを抽出。
 */
function extractIpoLeads(messages) {
  const seen = new Set();
  return messages.filter(m => {
    const from = addresses(m.from || "")[0] || "";
    if (isInternalAddress(from)) return false;
    const k = `${m.threadId || m.id}|${from}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map(m => ({
    threadId: m.threadId,
    from: sender(m.from || ""),
  }));
}

/**
 * 百貨店通知から社外問い合わせを抽出。
 */
function extractDepartmentStoreLeads(messages) {
  const seen = new Set();
  return messages.filter(m => {
    const from = addresses(m.from || "")[0] || "";
    if (isInternalAddress(from)) return false;
    const k = `${m.threadId || m.id}|${from}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map(m => ({
    threadId: m.threadId,
    from: sender(m.from || ""),
  }));
}

// ─────────── cross-reference ───────────

/**
 * 各候補を台帳・マスター・アプリと照合し、A/B/C/D に分類する。
 *
 * A = 台帳にもアプリにもある
 * B = アプリにだけある（台帳には無い）
 * C = マスターにあるが佐藤担当になっていない
 * D = どこにも無い
 */
export function classifyCandidates(candidates, { ledgerRows, masterRows, appCustomers, appDeals } = {}) {
  const masterMap = new Map();
  if (masterRows?.length) {
    const m = headerMap(masterRows);
    const iClient = col(m, "クライアント名");
    const iCode = col(m, "ｺｰﾄﾞ", "コード");
    const iName = col(m, "案件名");
    const iState = col(m, "予算項目");
    const iSales = col(m, "営業");
    const iProd = col(m, "制作");
    const iRoute = col(m, "案件ルート");
    for (let r = 1; r < masterRows.length; r++) {
      const row = masterRows[r];
      masterMap.set(normalizeCompanyName(txt(row[iClient] || "")), {
        code: txt(row[iCode] || ""),
        client: txt(row[iClient] || ""),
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
      if (d.archived_at) continue; // skip archived
      const n = normalizeCompanyName(d.company_name || "");
      if (n) {
        if (!appDealByCompany.has(n)) appDealByCompany.set(n, []);
        appDealByCompany.get(n).push(d);
      }
    }
  }

  const results = [];
  for (const c of candidates) {
    const nameKey = normalizeCompanyName(c.companyName || "");
    const emailDomain = c.externalAddresses?.[0]?.key || "";

    // Check master
    const inMaster = nameKey && masterMap.get(nameKey);
    const satouInMaster = inMaster &&
      (norm(inMaster.sales).includes("佐藤優奈") || norm(inMaster.production).includes("佐藤優奈") ||
       /社内イベント百貨店|event-shop/i.test(inMaster.route));

    // Check ledger (by company name normalized)
    const inLedger = nameKey && ledgerNormSet.has(nameKey);

    // Check app (by company name normalized — needs customer resolution)
    const appDealMatches = nameKey ? appDealByCompany.get(nameKey) : [];
    const inApp = appDealMatches && appDealMatches.length > 0;

    const externalInfo = c.externalAddresses?.[0]
      ? `${sender(c.externalAddresses[0].address).name || ""} <${c.externalAddresses[0].address}>`
      : "";

    let classification, detail;
    if (inLedger && inApp) {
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
      company: c.companyName || emailDomain,
      externalAddress: externalInfo,
      emailDomain,
      classification,
      detail,
      categories: c.categories,
      threadCount: c.threadIds.length,
      firstDate: c.firstDate ? c.firstDate.toISOString() : "",
      lastDate: c.lastDate ? c.lastDate.toISOString() : "",
      lastFromSelf: c.lastFromSelf,
      representativeSubject: c.representativeSubject,
      inMasterCode: inMaster?.code || "",
      inMasterState: inMaster?.state || "",
      appDealStatuses: appDealMatches?.map(d => `${d.status || ""}`).filter(Boolean).join(",") || "",
      threadIds: c.threadIds,
      url: c.url,
    });
  }

  return results;
}

// ─────────── main ───────────

export async function run(deps = {}) {
  const errors = [];

  // 1) Search all categories concurrently
  const [cat1, cat3, cat4, cat5] = await Promise.all([
    searchCategory1(deps).catch(e => { errors.push(`カテゴリ1: ${e.message}`); return []; }),
    searchCategory3(deps).catch(e => { errors.push(`カテゴリ3: ${e.message}`); return []; }),
    searchCategory4(deps).catch(e => { errors.push(`カテゴリ4: ${e.message}`); return []; }),
    searchCategory5(deps).catch(e => { errors.push(`カテゴリ5: ${e.message}`); return []; }),
  ]);

  // Category 2 is a subset of category 1
  const cat2 = filterCategory2(cat1);

  // 2) Extract candidates from message groups
  // cat1 gets tagged with category 1 (and sub-tagged with cat2 where applicable)
  const allMessagesWithCategory = [
    ...cat1.map(m => ({ ...m, _category: cat2.includes(m) ? 2 : 1 })),
    ...cat3.map(m => ({ ...m, _category: 3 })),
    ...cat4.map(m => ({ ...m, _category: 4 })),
    ...cat5.map(m => ({ ...m, _category: 5 })),
  ];

  const candidates = extractCandidatesFromMessages(allMessagesWithCategory);
  const merged = mergeCandidates(candidates);

  // 3) Extract additional leads from Aimitsu, IPO, department store notifications
  const aimitsuLeads = extractAimitsuLeads(cat3);
  const ipoLeads = extractIpoLeads(cat4);
  const deptStoreLeads = extractDepartmentStoreLeads(cat5);

  // 4) Read ledger, master, and sales app for cross-reference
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

  // Sales app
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

  // 5) Classify
  const classified = classifyCandidates(merged, {
    ledgerRows,
    masterRows,
    appCustomers,
    appDeals,
  });

  // 6) Also include Aimitsu leads that didn't match existing candidates
  for (const lead of aimitsuLeads) {
    if (!classified.some(c =>
      normalizeCompanyName(c.company).includes(normalizeCompanyName(lead.company))
    )) {
      classified.push({
        company: lead.company,
        externalAddress: `アイミツ案件No.${lead.caseNo}`,
        emailDomain: "imitsu.jp",
        classification: "D",
        detail: "アイミツ当選（メールのみ）",
        categories: [3],
        threadCount: 0,
        firstDate: "",
        lastDate: "",
        lastFromSelf: true,
        representativeSubject: `アイミツ ${lead.company}`,
        inMasterCode: "",
        inMasterState: "",
        appDealStatuses: "",
        threadIds: [lead.threadId],
        url: gmailUrl(lead.threadId),
      });
    }
  }

  // Sort: A, B, C, D; within each by lastDate desc
  const sortKey = {
    A: 0, B: 1, B2: 2, C: 3, C2: 4, D: 5,
  };
  classified.sort((a, b) => {
    const sk = (sortKey[a.classification] ?? 9) - (sortKey[b.classification] ?? 9);
    if (sk !== 0) return sk;
    return (b.lastDate || "").localeCompare(a.lastDate || "");
  });

  // 7) Verify specific companies are found (by name, domain, and external address)
  function candidateMatches(c, patterns) {
    const blob = normalizeCompanyName(c.company) + " " + c.emailDomain + " " + c.externalAddress;
    return patterns.some(p => blob.includes(normalizeCompanyName(p)));
  }
  const hasHashira = classified.some(c =>
    candidateMatches(c, ["ハシラサポート", "hashirasupport", "senko", "sknet.senko"]) ||
    c.emailDomain.includes("senko.co.jp") ||
    c.externalAddress.includes("sknet.senko")
  );
  const hasBerry = classified.some(c =>
    candidateMatches(c, ["berry", "ベリー", "berryinc"]) ||
    c.emailDomain.includes("berryinc.co.jp") ||
    c.externalAddress.includes("berryinc")
  );

  const result = {
    generatedAt: NOW.toISOString(),
    totalCandidates: classified.length,
    byCategory: {
      A: classified.filter(c => c.classification === "A").length,
      B: classified.filter(c => c.classification === "B" || c.classification === "B2").length,
      C: classified.filter(c => c.classification === "C" || c.classification === "C2").length,
      D: classified.filter(c => c.classification === "D").length,
    },
    verification: {
      hashiraSupport: hasHashira ? "found" : "NOT_FOUND",
      berryInc: hasBerry ? "found" : "NOT_FOUND",
    },
    candidates: classified,
    aimitsuLeads: aimitsuLeads.length,
    ipoLeads: ipoLeads.length,
    departmentStoreLeads: deptStoreLeads.length,
    errors,
  };

  return result;
}

// ─────────── output ───────────

function outputTable(results) {
  const groups = { A: [], B: [], C: [], D: [] };
  for (const c of results.candidates) {
    const key = c.classification === "C2" ? "C" : c.classification === "B2" ? "B" : c.classification;
    if (groups[key]) groups[key].push(c);
    else groups.D.push(c);
  }

  const lines = [];
  lines.push(`=== 佐藤担当案件 棚卸し結果 (${results.generatedAt.slice(0, 10)}) ===`);
  lines.push(`合計候補: ${results.totalCandidates}件`);
  lines.push(`  A (台帳＋アプリ): ${results.byCategory.A}件`);
  lines.push(`  B (アプリのみ/台帳のみ): ${results.byCategory.B}件`);
  lines.push(`  C (マスター別担当): ${results.byCategory.C}件`);
  lines.push(`  D (未登録): ${results.byCategory.D}件`);
  lines.push(`確認: ハシラサポート=${results.verification.hashiraSupport} / Berry=${results.verification.berryInc}`);
  lines.push(`エラー: ${results.errors.length}件`);
  if (results.errors.length) for (const e of results.errors) lines.push(`  - ${e}`);
  lines.push("");

  for (const [label, group] of Object.entries(groups)) {
    if (!group.length) continue;
    lines.push(`--- ${label}: 要確認案件 ---`);
    for (const c of group) {
      const cats = [...new Set(c.categories.map(x => `cat${x}`))].join(",");
      const last = c.lastDate ? c.lastDate.slice(0, 10) : "";
      lines.push(`  ${c.company} | ${c.classification} | ${c.detail} | 最終${last} | ${cats} | ${c.representativeSubject.slice(0, 50)}`);
    }
    lines.push("");
  }

  if (results.errors.length) {
    lines.push("--- エラー詳細 ---");
    for (const e of results.errors) lines.push(`  ${e}`);
  }

  return lines.join("\n");
}

if (isEntry(import.meta.url)) {
  run()
    .then(result => {
      const outDir = path.join(os.homedir(), ".claude", "satou-secretary");
      fs.mkdirSync(outDir, { recursive: true });
      const jsonPath = path.join(outDir, "inventory-2026-11-30.json");
      fs.writeFileSync(jsonPath, JSON.stringify(result, null, 2) + "\n");
      console.log(outputTable(result));
      if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));

      // Fail if specific companies not found
      if (result.verification.hashiraSupport !== "found") {
        console.error("警告: ハシラサポートが見つかりません。検索式を広げてください。");
        process.exitCode = 1;
      }
      if (result.verification.berryInc !== "found") {
        console.error("警告: 株式会社Berryが見つかりません。検索式を広げてください。");
        process.exitCode = 1;
      }
    })
    .catch(e => {
      console.error(`satou-case-inventory failed: ${e.message}`);
      process.exitCode = 1;
    });
}