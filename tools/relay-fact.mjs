#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

const DRIVE_ROOT = String.raw`G:\.shortcut-targets-by-id\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\gb-reports\relay-facts`;
const REQUIRED = [
  ['vendor', '相手先'],
  ['product', '商品/プラン名'],
  ['askedBy', '電話した人'],
  ['channel', '手段'],
  ['answeredAt', '日時'],
];

export function resolveRoot(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.RELAY_FACT_ROOT) return path.resolve(process.env.RELAY_FACT_ROOT);
  if (fs.existsSync(DRIVE_ROOT)) return DRIVE_ROOT;
  return path.join(os.homedir(), 'gb-reports', 'relay-facts');
}

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
}

function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(temporary, text, 'utf8');
  fs.renameSync(temporary, file);
}

function outboxDir(root) {
  return path.join(path.basename(root).toLowerCase() === 'relay-facts' ? path.dirname(root) : path.dirname(root), 'push-outbox');
}

function stamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}${get('month')}${get('day')}${get('hour')}${get('minute')}`;
}

function isoJst(date = new Date()) {
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return `${shifted.toISOString().slice(0, 19)}+09:00`;
}

function safeId(value) {
  return String(value || '').replace(/[^\p{L}\p{N}_.-]/gu, '-');
}

export function listFacts(root, caseId) {
  const base = caseId ? path.join(root, safeId(caseId)) : root;
  if (!fs.existsSync(base)) return [];
  const files = caseId
    ? fs.readdirSync(base).filter((name) => name.endsWith('.json')).map((name) => path.join(base, name))
    : fs.readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('_')).flatMap((entry) => {
      const dir = path.join(base, entry.name);
      return fs.readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => path.join(dir, name));
    });
  return files.flatMap((file) => {
    const fact = readJson(file);
    return fact && typeof fact === 'object' ? [{ ...fact, _file: file }] : [];
  });
}

function normalizeFact(input, caseId) {
  const fact = { ...input, caseId: String(caseId || input.caseId || '') };
  fact.id = String(fact.id || `${fact.caseId}-${crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 10)}`);
  for (const key of ['vendorAliases', 'relayPath', 'unknowns', 'keywords', 'missing']) {
    fact[key] = Array.isArray(fact[key]) ? fact[key].map(String) : [];
  }
  fact.items = fact.items && typeof fact.items === 'object' && !Array.isArray(fact.items) ? fact.items : {};
  fact.recordedAt ||= isoJst();
  fact.recordedBy ||= os.userInfo().username;
  fact.status ||= 'received';
  const missing = REQUIRED.filter(([key]) => !String(fact[key] || '').trim()).map(([, label]) => label);
  if (!Object.keys(fact.items).length) missing.push('回答項目');
  if (fact.status === 'received' && missing.length) fact.status = 'fragment';
  fact.missing = [...new Set([...(fact.status === 'fragment' ? fact.missing : []), ...missing])];
  return fact;
}

function writeComplementRequest(root, fact) {
  if (fact.status !== 'fragment' || !fact.askedBy || /^(金功勇|金さん)$/.test(fact.askedBy)) return null;
  const outbox = outboxDir(root);
  fs.mkdirSync(outbox, { recursive: true });
  const suffix = `-relay-${safeId(fact.id)}.md`;
  const existing = fs.readdirSync(outbox).find((name) => name.endsWith(suffix));
  if (existing) return path.join(outbox, existing);
  const file = path.join(outbox, `${stamp()}${suffix}`);
  const honorific = /さん$/.test(fact.askedBy) ? fact.askedBy : `${fact.askedBy.replace(/優奈$/, '')}さん`;
  const body = `${honorific}、${fact.subject || 'この件'}の${fact.channel || '確認'}結果を記録に残したいので、次の形で1回だけこのスレッドに書いてください：相手先／商品・プラン名（URLがあれば）／聞いた項目ごとの答え／分からなかった点／電話した日時。（受け取っている内容：${fact.quote || '断片のみ'}）\n`;
  atomicWrite(file, body);
  return file;
}

export function addFact({ root, caseId, fact }) {
  const normalized = normalizeFact(fact, caseId);
  if (!normalized.caseId) throw new Error('caseId は必須です');
  const file = path.join(root, safeId(normalized.caseId), `${safeId(normalized.id)}.json`);
  atomicWrite(file, `${JSON.stringify(normalized, null, 2)}\n`);
  const outbox = writeComplementRequest(root, normalized);
  return { path: file, status: normalized.status, missing: normalized.missing, outbox, fact: normalized };
}

export function requestFact({ root, caseId, vendor, askedBy, subject, items = [], deadline }) {
  const id = `${caseId}-${crypto.randomBytes(5).toString('hex')}`;
  const result = addFact({ root, caseId, fact: {
    id, subject, vendor, vendorAliases: [], product: '', askedBy, channel: '電話', answeredAt: '',
    relayPath: [], status: 'requested', items: {}, unknowns: items, verdict: 'open', mainline: false,
    quote: '', deadline, keywords: [], missing: [],
  } });
  const bullets = items.length ? items.map((item) => `- ${item}`).join('\n') : '- 確認してほしい項目';
  const block = `【結果の書き方】\n相手先／商品・プラン名（URLがあれば）／聞いた項目ごとの答え／分からなかった点／電話した日時\n【聞く項目】\n${bullets}`;
  return { ...result, block };
}

const PERSON_RE = /(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,12}(?:さん|様|氏)|佐藤優奈|早川[^\s、。]{0,8}|金功勇)/u;
const PERSON_RELAY_RE = new RegExp(`${PERSON_RE.source}(?:が|に|の)?[^\\n]{0,20}(?:電話|確認|問い合わせ|聞い)(?:した|して|たら|たところ|た)`, 'u');
const HEARSAY_RE = /とおっしゃって(い)?た|経由で確認/;
const RESULT_TERM_RE = /電話結果|確認結果/;
const RESULT_PREDICATE_RE = /行ける|いける|大丈夫|OK|できる|可能|間に合う|不可|無理|ダメ/i;
const WAIT_MENTION_RE = /(?:電話結果|確認結果)(?:は|を)[^\n]{0,20}(?:待|受け取|統合|未受領|まだ)/;
const INSTRUCTION_END_RE = /(?:ください|すること|こと。|してください。)\s*$/;
const MONEY_RE = /\d[\d,]*円|金額[:：]|\d[\d,]*\+送料/;
const DATE_RE = /\d{1,2}\/\d{1,2}|\d{1,2}日|納期|発送|着/;
const SPEC_RE = /\d+\s*[×x]\s*\d+|上質紙|\d+\s*k(?:g)?|角丸|PP/i;

function inferVendor(line, facts, relayIndex = -1) {
  const nearby = relayIndex < 0 ? line : line.slice(Math.max(0, relayIndex - 20), relayIndex + 20);
  for (const fact of facts) {
    for (const name of [fact.vendor, ...(fact.vendorAliases || [])].filter(Boolean)) if (nearby.toLowerCase().includes(name.toLowerCase())) return fact.vendor;
  }
  const known = ['プリントライ', 'アクセア', 'グラフィック', 'スプリント', 'プリントアース', 'トヨシコー'];
  const hit = known.find((name) => nearby.includes(name));
  if (hit) return hit;
  const explicit = nearby.match(/([\p{L}\p{N}ー・]+?)(?:社|印刷|さん)(?:へ|に)電話/u);
  return explicit?.[1] || '';
}

export function detectText({ text, caseId, facts = [] }) {
  const candidates = [];
  for (const [index, raw] of String(text).split(/\r?\n/).entries()) {
    const line = raw.trim();
    const labelledAnswer = /納期[:：].*(金額|価格)[:：].*(紙|用紙)[:：]/.test(line);
    const answerLabel = /(?:納期|金額|価格|用紙|紙|サイズ|数量|仕様)[:：]/.test(line);
    const personRelay = line.match(PERSON_RELAY_RE);
    const hearsay = line.match(HEARSAY_RE);
    const resultTerm = line.match(RESULT_TERM_RE);
    // 電話結果/確認結果の語だけでは人づての確認結果とみなさない（回答ラベルが付く行のみ）
    const relayMatch = personRelay || hearsay || (resultTerm && answerLabel ? resultTerm : null);
    const kinds = [MONEY_RE.test(line), DATE_RE.test(line), SPEC_RE.test(line)].filter(Boolean).length;
    const hasResult = RESULT_PREDICATE_RE.test(line) || kinds >= 2;
    if (!line || /[？?]\s*$/.test(line) || WAIT_MENTION_RE.test(line)) continue;
    if (!labelledAnswer && (!relayMatch || (resultTerm && !hasResult))) continue;
    const relayIndex = labelledAnswer ? -1 : relayMatch.index;
    const vendor = inferVendor(line, facts, relayIndex);
    if (INSTRUCTION_END_RE.test(line) && !(vendor && kinds >= 2)) continue;
    const missing = [];
    if (!vendor) missing.push('相手先');
    if (kinds < 2) missing.push('回答項目');
    candidates.push({
      line: index + 1,
      text: raw,
      status: vendor && kinds >= 2 && answerLabel && !/どちらの会社でしょうか/.test(line) ? 'received' : 'fragment',
      missing,
      vendor,
      id: `${caseId}-${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 10)}`,
    });
  }
  return candidates;
}

export function writeDetected({ root, caseId, candidates }) {
  return candidates.map((candidate) => addFact({ root, caseId, fact: {
    id: candidate.id, subject: '人づての確認結果', vendor: candidate.vendor, vendorAliases: [], product: '',
    askedBy: '', channel: '口頭', answeredAt: '', relayPath: [], status: candidate.status,
    items: candidate.status === 'received' ? { '検出した回答': candidate.text } : {}, unknowns: [],
    verdict: 'open', mainline: false, quote: candidate.text, keywords: [], missing: candidate.missing,
  } }));
}

function aliases(fact) { return [fact.vendor, ...(fact.vendorAliases || [])].filter(Boolean); }
function includesName(text, fact) { return aliases(fact).some((name) => text.toLowerCase().includes(name.toLowerCase())); }
function summary(fact) {
  if (fact.status === 'received') {
    const items = Object.entries(fact.items || {}).map(([key, value]) => `${key}: ${value}`).join('／');
    return `${items}${fact.unknowns?.length ? `。未確認: ${fact.unknowns.join('・')}` : ''}`;
  }
  return `${fact.quote || '断片'}。不足: ${(fact.missing || []).join('・')}`;
}

function lineNumberAt(text, offset) { return text.slice(0, offset).split(/\r?\n/).length; }
function issue(code, line, message, severity = 'error') { return { severity, code, line, message }; }

function factBlocks(text, facts) {
  const lines = text.split(/\r?\n/);
  return facts.map((fact) => {
    const start = lines.findIndex((line) => includesName(line, fact));
    if (start < 0) return { fact, start: -1, text: '' };
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i += 1) {
      if (facts.some((other) => other !== fact && includesName(lines[i], other))) { end = i; break; }
    }
    return { fact, start, text: lines.slice(start, end).join('\n') };
  });
}

export function lintText({ text, facts, asksText = '', top = 20, watch = false }) {
  const result = [];
  const lines = String(text).split(/\r?\n/);
  for (const { fact, start, text: block } of factBlocks(String(text), facts)) {
    const askedByPhone = fact.askedBy && new RegExp(`${escapeRegExp(fact.askedBy)}.{0,12}電話|電話.{0,12}${escapeRegExp(fact.askedBy)}`).test(String(text));
    const staleTarget = block || (askedByPhone ? String(text) : '');
    const marker = staleTarget.match(/未受領|未確認|結果待ち|待ち|未取得/);
    const namedUnknowns = (fact.unknowns || []).length > 0 && (fact.unknowns || []).every((word) => staleTarget.includes(word));
    if (['received', 'fragment'].includes(fact.status) && marker && !(marker[0] === '未確認' && namedUnknowns)) {
      const hit = marker;
      const base = start >= 0 ? start + 1 : 1;
      result.push(issue('STALE_UNRECEIVED', base + lineNumberAt(staleTarget, hit.index) - 1,
        `${fact.vendor || fact.askedBy}は${fact.status}済み（${summary(fact)}）。未受領と書かず、この内容と残りの未確認点を書く`));
    }
    if (fact.product && block && /(商品ページ|\d+\s*[×x]\s*\d+\s*mm)/i.test(block) && !block.includes(fact.product)) {
      const match = block.match(/商品ページ|\d+\s*[×x]\s*\d+\s*mm/i);
      result.push(issue('PRODUCT_MISMATCH', start + lineNumberAt(block, match.index),
        `電話で確認したのは${fact.product}。別商品の Web 情報で上書きしない`));
    }
  }
  const negativeRe = /(間に合う|対応できる|確約できる|成立する)(業者|会社|社)(は|が)?(いない|無い|ない|0社)|見つかっていない|0社/g;
  for (const match of String(text).matchAll(negativeRe)) {
    const line = lines[lineNumberAt(String(text), match.index) - 1] || '';
    const pending = facts.find((fact) => fact.status === 'requested' || fact.status === 'fragment' || ['positive', 'open'].includes(fact.verdict));
    if (pending && !(includesName(line, pending) && /除外|対象外|不可/.test(line))) {
      result.push(issue('PENDING_NEGATIVE', lineNumberAt(String(text), match.index),
        `${pending.vendor || pending.askedBy}の確認結果（${pending.status}）が残っている。全否定ではなく「${pending.vendor || pending.askedBy}の結果待ち／本線」と書く`));
    }
  }
  if (!watch) {
    const topText = lines.filter((line) => line.trim()).slice(0, top).join('\n');
    for (const fact of facts.filter((entry) => entry.mainline)) {
      const needed = [fact.vendor, '本線', ...(fact.unknowns || [])].filter(Boolean);
      if (!needed.every((word) => topText.includes(word))) {
        result.push(issue('MAINLINE_NOT_TOP', 1, `先頭${top}行に本線の${fact.vendor}と未確認点（${(fact.unknowns || []).join('・')}）をまとめる`));
      }
      if (asksText) {
        const askLines = String(asksText).split(/\r?\n/).filter((line) => /[？?]|は$|どうなって/.test(line));
        const askedByNames = [fact.askedBy, fact.askedBy?.slice(0, 2)].filter(Boolean);
        const count = askLines.filter((line) => includesName(line, fact) || (askedByNames.some((name) => line.includes(name)) && line.includes('電話'))).length;
        if (count && !includesName(topText, fact)) {
          result.push(issue('REPEAT_ASK', 1, `${fact.vendor}または${fact.askedBy}の電話について${count}回質問されている。次の報告の先頭に置く`, count >= 2 ? 'error' : 'warn'));
        }
      }
    }
  }
  return result;
}

function escapeRegExp(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

export function formatIssues(issues) {
  return issues.map((entry) => `[${entry.severity.toUpperCase()}] ${entry.code} 行${entry.line}: ${entry.message}`).join('\n');
}

function factTime(fact) { return Date.parse(fact.answeredAt || fact.recordedAt || 0) || 0; }
export function selectCardFact(facts) {
  return [...facts].sort((a, b) => Number(b.mainline) - Number(a.mainline) || factTime(b) - factTime(a))
    .find((fact) => fact.mainline || ['received', 'fragment'].includes(fact.status));
}

function displayAnsweredAt(value) {
  const match = String(value || '').match(/-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return match ? `${Number(match[1])}/${Number(match[2])} ${match[3]}:${match[4]}` : '日時不明';
}

export function cardForFact(fact) {
  if (!fact) return '';
  const items = Object.entries(fact.items || {}).map(([key, value]) => `- 確認済み: ${key}: ${value}`).join('\n') || '- 確認済み: なし';
  const deadline = fact.deadline ? ` → 次の一手と期限: ${fact.deadline}` : '';
  return `【本線】${fact.vendor || '相手先不明'}「${fact.product || '商品・プラン不明'}」（${fact.askedBy || '確認者不明'}が${displayAnsweredAt(fact.answeredAt)}に${fact.channel || '不明'}で確認／伝わった経路: ${(fact.relayPath || []).join('→') || '不明'}）\n${items}\n- 未確認: ${(fact.unknowns || []).join('・') || 'なし'}${deadline}\n- 原文: ${fact.quote || 'なし'}`;
}

export function injectForText({ text, facts }) {
  const matchedCases = new Set(facts.filter((fact) => [fact.caseId, fact.vendor, ...(fact.vendorAliases || []), fact.subject, ...(fact.keywords || [])]
    .filter(Boolean).some((word) => String(text).toLowerCase().includes(String(word).toLowerCase()))).map((fact) => fact.caseId));
  return [...matchedCases].map((caseId) => cardForFact(selectCardFact(facts.filter((fact) => fact.caseId === caseId)))).filter(Boolean).join('\n\n');
}

function reportFiles(directories, hours, now) {
  const cutoff = now.getTime() - hours * 60 * 60 * 1000;
  const found = [];
  for (const dir of directories) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && /^summary-.*\.md$/i.test(entry.name)) found.push(path.join(dir, entry.name));
      if (entry.isDirectory() && /^order-/i.test(entry.name)) {
        const report = path.join(dir, entry.name, 'REPORT.md');
        if (fs.existsSync(report)) found.push(report);
      }
    }
  }
  return found.filter((file) => fs.statSync(file).mtimeMs >= cutoff);
}

function relevantSections(text, fact) {
  const chunks = String(text).split(/(?=^##\s+)/m);
  return chunks.flatMap((chunk) => {
    const heading = chunk.match(/^##\s+([^\r\n]+)/m)?.[1] || '(先頭)';
    const relevant = [fact.caseId, fact.vendor, fact.subject].filter(Boolean).some((word) => chunk.includes(word));
    return relevant ? [{ heading, text: chunk }] : [];
  });
}

/**
 * Extract a date from a heading line using the first matching pattern:
 * - YYYYMMDD-HHMM  (指示ID形式)
 * - YYYY-MM-DD HH:MM
 * - YYYY-MM-DD
 * - MM/DD HH:MM
 * Returns a Date object (JST) or null.
 */
function headingDate(heading, now = new Date()) {
  const jstYear = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', year: 'numeric' }).format(now));
  const patterns = [
    { re: /\b(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\b/, parse: (m) => new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) },
    { re: /\b(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})\b/, parse: (m) => new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) },
    { re: /\b(\d{4})-(\d{2})-(\d{2})\b/, parse: (m) => new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00+09:00`) },
    { re: /\b(\d{2})\/(\d{2})[T ](\d{2}):(\d{2})\b/, parse: (m) => {
      const d = new Date(`${jstYear}-${m[1]}-${m[2]}T${m[3]}:${m[4]}:00+09:00`);
      if (d.getTime() - now.getTime() > 7 * 24 * 60 * 60 * 1000) d.setUTCFullYear(jstYear - 1);
      return d;
    } },
  ];
  const found = patterns.flatMap(({ re, parse }) => {
    const match = heading.match(re);
    if (!match) return [];
    const date = parse(match);
    return Number.isNaN(date.getTime()) ? [] : [{ index: match.index, date }];
  });
  found.sort((a, b) => a.index - b.index);
  return found[0]?.date ?? null;
}

function contentHash(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function watchFacts({ root, reports, hours = 48, now = new Date() }) {
  const facts = listFacts(root);
  const seenFile = path.join(root, '_lint', 'seen.json');
  const seen = readJson(seenFile, {});
  const day = stamp(now).slice(0, 8);
  const logFile = path.join(root, '_lint', `${day}.md`);
  const notices = [];
  for (const file of reportFiles(reports, hours, now)) {
    const text = fs.readFileSync(file, 'utf8');
    const chunks = String(text).split(/(?=^##\s+)/m);
    for (const chunk of chunks) {
      if (!chunk.trim()) continue;
      const heading = chunk.match(/^##\s+([^\r\n]+)/m)?.[1] || '(先頭)';
      const hDate = headingDate(heading, now);
      let sectionVersion = '';
      if (hDate) {
        const ageHours = (now.getTime() - hDate.getTime()) / (60 * 60 * 1000);
        if (ageHours < 0 || ageHours > hours) continue;
      } else {
        const hHash = contentHash(chunk);
        sectionVersion = `\t${hHash}`;
        const seenKey = `${path.resolve(file)}\t${heading}`;
        const prev = seen[`_hash_${seenKey}`];
        if (!prev) {
          seen[`_hash_${seenKey}`] = hHash;
          continue;
        }
        if (prev === hHash) continue;
        seen[`_hash_${seenKey}`] = hHash;
      }
      for (const fact of facts) {
        const relevant = [fact.caseId, fact.vendor, fact.subject].filter(Boolean).some((word) => chunk.includes(word));
        if (!relevant) continue;
        for (const item of lintText({ text: chunk, facts: [fact], watch: true })) {
          const key = `${path.resolve(file)}\t${heading}${sectionVersion}\t${item.code}`;
          if (seen[key]) continue;
          seen[key] = isoJst(now);
          const description = `${path.basename(file)}の${heading}で${item.code}：${item.message}`;
          fs.mkdirSync(path.dirname(logFile), { recursive: true });
          fs.appendFileSync(logFile, `- ${isoJst(now)} ${description}\n`, 'utf8');
          const notice = path.join(outboxDir(root), `${stamp(now)}-relay-lint-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 10)}.md`);
          atomicWrite(notice, `${description}\n`);
          notices.push(notice);
        }
      }
    }
  }
  atomicWrite(seenFile, `${JSON.stringify(seen, null, 2)}\n`);
  return { notices, logFile, seenFile };
}

function option(args, name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}
function options(args, name) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) if (args[i] === name && args[i + 1]) values.push(args[i + 1]);
  return values;
}

async function readStdin() {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

export async function main(args = process.argv.slice(2)) {
  const command = args[0];
  const root = resolveRoot(option(args, '--root'));
  const caseId = option(args, '--case');
  if (command === 'add') {
    const source = option(args, '--json');
    const text = source === '-' ? await readStdin() : fs.readFileSync(source, 'utf8');
    const result = addFact({ root, caseId, fact: JSON.parse(text.replace(/^\uFEFF/, '')) });
    console.log(JSON.stringify({ path: result.path, status: result.status, missing: result.missing }));
    return 0;
  }
  if (command === 'request') {
    const result = requestFact({ root, caseId, vendor: option(args, '--vendor'), askedBy: option(args, '--asked-by'), subject: option(args, '--subject'), items: String(option(args, '--items', '')).split(',').filter(Boolean), deadline: option(args, '--deadline') });
    console.log(result.block);
    return 0;
  }
  if (command === 'detect') {
    const facts = listFacts(root, caseId);
    const candidates = options(args, '--in').flatMap((file) => detectText({ text: fs.readFileSync(file, 'utf8'), caseId, facts }));
    if (args.includes('--write')) writeDetected({ root, caseId, candidates });
    console.log(JSON.stringify(candidates, null, 2));
    return 0;
  }
  if (command === 'lint') {
    const issues = lintText({ text: fs.readFileSync(option(args, '--report'), 'utf8'), facts: listFacts(root, caseId), asksText: option(args, '--asks') ? fs.readFileSync(option(args, '--asks'), 'utf8') : '', top: Number(option(args, '--top', 20)) });
    console.log(args.includes('--json') ? JSON.stringify(issues, null, 2) : formatIssues(issues));
    return issues.some((entry) => entry.severity === 'error') ? 1 : 0;
  }
  if (command === 'card') {
    console.log(cardForFact(selectCardFact(listFacts(root, caseId))));
    return 0;
  }
  if (command === 'inject') {
    console.log(injectForText({ text: fs.readFileSync(option(args, '--text'), 'utf8'), facts: listFacts(root) }));
    return 0;
  }
  if (command === 'watch') {
    const nowArg = option(args, '--now');
    watchFacts({ root, reports: options(args, '--reports'), hours: Number(option(args, '--hours', 48)), now: nowArg ? new Date(nowArg) : new Date() });
    return 0;
  }
  throw new Error('subcommand は add / request / detect / lint / card / inject / watch のいずれかです');
}

if (isEntry(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }).catch((error) => { console.error(error.message); process.exitCode = 2; });
}
