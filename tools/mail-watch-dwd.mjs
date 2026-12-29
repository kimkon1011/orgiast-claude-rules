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

function jstNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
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

// ── 追跡項目 ──

function matchesFollowup(message, match = {}) {
  const tests = [
    ['text', `${message.subject || ''} ${message.snippet || ''}`],
    ['subject', message.subject],
    ['from', message.from],
    ['to', message.to],
  ];
  for (const [key, value] of tests) {
    if (match[key] !== undefined && !new RegExp(String(match[key]), 'i').test(String(value || ''))) return false;
  }
  const labels = Array.isArray(message.labels) ? message.labels : [];
  if (Array.isArray(match.labels) && !match.labels.every((label) => labels.includes(label))) return false;
  if (Array.isArray(match.excludeLabels) && match.excludeLabels.some((label) => labels.includes(label))) return false;
  return true;
}

function followupEvidence(message) {
  return {
    subject: redactText(message.subject || ''),
    snippet: redactText(message.snippet || ''),
    date: formatJstFromTimestamp(message.internalDate),
    from: redactFrom(message.from || ''),
    to: message.to || '',
    labels: Array.isArray(message.labels) ? message.labels : [],
    id: String(message.id || ''),
    threadId: String(message.threadId || ''),
  };
}

function formatSummaryTime(now) {
  return jstNow(now).replaceAll('/', '-').slice(0, 16) + ' JST';
}

function appendSummaryLine(summaryFile, line) {
  let prefix = '';
  if (fs.existsSync(summaryFile)) {
    const current = fs.readFileSync(summaryFile, 'utf8');
    if (current && !current.endsWith('\n')) prefix = '\n';
  } else {
    fs.mkdirSync(path.dirname(path.resolve(summaryFile)), { recursive: true });
  }
  fs.appendFileSync(summaryFile, `${prefix}${line}\n`, 'utf8');
}

function renderFollowupsTable(items) {
  const lines = ['| id | 項目 | 状態 | 確認範囲(since〜) | 検索式 | 証跡（件名／日時／差出人→宛先）| 件数 |'];
  lines.push('|---|---|---|---|---|---|---|');
  for (const item of items) {
    const evidence = item.evidence
      ? `${item.evidence.subject}／${item.evidence.date}／${item.evidence.from}→${item.evidence.to}`
      : item.error || '';
    lines.push(`|${escapeCell(item.id)}|${escapeCell(item.label)}|${escapeCell(item.status)}|${escapeCell(item.since)}〜|${escapeCell(item.query)}|${escapeCell(evidence)}|${item.count}|`);
  }
  return lines.join('\n') + '\n';
}

export async function runFollowups({ user, configPath, outDir, summaryFile, search = searchGmail, now = new Date() }) {
  user = user || 'seisaku-team@orgiast.jp';
  const stem = user.split('@')[0];
  const dir = resolveOutDir(outDir);
  const mdFile = path.join(dir, `latest-${stem}-followups.md`);
  const jsonFile = path.join(dir, `latest-${stem}-followups.json`);
  const fetchedAt = jstNow(now);
  let instructionId = '';
  let items = [];
  let ok = true;
  let configError = '';

  let previous = { items: [] };
  try {
    previous = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  } catch {
    previous = { items: [] };
  }

  try {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    instructionId = String(config.instructionId || '');
    if (!Array.isArray(config.items)) throw new Error('items は配列で指定してください');

    for (const configured of config.items) {
      if (configured.enabled === false) continue;
      const id = String(configured.id || '');
      const prior = previous.items?.find((item) => item.id === id);
      let status = '未解消';
      let count = 0;
      let evidence = null;
      let error = null;
      let resolvedAt = null;
      let failed = false;

      try {
        const result = await search({ user, query: configured.query, max: 20, withBody: false });
        const sinceMs = Date.parse(configured.since);
        const hits = (result.messages || [])
          .filter((message) => Number(message.internalDate) >= sinceMs)
          .filter((message) => matchesFollowup(message, configured.match));
        count = hits.length;
        if (hits.length > 0) {
          status = '解消';
          const oldest = [...hits].sort((a, b) => Number(a.internalDate) - Number(b.internalDate))[0];
          evidence = followupEvidence(oldest);
          resolvedAt = fetchedAt;
        }
      } catch (err) {
        status = '取得失敗';
        error = oneLine(err?.message || err);
        failed = true;
        ok = false;
      }

      const newlyResolved = status === '解消' && prior?.status !== '解消';
      if (prior?.status === '解消' && status === '解消') {
        resolvedAt = prior.resolvedAt;
      }
      if (prior?.status === '解消' && status !== '解消') {
        status = '解消';
        resolvedAt = prior.resolvedAt;
        count = prior.count;
        evidence = prior.evidence;
      }

      const item = {
        id,
        label: String(configured.label || id),
        query: String(configured.query || ''),
        since: String(configured.since || ''),
        status,
        resolvedAt,
        count,
        evidence,
        error,
      };
      items.push(item);

      if (newlyResolved && summaryFile) {
        const labels = evidence.labels.join(',');
        const line = `- [${formatSummaryTime(now)}] mail-watch-dwd 追跡項目が解消: ${item.label}（id=${id}）— 証跡: 件名「${evidence.subject}」／日時 ${evidence.date}／差出人 ${evidence.from} → 宛先 ${evidence.to}／ラベル ${labels}（該当 ${count} 件・指示ID ${instructionId}）`;
        appendSummaryLine(summaryFile, line);
      }

      if (failed) ok = false;
    }
  } catch (err) {
    ok = false;
    configError = oneLine(err?.message || err);
  }

  const jsonData = { ok, fetchedAt, user, configPath, instructionId, items };
  if (configError) jsonData.error = configError;
  let md = `# メール追跡項目（DWD・読み取り専用）: ${user}\n`;
  md += `- 取得日時: ${fetchedAt}\n`;
  md += `- 設定ファイル: ${configPath}\n`;
  if (configError) md += `- **失敗**: ${configError}\n`;
  md += `\n${renderFollowupsTable(items)}`;

  atomicWrite(mdFile, md);
  atomicWrite(jsonFile, JSON.stringify(jsonData, null, 2) + '\n');
  return { ok, items, mdFile, jsonFile };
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
  --followups <path>    追跡項目の設定 JSON
  --summary-file <path> 新たに解消した項目を追記するファイル
  --json                stdout にも JSON を出力`);
}

export async function main(args = process.argv.slice(2), dependencies = {}) {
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
  const followups = idx('--followups');
  const summaryFile = idx('--summary-file');
  const json = !!has('--json');

  const watchResult = await (dependencies.runWatch || runWatch)({ user, query, max, outDir, json });
  let followupResult = { ok: true };
  if (followups) {
    followupResult = await (dependencies.runFollowups || runFollowups)({
      user, configPath: followups, outDir, summaryFile,
    });
  }
  return watchResult.ok && followupResult.ok ? 0 : 1;
}

if (isEntry(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }).catch((err) => {
    console.error(err.message);
    process.exitCode = 2;
  });
}
