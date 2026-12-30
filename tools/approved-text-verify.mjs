#!/usr/bin/env node
/**
 * 承認版文面の照合専用（送信機能・ネットワークアクセスなし）。
 * 送信前に必ず verify を通す。どの版か判断できないとき（collect の最新が
 * exact でない）は、止めずに金さんへ「はい・いいえ（その他付き）」で聞く。
 *
 * weigh: 軽微な齟齬は不送信の損害と比較衡量して止めない（K-061）。
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import process from 'node:process';

const allowedExtensions = new Set(['.txt', '.md', '.log', '.json']);
const MAX_SIZE = 1024 * 1024;
const MAX_FILES = 5000;
const beginMarker = '-----BEGIN-SEND-TEXT-----';
const endMarker = '-----END-SEND-TEXT-----';

function lf(text) { return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n'); }
function digest(text) { return createHash('sha256').update(lf(text), 'utf8').digest('hex').slice(0, 12); }
function normalized(text) { return lf(text).replace(/[\s\u3000]+/gu, ''); }
function argsOf(argv) {
  const [command, ...rest] = argv;
  const args = {};
  for (let i = 0; i < rest.length; i++) {
    const item = rest[i];
    if (!item.startsWith('--')) throw new Error(`不明な引数: ${item}`);
    const key = item.slice(2);
    if (key === 'json') args[key] = true;
    else if (i + 1 >= rest.length || rest[i + 1].startsWith('--')) throw new Error(`値が必要です: ${item}`);
    else args[key] = rest[++i];
  }
  return { command, args };
}
function requireArgs(args, names) {
  for (const name of names) if (!args[name]) throw new Error(`--${name} が必要です`);
}
async function read(file) { return fs.readFile(file, 'utf8'); }
function kind(candidate, send) {
  if (lf(candidate) === lf(send)) return 'exact';
  return normalized(candidate) === normalized(send) ? 'normalized' : 'different';
}
function firstDifference(a, b) {
  const aa = [...a]; const bb = [...b];
  let i = 0;
  while (i < aa.length && i < bb.length && aa[i] === bb[i]) i++;
  return i + 1;
}
function diffText(approved, send) {
  const a = lf(approved).split('\n'); const b = lf(send).split('\n');
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    const pos = firstDifference(a[i] ?? '', b[i] ?? '');
    out.push(`行${i + 1} 文字${pos}`);
    out.push(`- 承認版: ${a[i] ?? '<行なし>'}`);
    out.push(`+ 送る文面: ${b[i] ?? '<行なし>'}`);
  }
  return out.join('\n');
}
async function walk(dirs, since) {
  const found = []; let examined = 0;
  async function visit(dir) {
    if (examined >= MAX_FILES) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (examined >= MAX_FILES) return;
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = path.resolve(dir, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile() && allowedExtensions.has(path.extname(entry.name).toLowerCase())) {
        examined++;
        const stat = await fs.stat(full);
        if (stat.size <= MAX_SIZE && (!since || stat.mtimeMs >= since)) found.push({ path: full, stat });
      }
    }
  }
  for (const dir of dirs) await visit(path.resolve(dir));
  return found;
}
async function collect(args) {
  requireArgs(args, ['send', 'dirs']);
  const send = await read(args.send);
  const nonempty = lf(send).split('\n').filter(line => line.trim() !== '');
  if (!nonempty.length) throw new Error('送る文面に非空行がありません');
  const since = args.since ? Date.parse(args.since) : undefined;
  if (args.since && Number.isNaN(since)) throw new Error('--since は有効な ISO 日時にしてください');
  const files = await walk(args.dirs.split(',').map(x => x.trim()).filter(Boolean), since);
  const candidates = [];
  for (const file of files) {
    const text = await read(file.path);
    if (text.includes(nonempty[0]) && text.includes(nonempty.at(-1))) {
      candidates.push({ path: file.path, updatedAt: file.stat.mtime.toISOString(), sha256: digest(text), match: kind(text, send), mtimeMs: file.stat.mtimeMs });
    }
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path));
  const output = candidates.map(({ mtimeMs, ...x }) => x);
  if (args.json) console.log(JSON.stringify(output, null, 2));
  else for (const x of output) console.log(`${x.match}\t${x.updatedAt}\t${x.sha256}\t${x.path}`);
  if (!candidates.length || candidates[0].match !== 'exact') process.exitCode = 2;
}
async function verify(args) {
  requireArgs(args, ['send', 'approved']);
  if (args['approved-time'] && Number.isNaN(Date.parse(args['approved-time']))) throw new Error('--approved-time は有効な ISO 日時にしてください');
  const [send, approved] = await Promise.all([read(args.send), read(args.approved)]);
  if (lf(send) === lf(approved)) console.log(`一致 sha256=${digest(approved)}`);
  else { console.error(diffText(approved, send)); process.exitCode = 2; }
}
async function stamp(args) {
  requireArgs(args, ['text', 'approved-at', 'approved-by']);
  const text = lf(await read(args.text));
  console.log(`[APPROVED-VERSION: ${args['approved-at']} by ${args['approved-by']} sha256=${digest(text)}]`);
  console.log(beginMarker);
  process.stdout.write(text);
  if (!text.endsWith('\n')) process.stdout.write('\n');
  console.log(endMarker);
}
async function checkStamp(args) {
  requireArgs(args, ['file']);
  const text = lf(await read(args.file));
  const stampMatch = text.match(/^\[APPROVED-VERSION:\s*(.+?)\s+by\s+(.+?)\s+sha256=([0-9a-f]{12})\]$/m);
  const begin = text.indexOf(beginMarker); const end = text.indexOf(endMarker, begin + beginMarker.length);
  if (!stampMatch || !stampMatch[1].trim() || begin < 0 || end < 0 || end < begin) {
    console.error('不一致: 有効なスタンプ・承認時刻・本文ブロックがありません'); process.exitCode = 2; return;
  }
  let body = text.slice(begin + beginMarker.length, end);
  if (body.startsWith('\n')) body = body.slice(1);
  if (body.endsWith('\n')) body = body.slice(0, -1);
  const actual = digest(body);
  if (actual !== stampMatch[3]) { console.error(`不一致: stamp=${stampMatch[3]} body=${actual}`); process.exitCode = 2; }
  else console.log(`一致 sha256=${actual}`);
}

// ── weigh 用の純関数（export してテスト可能） ──

/**
 * 文字列から「数値（カンマ・全角可）」を取り出す。空配列のときは undefined。
 */
function extractNumbers(text) {
  if (!text) return undefined;
  const amounts = [];
  // パターン1: \d+(?:,\d{3})*(?:\.\d+)?\s*(?:円|万円|千円)  または全角数字
  const pattern1 = /[\d，０-９]+(?:[、,．.]?[\d０-９]+)*\s*(?:円|万円|千円)/g;
  let m;
  while ((m = pattern1.exec(text)) !== null) amounts.push(m[0].trim());
  // パターン2: [¥￥]\s*[\d,]+
  const pattern2 = /[¥￥]\s*[\d,]+/g;
  while ((m = pattern2.exec(text)) !== null) amounts.push(m[0].trim());
  return amounts.length ? amounts : undefined;
}

function normalizeAmount(s) {
  let t = s.replace(/[¥￥]/g, '').replace(/[\s,，]/g, '').replace(/０/g, '0').replace(/１/g, '1')
    .replace(/２/g, '2').replace(/３/g, '3').replace(/４/g, '4').replace(/５/g, '5')
    .replace(/６/g, '6').replace(/７/g, '7').replace(/８/g, '8').replace(/９/g, '9');
  const multi = t.includes('万円') ? 10000 : t.includes('千円') ? 1000 : 1;
  t = t.replace(/[万千]円/g, '').replace(/円/g, '');
  const v = parseInt(t, 10);
  return isNaN(v) ? t : String(v * multi);
}

function normalizeDate(s) {
  // YYYY年M月D日 → YYYY-M-D
  let d = s.replace(/(\d{4})年(\d{1,2})月(\d{1,2})日/, '$1-$2-$3');
  // M月D日 → YYYY-M-D (year unspecified → zero-prefix is fine)
  d = d.replace(/^(\d{1,2})月(\d{1,2})日$/, '????-$1-$2');
  // YYYY/M/D → YYYY-M-D
  d = d.replace(/(\d{4})\/(\d{1,2})\/(\d{1,2})/, '$1-$2-$3');
  // YYYY-M-D はそのまま
  // M/D
  d = d.replace(/^(\d{1,2})\/(\d{1,2})$/, '????-$1-$2');
  // M-D (minus)
  d = d.replace(/^(\d{1,2})-(\d{1,2})$/, '????-$1-$2');
  // 曜日除去
  d = d.replace(/[（(][日月火水木金土][）)]/g, '');
  return d;
}

function normalizeTime(s) {
  let t = s.replace(/[：]/g, ':');
  // H時MM分 → HH:MM
  t = t.replace(/(\d{1,2})時(\d{1,2})分/, (_, h, m) => `${h.padStart(2, '0')}:${m}`);
  // H時 → HH:00
  t = t.replace(/(\d{1,2})時(?!\d)/, (_, h) => `${h.padStart(2, '0')}:00`);
  // H:MM
  t = t.replace(/(\d{1,2}):(\d{2})/, (_, h, m) => `${h.padStart(2, '0')}:${m}`);
  return t;
}

/**
 * 本文から電話番号（0\d{1,4}-\d{1,4}-\d{3,4}）を抽出。
 */
function extractPhones(text) {
  if (!text) return undefined;
  const re = /0\d{1,4}-\d{1,4}-\d{3,4}/g;
  const results = [];
  let m;
  while ((m = re.exec(text)) !== null) results.push(m[0]);
  return results.length ? results : undefined;
}

/**
 * 本文からメールアドレスを抽出。
 */
function extractAddresses(text) {
  if (!text) return undefined;
  const re = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const results = [];
  let m;
  while ((m = re.exec(text)) !== null) results.push(m[0]);
  return results.length ? results : undefined;
}

/**
 * 日付パターン（YYYY年M月D日、YYYY/M/D、YYYY-M-D、M月D日、M/D、M-D）
 * 前後が数字でないことを確認。
 */
function extractDates(text) {
  if (!text) return undefined;
  const re = /(?<!\d)((?:\d{4})?年?\d{1,2}月\d{1,2}日|(?:\d{4})?\d{1,2}\/\d{1,2}|(?:\d{4})?\d{1,2}-\d{1,2})(?!\d)/g;
  const results = [];
  let m;
  while ((m = re.exec(text)) !== null) results.push(m[0]);
  return results.length ? results : undefined;
}

/**
 * 時刻パターン（H:MM、H：MM、H時MM分、H時）
 * 前後が数字でないことを確認。
 */
function extractTimes(text) {
  if (!text) return undefined;
  const re = /(?<!\d)((?:\d{1,2}時(?:\d{1,2}分)?|\d{1,2}[：:]\d{2}))(?!\d)/g;
  const results = [];
  let m;
  while ((m = re.exec(text)) !== null) results.push(m[0]);
  return results.length ? results : undefined;
}

/**
 * 多重集合（Multiset）比較用: 正規化した値の配列 → ソート済み配列として比較。
 * 実質トークンは個数込み（多重集合）で一致する必要がある。
 */
function multiset(arr) { return [...arr].sort(); }
function multisetsEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * LCS（行単位）対応を計算。戻り値: { approvedLines, sendLines, pairs }
 * pairs: { aIdx, bIdx, status: 'same'|'changed'|'added'|'removed' }[]
 */
function lcsAlign(aLines, bLines) {
  const m = aLines.length, n = bLines.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = aLines[i - 1] === bLines[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const pairs = [];
  let i = m, j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && aLines[i - 1] === bLines[j - 1]) {
      pairs.push({ aIdx: i - 1, bIdx: j - 1, status: 'same' });
      i--; j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      pairs.push({ aIdx: undefined, bIdx: j - 1, status: 'added' });
      j--;
    } else {
      pairs.push({ aIdx: i - 1, bIdx: undefined, status: 'removed' });
      i--;
    }
  }
  pairs.reverse();
  return pairs;
}

/**
 * LCS の pairs を走査し、「same」で区切られた連続区間ごとに、removed の並びと
 * added の並びを先頭から順に組にして status:'changed'（aIdx・bIdx 両方あり）にする。
 * 余った側は removed / added のまま維持する。
 * これにより lcsAlign が別々の組にした removed/added を「書き換わった行」として再対応付ける。
 */
function pairChanges(pairs) {
  const result = [];
  let i = 0;
  while (i < pairs.length) {
    if (pairs[i].status === 'same') {
      result.push(pairs[i]);
      i++;
      continue;
    }
    // 連続する非 same 区間を収集
    const segment = [];
    while (i < pairs.length && pairs[i].status !== 'same') {
      segment.push(pairs[i]);
      i++;
    }
    // removed 行と added 行をそれぞれ抽出
    const removed = segment.filter(p => p.status === 'removed');
    const added = segment.filter(p => p.status === 'added');
    // 先頭から順に組にする
    const n = Math.min(removed.length, added.length);
    for (let k = 0; k < n; k++) {
      result.push({ aIdx: removed[k].aIdx, bIdx: added[k].bIdx, status: 'changed' });
    }
    // 余った removed
    for (let k = n; k < removed.length; k++) {
      result.push({ aIdx: removed[k].aIdx, bIdx: undefined, status: 'removed' });
    }
    // 余った added
    for (let k = n; k < added.length; k++) {
      result.push({ aIdx: undefined, bIdx: added[k].bIdx, status: 'added' });
    }
  }
  return result;
}

/**
 * 表記正規化（NFKC → 曜日括弧除去 → 日付正規化 → 時刻正規化 → 空白除去 → 記号除去）。
 * 日付・時刻の正規化を先に行ってから記号を消すことで、「12/17」のスラッシュや
 * 「18:00」のコロンが日付・時刻パターンとして認識されることを保証する。
 */
function notationNormalize(text) {
  let t = text.normalize('NFKC');
  // 曜日括弧除去（日付正規化より先）
  t = t.replace(/[（(][日月火水木金土][）)]/g, '');
  // 日付正規化
  // 注: 末尾に (?!\d) を付けないのは「12月17日18:00」のように日付直後に時刻が続く
  // ケースでも正規化できるようにするため。記号除去が最後に行われるため安心。
  const dateRe = /(?<!\d)((?:\d{4})?年?\d{1,2}月\d{1,2}日|(?:\d{4})?\d{1,2}\/\d{1,2}|(?:\d{4})?\d{1,2}-\d{1,2})/g;
  t = t.replace(dateRe, normalizeDate);
  // 時刻正規化
  const timeRe = /(?<!\d)((?:\d{1,2}時(?:\d{1,2}分)?|\d{1,2}[：:]\d{2}))(?!\d)/g;
  t = t.replace(timeRe, normalizeTime);
  // 全空白除去（全角スペース含む）
  t = t.replace(/[\s\u3000]+/gu, '');
  // 特定記号除去（最後に行う）
  t = t.replace(/[、。，．・：:；;！!？?「」『』（）()【】［］<>〈〉《》―ー－\-〜~／\/※＊*]/g, '');
  return t;
}

/**
 * 差分を分類する純関数。
 * @returns {{ substantive: Array, wording: Array, minor: Array }}
 */
export function classifyDifferences({ approvedBody, sendBody, approvedSubject, sendSubject, approvedTo, sendTo }) {
  const substantive = [];
  const wording = [];
  const minor = [];

  // 1. 宛先
  if (approvedTo !== undefined && sendTo !== undefined) {
    const normalizeTo = (str) => {
      if (!str) return new Set();
      return new Set(str.split(',').map(s => {
        let t = s.trim().toLowerCase();
        // 名前 <addr> → addr
        const m = t.match(/<([^>]+)>/);
        return m ? m[1].trim() : t;
      }));
    };
    const aSet = normalizeTo(approvedTo);
    const sSet = normalizeTo(sendTo);
    if (aSet.size !== sSet.size || ![...aSet].every(x => sSet.has(x))) {
      substantive.push({ field: 'to', kind: 'to', approved: approvedTo, send: sendTo });
    }
  }

  // 補助: 指定テキストから実質トークンを抽出・正規化
  function substantiveTokens(text) {
    const tokens = [];
    const amountStrs = extractNumbers(text) || [];
    for (const as of amountStrs) tokens.push({ type: 'amount', value: normalizeAmount(as) });
    const dateStrs = extractDates(text) || [];
    for (const ds of dateStrs) tokens.push({ type: 'date', value: normalizeDate(ds) });
    const timeStrs = extractTimes(text) || [];
    for (const ts of timeStrs) tokens.push({ type: 'time', value: normalizeTime(ts) });
    const addrStrs = extractAddresses(text) || [];
    for (const a of addrStrs) tokens.push({ type: 'address', value: a.toLowerCase() });
    const phoneStrs = extractPhones(text) || [];
    for (const p of phoneStrs) tokens.push({ type: 'phone', value: p });
    return tokens;
  }

  // 2. 実質トークン比較（本文）
  const aBodyTokens = substantiveTokens(approvedBody || '');
  const sBodyTokens = substantiveTokens(sendBody || '');
  const bodyTokenKey = (t) => `${t.type}:${t.value}`;
  const aBodyKeys = multiset(aBodyTokens.map(bodyTokenKey));
  const sBodyKeys = multiset(sBodyTokens.map(bodyTokenKey));
  if (!multisetsEqual(aBodyKeys, sBodyKeys)) {
    // どの種類が違うかを特定して substantive に追加
    const aByType = {};
    for (const t of aBodyTokens) { if (!aByType[t.type]) aByType[t.type] = []; aByType[t.type].push(t.value); }
    const sByType = {};
    for (const t of sBodyTokens) { if (!sByType[t.type]) sByType[t.type] = []; sByType[t.type].push(t.value); }
    for (const type of ['amount', 'date', 'time', 'address', 'phone']) {
      const aVals = multiset(aByType[type] || []);
      const sVals = multiset(sByType[type] || []);
      if (!multisetsEqual(aVals, sVals)) {
        substantive.push({ field: 'body', kind: type, approved: (aByType[type] || []).join(', '), send: (sByType[type] || []).join(', ') });
      }
    }
  }

  // 2. 実質トークン比較（件名）
  const aSubjTokens = substantiveTokens(approvedSubject || '');
  const sSubjTokens = substantiveTokens(sendSubject || '');
  const aSubjKeys = multiset(aSubjTokens.map(bodyTokenKey));
  const sSubjKeys = multiset(sSubjTokens.map(bodyTokenKey));
  if (!multisetsEqual(aSubjKeys, sSubjKeys)) {
    const aByType = {}; for (const t of aSubjTokens) { if (!aByType[t.type]) aByType[t.type] = []; aByType[t.type].push(t.value); }
    const sByType = {}; for (const t of sSubjTokens) { if (!sByType[t.type]) sByType[t.type] = []; sByType[t.type].push(t.value); }
    for (const type of ['amount', 'date', 'time', 'address', 'phone']) {
      const aVals = multiset(aByType[type] || []);
      const sVals = multiset(sByType[type] || []);
      if (!multisetsEqual(aVals, sVals)) {
        substantive.push({ field: 'subject', kind: type, approved: (aByType[type] || []).join(', '), send: (sByType[type] || []).join(', ') });
      }
    }
  }

  // 3. 表記だけの違い（minor notation）と wording を1回の LCS 走査で判定
  if (approvedBody !== undefined && sendBody !== undefined) {
    const aLines = lf(approvedBody).split('\n');
    const bLines = lf(sendBody).split('\n');
    const rawPairs = lcsAlign(aLines, bLines);
    const pairs = pairChanges(rawPairs);
    for (const p of pairs) {
      if (p.status === 'same') continue;
      const aLine = p.aIdx !== undefined ? aLines[p.aIdx] : '';
      const bLine = p.bIdx !== undefined ? bLines[p.bIdx] : '';
      if (aLine && bLine && notationNormalize(aLine) === notationNormalize(bLine)) {
        minor.push({ field: 'body', kind: 'notation', approved: aLine, send: bLine });
      } else {
        wording.push({
          field: 'body', kind: 'wording',
          approved: aLine,
          send: bLine,
          status: p.status,
        });
      }
    }
  }

  // 4. 件名表記（実質トークンが一致→ minor subject）
  if (approvedSubject !== undefined && sendSubject !== undefined) {
    const aSubjKeys2 = multiset(substantiveTokens(approvedSubject).map(bodyTokenKey));
    const sSubjKeys2 = multiset(substantiveTokens(sendSubject).map(bodyTokenKey));
    if (multisetsEqual(aSubjKeys2, sSubjKeys2)) {
      if (lf(approvedSubject) !== lf(sendSubject)) {
        minor.push({ field: 'subject', kind: 'subject', approved: approvedSubject, send: sendSubject });
      }
    }
  }

  return { substantive, wording, minor };
}

/**
 * weigh の判断を行う純関数。
 * @returns {{ decision: 'send'|'stop', reason: string, hoursToEvent: number, notSendDamage: string, diffDamage: string }}
 */
export function weighDecision({ classes, eventAt, now = new Date().toISOString(), impact }) {
  const eventTime = new Date(eventAt).getTime();
  const nowTime = new Date(now).getTime();
  const hoursToEvent = Math.round((eventTime - nowTime) / (1000 * 60 * 60) * 10) / 10;

  if (classes.substantive.length > 0) {
    const details = classes.substantive.map(s => `${s.field}:${s.kind}（承認「${s.approved}」→送る「${s.send}」）`).join('; ');
    return {
      decision: 'stop',
      reason: `金額・宛先・日時の実質的な違い: ${details}`,
      hoursToEvent,
      notSendDamage: computeNotSendDamage(hoursToEvent, impact),
      diffDamage: '実質（誤送信の損害大）',
    };
  }

  if (classes.wording.length > 0) {
    return {
      decision: 'stop',
      reason: '文言の違いがあるため、送る文面の全文承認を取り直す',
      hoursToEvent,
      notSendDamage: computeNotSendDamage(hoursToEvent, impact),
      diffDamage: '文言（内容が変わる可能性）',
    };
  }

  // minor だけ（または差分なし）
  const count = classes.minor.length;
  const notSendDamage = computeNotSendDamage(hoursToEvent, impact);
  return {
    decision: 'send',
    reason: `齟齬は表記のみ（${count}件）。不送信の損害（${notSendDamage}）が齟齬の損害（軽微）を上回るため止めない（K-061）`,
    hoursToEvent,
    notSendDamage,
    diffDamage: '軽微（表記のみ・誤解の余地なし）',
  };
}

function computeNotSendDamage(hoursToEvent, impact) {
  let base;
  if (hoursToEvent <= 0) base = '本番を過ぎた（送らないと連絡そのものが成立しない）';
  else if (hoursToEvent <= 48) base = `大（本番まで${hoursToEvent}時間。相手が確定を受け取れず、手配・出欠が崩れる）`;
  else base = `中（本番まで${hoursToEvent}時間。再承認の往復で連絡が遅れる）`;
  if (impact) base += `／相手が受け取れない情報: ${impact}`;
  return base;
}

/**
 * 既定の JSONL ログディレクトリパス。
 */
function defaultLogDir() {
  const fromEnv = process.env.SEND_LEDGER_HOME || (process.env.ORGIAST_HOME ? path.join(process.env.ORGIAST_HOME, '.claude', 'send-ledger') : null);
  return fromEnv || path.join(os.homedir(), '.claude', 'send-ledger');
}

async function weigh(args) {
  requireArgs(args, ['send', 'approved', 'event-at']);

  if (Number.isNaN(Date.parse(args['event-at']))) throw new Error('--event-at は有効な ISO 日時にしてください');
  if (args.now && Number.isNaN(Date.parse(args.now))) throw new Error('--now は有効な ISO 日時にしてください');

  const [sendText, approvedText] = await Promise.all([read(args.send), read(args.approved)]);

  const classes = classifyDifferences({
    approvedBody: approvedText,
    sendBody: sendText,
    approvedSubject: args['approved-subject'],
    sendSubject: args['send-subject'],
    approvedTo: args['approved-to'],
    sendTo: args['send-to'],
  });

  const decision = weighDecision({
    classes,
    eventAt: args['event-at'],
    now: args.now || new Date().toISOString(),
    impact: args.impact,
  });

  // 記録用データ
  const entry = {
    recordedAt: new Date().toISOString(),
    decision: decision.decision,
    reason: decision.reason,
    hoursToEvent: decision.hoursToEvent,
    eventAt: args['event-at'],
    notSendDamage: decision.notSendDamage,
    diffDamage: decision.diffDamage,
    impact: args.impact || null,
    sendSha256: digest(sendText),
    approvedSha256: digest(approvedText),
    substantive: classes.substantive,
    wording: classes.wording,
    minor: classes.minor,
    sendFile: path.resolve(args.send),
    approvedFile: path.resolve(args.approved),
  };

  // ログ出力
  const logPath = args.log || path.join(defaultLogDir(), 'weigh-log.jsonl');
  const logDir = path.dirname(logPath);
  await fs.mkdir(logDir, { recursive: true });
  await fs.appendFile(logPath, JSON.stringify(entry) + '\n', 'utf8');

  if (args.json) {
    console.log(JSON.stringify(entry, null, 2));
  } else {
    console.log(`判断: ${decision.decision === 'send' ? '送る' : '止める'}`);
    console.log(`理由: ${decision.reason}`);
    console.log(`本番まで: ${decision.hoursToEvent}時間`);
    console.log(`不送信の損害: ${decision.notSendDamage}`);
    console.log(`齟齬の損害: ${decision.diffDamage}`);
    if (classes.substantive.length > 0) {
      console.log(`差分（実質）: ${classes.substantive.map(s => `${s.field}:${s.kind}（承認「${s.approved}」→送る「${s.send}」）`).join('; ')}`);
    }
    if (classes.wording.length > 0) {
      console.log(`差分（文言）: ${classes.wording.length}件`);
    }
    if (classes.minor.length > 0) {
      console.log(`差分（軽微）: ${classes.minor.map(s => `${s.field}:${s.kind}（承認「${s.approved}」→送る「${s.send}」）`).join('; ')}`);
    }
    console.log(`記録: ${logPath}`);
  }

  if (decision.decision !== 'send') process.exitCode = 2;
}

// 直接実行された時だけ CLI として動作（テストからの import では実行しない）
import { fileURLToPath as furl } from 'node:url';
const isMain = process.argv[1] && furl(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  try {
    const { command, args } = argsOf(process.argv.slice(2));
    if (command === 'collect') await collect(args);
    else if (command === 'verify') await verify(args);
    else if (command === 'stamp') await stamp(args);
    else if (command === 'check-stamp') await checkStamp(args);
    else if (command === 'weigh') await weigh(args);
    else throw new Error('コマンドは collect / verify / stamp / check-stamp / weigh のいずれかです');
  } catch (error) {
    console.error(`エラー: ${error.message}`);
    process.exitCode = 2;
  }
}
