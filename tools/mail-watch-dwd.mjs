#!/usr/bin/env node
// DWD の SA で seisaku-team@orgiast.jp の受信箱を毎時読み、Drive の gb-reports/mail-watch/ に
// latest-<stem>.md / latest-<stem>.json を書く。ブラウザのセッションには依存しない。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { searchGmail } from './gmail-search.mjs';

const DRIVE_GB_REPORTS = String.raw`G:\.shortcut-targets-by-id\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\gb-reports`;

// ── 経路解決 ──

export function resolveOutDir(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.MAIL_WATCH_DIR) return path.resolve(process.env.MAIL_WATCH_DIR);
  if (fs.existsSync(DRIVE_GB_REPORTS)) return path.join(DRIVE_GB_REPORTS, 'mail-watch');
  return path.join(os.homedir(), 'gb-reports', 'mail-watch');
}

// ── 日時 ──

function jstNow() {
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}/${get('month')}/${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function formatJstFromTimestamp(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms));
  const shifted = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(shifted);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}/${get('month')}/${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

// ── アドレス解析 ──

function parseFrom(from) {
  const match = String(from || '').match(/^(.+?)\s*<([^>]+)>$/);
  if (match) {
    const name = match[1].replace(/^["']|["']$/g, '').trim();
    return { name, email: match[2] };
  }
  if (String(from || '').includes('@')) return { name: '', email: from };
  return { name: from, email: '' };
}

// ── 伏せ字 ──

function isPartOfPhoneOrPrice(fullText, offset, length) {
  const before = fullText[offset - 1] || '';
  const after = fullText[offset + length] || '';
  const beforeBefore = fullText[offset - 2] || '';
  const afterAfter = fullText[offset + length + 1] || '';
  const isDigit = (ch) => ch >= '0' && ch <= '9';
  // Preceded by digit + - or digit + , (e.g. 050-7132, 7,469)
  if ((before === '-' || before === ',') && isDigit(beforeBefore)) return true;
  // Followed by - + digit or , + digit (e.g. 7132-2525)
  if ((after === '-' || after === ',') && isDigit(afterAfter)) return true;
  // Directly preceded by - or , at segment boundary
  if (before === '-' || before === ',') return true;
  return false;
}

// Check if the 6-digit code is part of a case ID pattern (6 digits followed by 2-5 uppercase letters)
function isCaseIdPattern(fullText, offset, digits) {
  if (digits.length !== 6) return false;
  return /^[A-Z]{2,5}(?![A-Za-z])/.test(fullText.slice(offset + digits.length));
}

export function redactText(text) {
  if (!text) return '';
  let result = String(text);
  // 1. URLs
  result = result.replace(/https?:\/\/\S+/g, '[URL伏せ]');
  // 2. 4-8 digit codes when a sensitive keyword is present in the text
  const hasSensitive = /コード|code|認証|確認|ワンタイム|PIN|パスコード|verification|OTP|ログイン|sign/i.test(result);
  if (hasSensitive) {
    result = result.replace(/(?<!\d)(\d{4,8})(?!\d)/g, (match, digits, offset, full) => {
      // Don't redact if it's part of a phone/price pattern
      if (isPartOfPhoneOrPrice(full, offset, digits.length)) return match;
      // Don't redact if it's a case ID pattern (6 digits followed by 2-5 uppercase letters)
      if (isCaseIdPattern(full, offset, digits)) return match;
      return '[コード伏せ]';
    });
  }
  // 3. 6-digit standalone codes (unconditional)
  result = result.replace(/(?<!\d)(\d{6})(?!\d)/g, (match, digits, offset, full) => {
    // Don't redact if it's part of a phone/price pattern
    if (isPartOfPhoneOrPrice(full, offset, 6)) return match;
    // Don't redact if it's a case ID pattern (6 digits followed by 2-5 uppercase letters)
    if (isCaseIdPattern(full, offset, digits)) return match;
    return '[コード伏せ]';
  });
  return result;
}

export function redactFrom(from) {
  const { name, email } = parseFrom(from);
  if (!name) return from;
  const redactedName = redactText(name);
  // Only reconstruct if something actually changed; otherwise return original
  if (redactedName === name) return from;
  return `${redactedName} <${email}>`;
}

function oneLine(value, limit = 200) {
  return String(value || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

// ── 表の行 ──

function escapeCell(value) {
  return String(value || '').replace(/\|/g, '／').replace(/[\r\n]+/g, ' ');
}

function renderTable(items) {
  const lines = ['| 受信(JST) | 差出人 | 件名 | 抜粋 | 未読 | threadId |'];
  lines.push('|---|---|---|---|---|---|');
  for (const item of items) {
    const unread = item.labels?.includes('UNREAD') ? '未読' : '';
    lines.push([
      '|',
      escapeCell(item.date),
      '|',
      escapeCell(item.from),
      '|',
      escapeCell(item.subject),
      '|',
      escapeCell(item.snippet),
      '|',
      unread,
      '|',
      escapeCell(item.threadId),
      '|',
    ].join(''));
  }
  return lines.join('\n') + '\n';
}

// ── 原子的書き込み ──

function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

// ── 実行（runWatch。search を注入可能）──

export async function runWatch({ user, query, max, outDir, json, search = searchGmail } = {}) {
  user = user || 'seisaku-team@orgiast.jp';
  query = query || 'in:inbox newer_than:2d';
  max = max || 60;
  const stem = user.split('@')[0];
  const dir = resolveOutDir(outDir);
  const mdFile = path.join(dir, `latest-${stem}.md`);
  const jsonFile = path.join(dir, `latest-${stem}.json`);

  const jst = jstNow();
  let items = [];
  let ok = true;
  let errorMsg = '';
  let prevSuccessAt = '';

  try {
    const result = await search({ user, query, max, withBody: false });
    const messages = result.messages || [];
    items = messages.map((m) => {
      const from = m.from || '';
      const subject = m.subject || '';
      const snippet = m.snippet || '';
      return {
        id: String(m.id || ''),
        internalDate: m.internalDate || null,
        threadId: String(m.threadId || ''),
        date: formatJstFromTimestamp(m.internalDate),
        from: redactFrom(from),
        to: m.to || '',
        subject: redactText(subject),
        snippet: redactText(snippet).slice(0, 120),
        labels: Array.isArray(m.labels) ? m.labels : [],
      };
    });
    // Sort by internalDate descending (newest first)
    items.sort((a, b) => (Number(b.internalDate) || 0) - (Number(a.internalDate) || 0));
  } catch (err) {
    ok = false;
    errorMsg = oneLine(err?.message || err);
    // Read previous JSON for fallback
    try {
      const prev = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
      if (Array.isArray(prev.items)) items = prev.items;
      if (prev.ok && prev.fetchedAt) prevSuccessAt = prev.fetchedAt;
      if (!prev.ok && prev.lastSuccessAt) prevSuccessAt = prev.lastSuccessAt;
    } catch {
      items = [];
    }
  }

  // Build JSON
  const jsonData = ok
    ? { ok: true, fetchedAt: jst, user, query, count: items.length, items }
    : { ok: false, error: errorMsg, lastSuccessAt: prevSuccessAt || null, items };

  // Build MD
  let md = `# メール見回り（DWD・読み取り専用）: ${user}\n`;
  if (ok) {
    md += `- 取得: ${jst}（成功）\n`;
    md += `- 件数: ${items.length}\n`;
    md += `- 検索式: ${query}\n`;
    md += '- この表は mail-watch-dwd.mjs が毎時書く。ブラウザのセッションには依存しない。下書き・送信は order-014 で依頼する（014 が gmail-draft.mjs で行う）。\n';
    md += '\n' + renderTable(items);
  } else {
    md += `- 取得: ${jst}（**失敗**: ${errorMsg}）`;
    if (items.length > 0) {
      md += `。下の表は前回成功 ${prevSuccessAt} の内容\n\n` + renderTable(items);
    } else {
      md += '。まだ一度も取得できていない\n';
    }
  }

  fs.mkdirSync(dir, { recursive: true });
  atomicWrite(mdFile, md);
  atomicWrite(jsonFile, JSON.stringify(jsonData, null, 2) + '\n');

  if (json) {
    console.log(JSON.stringify(jsonData));
  }

  return { ok, items, mdFile, jsonFile };
}

// ── CLI ──

function printHelp() {
  console.log(`使い方: node tools/mail-watch-dwd.mjs [command] [options]

コマンド:
  run           受信箱を見回り、md + json を出力（既定）
  help          このヘルプ

run のオプション:
  --user <addr>         対象メールアドレス（既定: seisaku-team@orgiast.jp）
  --query <expr>        Gmail 検索式（既定: in:inbox newer_than:2d）
  --max <N>             最大取得件数（既定: 60）
  --out-dir <path>      出力ディレクトリ（既定: 自動解決）
  --json                stdout にも JSON を出力`);
}

async function main(args = process.argv.slice(2)) {
  const command = args[0];
  if (command === 'help' || args.includes('--help')) {
    printHelp();
    return 0;
  }

  const idx = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const has = (flag) => args.includes(flag);

  const user = idx('--user') || 'seisaku-team@orgiast.jp';
  const query = idx('--query') || 'in:inbox newer_than:2d';
  const max = Math.max(1, Number(idx('--max')) || 60);
  const outDir = idx('--out-dir');
  const json = !!has('--json');

  const result = await runWatch({ user, query, max, outDir, json });
  return result.ok ? 0 : 1;
}

if (isEntry(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }).catch((err) => {
    console.error(err.message);
    process.exitCode = 2;
  });
}
