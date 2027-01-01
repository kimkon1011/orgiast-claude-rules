#!/usr/bin/env node
// PC見回り報告書（gb-reports配下）をGoogle Driveの共有フォルダ gb-reports へ自動配置する。
// summary.md -> summary-<PC番号>.md / latest-<job>.md -> latest-<job>-<PC番号>.md
// usage-<PC番号>.md も summary と同じタイミングで更新する。
// 使い方: node gbreports-drive-sync.mjs [--pc 018] [--once] [--reason "未取得の理由"]
//              [--data-only] [--selftest]
//   --data-only: data-<PC番号> ツリー同期だけを実行（usage 取得・summary/latest 同期をしない）
//   --selftest: 除外ルールの単体確認を実行して終了
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir, tmpdir } from 'node:os';
// 鍵ファイルへのフォールバックを封じる（サービスアカウントの鍵は使わない）
process.env.GOOGLE_SA_KEY = join(homedir(), '.claude', 'tools', 'no-such-sa-key.json');
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const LIB_DIR = existsSync(join(SCRIPT_DIR, 'lib', 'drive-auth.mjs'))
  ? join(SCRIPT_DIR, 'lib')
  : join(SCRIPT_DIR, '..', 'nightly-repo', 'tools', 'lib');
const ENTRY_PATH = existsSync(join(SCRIPT_DIR, 'is-entry.mjs'))
  ? join(SCRIPT_DIR, 'is-entry.mjs')
  : join(SCRIPT_DIR, '..', 'nightly-repo', 'tools', 'is-entry.mjs');
const { isEntry } = await import(pathToFileURL(ENTRY_PATH).href);
const { getDriveToken, driveApi } = await import(pathToFileURL(join(LIB_DIR, 'drive-auth.mjs')).href);
const { ensureKimEditor } = await import(pathToFileURL(join(LIB_DIR, 'kim-editor.mjs')).href);

const { gwsFetch } = await import(pathToFileURL(join(LIB_DIR, 'gws-proxy.mjs')).href);
const RELAY_MAX_BYTES = 2_800_000;
const CHUNK_BYTES = 2_000_000;
// Drive requires non-final chunks to be multiples of 256 KiB.
const DRIVE_CHUNK_BYTES = Math.floor(CHUNK_BYTES / 262144) * 262144;
const FOLDER_ID = process.env.GREPORTS_FOLDER_ID || '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
const IMPERSONATE = process.env.GREPORTS_IMPERSONATE || 'seisaku-team@orgiast.jp';
const SRC_DIR = join(homedir(), 'gb-reports');
const STATE_PATH = join(homedir(), '.claude', 'tools', 'gbreports-drive-sync-state.json');
const LOG_PATH = join(homedir(), '.claude', 'tools', 'gbreports-drive-sync.log');
// data 同期のローカル/リモート名・状態ファイル・未アップ一覧は PC 番号ごとに分かれる。
// 例: --pc 011 → data-011 / gbreports-data011-state.json / data-011-unuploaded.md
const dataDirName = (pc) => `data-${pc}`;
const data011StatePath = (pc) => join(homedir(), '.claude', 'tools', `gbreports-data${pc}-state.json`);
const unuploadedPath = (pc) => join(SRC_DIR, `data-${pc}-unuploaded.md`);

function parseArgs(argv) {
  const out = { pc: '', once: false, dataOnly: false, selftest: false, reason: '' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--pc') { out.pc = argv[i + 1]; i += 1; }
    else if (argv[i] === '--once') out.once = true;
    else if (argv[i] === '--data-only') out.dataOnly = true;
    else if (argv[i] === '--selftest') out.selftest = true;
    else if (argv[i] === '--reason') { out.reason = argv[i + 1]; i += 1; }
    else if (argv[i] === '--reason-code') { out.reasonCode = argv[i + 1]; i += 1; }
  }
  if (out.selftest) return out; // --selftest は --pc 不要
  if (!out.pc) { console.error('--pc <番号> が必要'); process.exit(2); }
  const codes = {
    'weekly-limit': '上限に達している（週次上限、リセット 2026-12-08 18:00 JST）',
    'logged-out': 'ログアウト中',
  };
  if (!out.reason && out.reasonCode && codes[out.reasonCode]) out.reason = codes[out.reasonCode];
  return out;
}

function nowJst(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
  const parts = fmt.formatToParts(d);
  const g = (t) => parts.find((p) => p.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}:${g('second')} JST`;
}

// oauth/usage の utilization は常にパーセント値。2026-12-22 に 1% が 100% と誤表示されたため、比率換算しない。
export function formatRate(util) {
  if (util == null || util === '') return null;
  if (typeof util === 'string' && util.includes('%')) return util;
  const n = Number(util);
  if (!Number.isFinite(n)) return String(util);
  return `${n}%`;
}

/**
 * model-usage.jsonl から当日の実行モデル記録節を生成する。
 * 出力形式は旧生産版（bak-20261214-2355）と1文字も変えない。
 * @param {string} acquired - nowJst() の出力（YYYY-MM-DD HH:MM:SS JST）。日付判定に使う。
 * @returns {string} "## 実行モデル記録（当日）" + 各行 の形。末尾に改行は含まない。
 */
export function buildModelUsageSection(acquired, jsonlPath) {
  const today = acquired.slice(0, 10);
  const jsonl = jsonlPath || join(homedir(), 'gb-reports', 'model-usage.jsonl');
  const lines = [];
  lines.push('## 実行モデル記録（当日）');
  let count = 0; let blankCount = 0; let routedCount = 0;
  const seen = new Set();
  if (existsSync(jsonl)) {
    for (const line of readFileSync(jsonl, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      let row;
      try { row = JSON.parse(line.replace(/^﻿/, '').replace(/"case":"[^"]*"/g, '"case":""')); } catch { continue; }
      const dt = row.ts ? nowJst(new Date(row.ts)) : '';
      if (!dt.startsWith(today)) continue;
      const model = row.model || '不明';
      const cheap = row.cheapAI || row.delegatedTo || row.cheap;
      const skip = row.cheapSkipReason;
      let cheapText;
      if (cheap && String(cheap).trim()) {
        cheapText = `安いAIに回した: ${String(cheap).slice(0, 80)}`;
      } else if (skip && String(skip).trim()) {
        cheapText = `安いAIに回さなかった: ${String(skip).slice(0, 80)}`;
      } else {
        cheapText = '安いAIに回したか: この記録には未記載';
      }
      const why = row.reason ? ` 作業=${String(row.reason).slice(0, 80)}` : '';
      const output = `- ${dt} モデル=${model} ${cheapText}${why}`;
      if (seen.has(output)) continue;
      seen.add(output);
      count++;
      if (cheap && String(cheap).trim()) routedCount++;
      else if (!(skip && String(skip).trim())) blankCount++;
      lines.push(output);
    }
  }
  lines.push(`- 件数: ${count}`);
  lines.push(`- 安いAI欄の未記載: ${blankCount}件${blankCount === 0 ? '（0件）' : '（起動時記録に理由が入っていない行がある）'}`);
  const pct = count > 0 ? ((routedCount / count) * 100).toFixed(1) : '0.0';
  lines.push(`- 安いAIへ回した割合: ${routedCount}/${count}件（${pct}%）`);
  return lines.join('\n');
}

/**
 * markdown の "- 理由:" 行直後（行がなければ末尾）に model-usage 節を挿入する。
 * @param {string} markdown - 元の markdown
 * @param {string} acquired - nowJst() の出力
 * @param {string} [jsonlPath] 実行モデル記録のパス
 * @returns {string} 挿入後の markdown
 */
export function insertModelUsageSection(markdown, acquired, jsonlPath) {
  const section = buildModelUsageSection(acquired, jsonlPath);
  const reasonLine = /^- 理由:.*$/m;
  if (reasonLine.test(markdown)) {
    return markdown.replace(reasonLine, line => `${line}\n${section}`);
  }
  return `${markdown}${markdown.endsWith('\n') ? '' : '\n'}${section}`;
}

/**
 * usage-<PC>.md の末尾に詳細節ファイルを連結する。
 * 節ファイルが存在しない場合、または pc が falsy の場合は何も追加しない。
 * 節ファイルの1行目（見出し）が既に本文に含まれている場合は二重に追加しない。
 * @param {string} markdown - 元の markdown 本文
 * @param {string|null|undefined} pc - PC番号
 * @param {string} [sectionsDir] - テスト用の節ファイルディレクトリ（省略時は ~/.claude/tools）
 * @returns {string}
 */
export function appendUsageSections(markdown, pc, sectionsDir) {
  if (!pc) return markdown;
  const toolsDir = sectionsDir || join(homedir(), '.claude', 'tools');
  const sectionFiles = [
    `cc-usage-${pc}-section.md`,
    `cheap-ai-aggregate-${pc}-section.md`,
    `disk-${pc}-section.md`,
    `model-usage-${pc}-section.md`,
  ];
  let result = markdown;
  for (const filename of sectionFiles) {
    try {
      const sectionPath = join(toolsDir, filename);
      if (!existsSync(sectionPath)) continue;
      const sectionContent = readFileSync(sectionPath, 'utf8').trim();
      if (!sectionContent) continue;
      // 節ファイルの1行目（見出し）が既に本文に含まれていればスキップ
      const firstLine = sectionContent.split('\n')[0].trim();
      if (firstLine && result.includes(firstLine)) continue;
      if (!result.endsWith('\n')) result += '\n';
      result += '\n' + sectionContent + '\n';
    } catch {
      // 読み取りエラーは握りつぶして次の節へ
    }
  }
  return result;
}

const retainedHeading = '## 直前版の記録（今回の取得では作れなかったため保持）';
const recordHeading = /^## (?:実行モデル記録（当日）|実行ごとの使用モデルと振り分け|モデル使用記録)/;
const tableDivider = /^\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*$/;

// 集計行と表の列見出しは記録に数えない。
const summaryLineRe = /^- (?:件数:|安いAI欄の未記載:|安いAIへ回した割合:)/;

function usageRecords(lines) {
  return lines.filter((line, i) =>
    (line.startsWith('- ') && !summaryLineRe.test(line)) ||
    (line.startsWith('|') && !tableDivider.test(line) && !tableDivider.test(lines[i + 1] ?? '')));
}

function splitSections(markdown) {
  return markdown.split(/(?=^#{1,6}[ \t])/m).map(raw => {
    const lines = raw.split('\n').map(line => line.trimEnd());
    return { heading: lines[0], lines, raw };
  });
}

export function preserveUsageRecords(nextMarkdown, prevMarkdown) {
  const kept = [];
  const candidates = [];
  const headings = new Set();
  const seen = new Set();
  let retained = false;
  for (const section of splitSections(nextMarkdown)) {
    if (section.heading === retainedHeading) {
      retained = true;
      continue;
    }
    if (recordHeading.test(section.heading)) {
      if (retained || headings.has(section.heading)) {
        candidates.push(section);
        continue;
      }
      headings.add(section.heading);
      for (const line of usageRecords(section.lines)) seen.add(line);
    }
    kept.push(section.raw);
  }
  for (const section of splitSections(prevMarkdown || '')) {
    if (recordHeading.test(section.heading)) candidates.push(section);
  }

  // 外した節、直前版の順で、見出しごとに固有行をまとめる。
  const groups = new Map();
  for (const section of candidates) {
    if (!groups.has(section.heading)) groups.set(section.heading, { header: [], rows: [] });
    const group = groups.get(section.heading);
    if (!group.header.length) {
      for (let i = 1; i < section.lines.length - 1; i++) {
        if (section.lines[i].startsWith('|') && !tableDivider.test(section.lines[i]) && tableDivider.test(section.lines[i + 1])) {
          group.header = section.lines.slice(i, i + 2);
          break;
        }
      }
    }
    for (const line of usageRecords(section.lines)) {
      if (seen.has(line)) continue;
      seen.add(line);
      group.rows.push(line);
    }
  }
  const blocks = [];
  for (const [heading, { header, rows }] of groups) {
    if (rows.length) blocks.push([heading, ...header, ...rows].join('\n'));
  }
  const body = kept.join('');
  if (!blocks.length) return body;
  const separator = /\n(?:[ \t]*\r?\n)$/.test(body) ? '' : body.endsWith('\n') ? '\n' : '\n\n';
  return body + separator + retainedHeading + '\n' + blocks.join('\n\n') + '\n\n';
}

async function buildUsageMarkdownRaw(fallbackReason, pc) {
  // 標準の収集（cc-usage-standard v1）があればそれを使う。間隔待ちの回は既存の usage-<PC>.md をそのまま使う
  // 自己取得（cc-usage-self-collect.mjs・30分間隔・limits 全要素の追加節つき）があればそちらを優先する
  const standard = join(homedir(), '.claude', 'tools', 'cc-usage-collect.mjs');
  const self = join(homedir(), '.claude', 'tools', 'cc-usage-self-collect.mjs');
  const acquired = nowJst();
  if (pc && existsSync(standard)) {
    try {
      const useSelf = existsSync(self);
      const mod = await import('file:///' + (useSelf ? self : standard).replace(/\\/g, '/'));
      const r = useSelf ? await mod.selfCollect({ pc, outDir: SRC_DIR }) : await mod.collect({ pc, outDir: SRC_DIR });
      if (r.markdown) return appendUsageSections(insertModelUsageSection(r.markdown, acquired), pc);
      if (existsSync(r.outPath)) return appendUsageSections(insertModelUsageSection(readFileSync(r.outPath, 'utf8'), acquired), pc);
    } catch (error) {
      appendLog(`cc-usage-collect 失敗、旧方式で取得: ${error.message}`);
    }
  }
  let rate = '未取得';
  let reset = '未取得';
  let reason = fallbackReason || '取得できない';
  const usageLib = join(homedir(), '.claude', 'nightly-repo', 'tools', 'claude-plan-usage.mjs');
  if (existsSync(usageLib)) {
    try {
      const href = 'file:///' + usageLib.replace(/\\/g, '/');
      const mod = await import(href);
      let result = await mod.fetchClaudePlanUsage(); for (let n = 0; n < 6 && result && result.available === false && /429/.test(String(result.reason)); n += 1) { await new Promise((r) => setTimeout(r, (result.retryAfterSeconds ? Math.min(result.retryAfterSeconds, 60) : 20) * 1000)); result = await mod.fetchClaudePlanUsage(); } if (result && result.available === false) fallbackReason = fallbackReason || ("取得失敗: " + result.reason);
      const seven = result?.sevenDay || result?.seven_day || result;
      const formatted = formatRate(seven?.utilization ?? seven?.usedPct ?? seven?.percent);
      const resetsAt = seven?.resetsAt || seven?.resetAt || seven?.resets_at;
      if (formatted) {
        rate = formatted;
        reason = 'なし';
      }
      if (resetsAt) {
        const dt = new Date(resetsAt);
        reset = Number.isNaN(dt.getTime()) ? String(resetsAt) : nowJst(dt);
      }
    } catch (error) {
      reason = fallbackReason || (`取得失敗: ${error.message || error}`.slice(0, 120));
    }
  }
  const CACHE = join(homedir(), '.claude', 'tools', 'gbreports-usage-cache.json');
  if (rate !== '未取得') { try { writeFileSync(CACHE, JSON.stringify({ rate, reset, at: acquired })); } catch {} }
  else { try { const c = JSON.parse(readFileSync(CACHE, 'utf8')); const rt = Date.parse(String(c.reset).replace(' JST', '').replace(' ', 'T') + '+09:00'); if (c.rate && (!Number.isFinite(rt) || rt > Date.now())) { reason = '最新の取得に失敗（' + reason + '）。直近成功値を表示（取得 ' + c.at + '）'; rate = c.rate + '（直近成功値）'; reset = c.reset; } } catch {} }
  return appendUsageSections([
    `- 取得時刻: ${acquired}`,
    `- 週間使用率: ${rate}`,
    `- リセット日時: ${reset}`,
    `- 理由: ${reason}`,
    '',
    buildModelUsageSection(acquired),
  ].join('\n'), pc);
}

/**
 * buildUsageMarkdown — buildUsageMarkdownRaw に判定行を注釈するラッパー。
 * あり得ない値（急増・前の週など）を「未確認」と表示する。
 */
async function buildUsageMarkdown(fallbackReason, pc) {
  const markdown = await buildUsageMarkdownRaw(fallbackReason, pc);

  try {
    const { parseUsageMd } = await import(pathToFileURL(join(LIB_DIR, 'usage-board-core.mjs')).href);
    const { annotateUsageMarkdown } = await import(pathToFileURL(join(LIB_DIR, 'usage-verdict.mjs')).href);
    const parsed = parseUsageMd(markdown, pc);

    // prev を読む
    const prevPath = join(homedir(), '.claude', 'tools', 'usage-verdict-last.json');
    let prev = null;
    try {
      prev = JSON.parse(readFileSync(prevPath, 'utf8'));
    } catch { /* 初回・破損 */ }

    const sample = { weekPct: parsed.weekPct, weekResetAt: parsed.weekResetAt, takenAt: parsed.takenAt };
    const result = annotateUsageMarkdown(markdown, { ...sample, prev });
    if (result.verdict.ok) {
      writeFileSync(prevPath, JSON.stringify(sample), 'utf8');
    }
    return result.markdown;
  } catch (error) {
    try {
      appendLog('usageVerdict 失敗: ' + String(error.message ?? error).replace(/[\r\n]+/g, ' '));
    } catch { /* ログが書けなくても使用量の出力は続ける */ }
    return markdown; // 判定に失敗しても元の markdown を返す
  }
}

// ── data-011 除外ルール ─────────────────────────────────────────

/** ファイル名/拡張子ベースの除外判定（大文字小文字無視）。true なら除外。 */
function isExcludedName(name) {
  const n = name.toLowerCase();
  // 一時ファイル
  if (/^~\$/.test(n)) return true;
  if (/\.(tmp|part|crdownload)$/i.test(n)) return true;
  // 機密拡張子
  if (/\.(pem|key|pfx|p12|kdbx)$/i.test(n)) return true;
  // env ファイル
  if (/\.env/.test(n) || n === '.env') return true;
  // 秘密鍵
  if (/^id_rsa/.test(n)) return true;
  // トークン・秘密語を含むファイル名（部分一致）
  if (/(token|secret|password|passwd|credential|cookie|otp)/i.test(n)) return true;
  // ブラウザ DB
  if (/^cookies\.sqlite$/i.test(n)) return true;
  if (/^login data$/i.test(n)) return true;
  return false;
}

/** テキスト系ファイルの中身をスキャンして秘密情報を探す。秘密があればルール名を返す、なければ null。 */
function scanContentForSecrets(text) {
  const patterns = [
    { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, name: 'private-key' },
    { re: /(?<![A-Za-z0-9])(sk|ghp|gho|xox[bap])-?[A-Za-z0-9_-]{20,}/g, name: 'api-token' },
    { re: /AKIA[0-9A-Z]{16}/g, name: 'aws-key' },
    // カード番号: 13-19桁の数字で Luhn 検証
    { re: /\b(?:\d[ -]?){13,19}\b/g, name: 'card-number' },
    { re: /(password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*\S{6,}/gi, name: 'key-value-pair' },
  ];
  for (const { re, name } of patterns) {
    // Reset lastIndex for global regexes
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      // カード番号のみ Luhn 検証
      if (name === 'card-number') {
        const digits = match[0].replace(/[ \t-]/g, '');
        if (!luhnCheck(digits)) continue;
      }
      return name;
    }
  }
  return null;
}

function luhnCheck(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits[i], 10);
    if (isNaN(n)) return false;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

// ── data-011 ツリー同期 ────────────────────────────────────────

const getDataDir = (pc) => join(SRC_DIR, dataDirName(pc));
const getDataRemote = (pc) => dataDirName(pc);
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

/** 拡張子から MIME を推定。 */
function mimeFromExt(name) {
  const ext = name.split('.').pop()?.toLowerCase();
  const mimes = {
    md: 'text/markdown', json: 'application/json', csv: 'text/csv',
    txt: 'text/plain', log: 'text/plain', yml: 'text/yaml', yaml: 'text/yaml',
    html: 'text/html', htm: 'text/html', xml: 'text/xml', js: 'text/javascript',
    mjs: 'text/javascript', cjs: 'text/javascript', ts: 'text/typescript',
    css: 'text/css', sh: 'application/x-sh', bat: 'application/bat',
    ps1: 'application/x-powershell', pdf: 'application/pdf',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp',
    ico: 'image/x-icon', zip: 'application/zip', gz: 'application/gzip',
    tar: 'application/x-tar', '7z': 'application/x-7z-compressed',
    rar: 'application/vnd.rar', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    doc: 'application/msword', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ppt: 'application/vnd.ms-powerpoint', ini: 'text/plain',
    env: 'text/plain', toml: 'text/plain', cfg: 'text/plain',
  };
  return mimes[ext] || 'application/octet-stream';
}

/** GWS プロキシの 403（操作拒否）かどうかを判定する。 */
export function isGwsForbidden(error) {
  const msg = String(error?.message ?? error ?? '');
  return /\b403\b/.test(msg) && /(?:operation_not_allowed|GWS request rejected)/.test(msg);
}

/** 安全なテキスト系拡張子か（中身スキャン対象）。 */
function isTextExt(name) {
  const ext = name.split('.').pop()?.toLowerCase();
  return ['txt', 'md', 'json', 'csv', 'log', 'env', 'yml', 'yaml', 'ini', 'html', 'htm', 'xml', 'cfg', 'toml', 'sh', 'bat', 'ps1', 'js', 'mjs', 'cjs', 'ts', 'css'].includes(ext);
}

function loadData011State(pc) {
  const path = data011StatePath(pc);
  if (!existsSync(path)) return {};
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return {}; }
}

function saveData011State(pc, state) {
  try { writeFileSync(data011StatePath(pc), JSON.stringify(state, null, 2), 'utf8'); } catch {}
}

/** Drive 側で親フォルダ以下に name の既存フォルダを探し、ID を返す。無ければ既定では作成せず null。
 * allowCreate: true のときだけ、未存在のフォルダを従来の multipart 方式で作成する。
 * 検索・作成が GWS プロキシに拒否（403）された場合も null を返す。それ以外の例外は throw する。
 * @param {object} [deps] - 作成許可（allowCreate は既定 false）とテスト用依存注入。{ allowCreate, driveApiFn, appendLogFn, ensureKimEditorFn }
 */
export async function ensureDriveFolder(token, name, parentId, dataLabel, { allowCreate = false, driveApiFn = driveApi, appendLogFn = appendLog, ensureKimEditorFn = ensureKimEditor } = {}) {
  const q = encodeURIComponent(`'${parentId}' in parents and name='${name.replace(/'/g, "\\'")}' and mimeType='${DRIVE_FOLDER_MIME}' and trashed=false`);
  let res;
  try {
    res = await driveApiFn(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`, { method: 'GET' });
  } catch (error) {
    if (isGwsForbidden(error)) {
      appendLogFn(`${dataLabel}: フォルダ検索が GWS で拒否されたため合成名フォールバック（${name}）`);
      return null;
    }
    throw error;
  }
  const json = await res.json();
  if (json.files?.[0]) return json.files[0].id;
  if (!allowCreate) return null;
  // 明示的に許可されたときだけ作成（従来の multipart 方式を維持）
  const boundary = `gbr-folder-${Date.now().toString(36)}`;
  const metadata = { name, mimeType: DRIVE_FOLDER_MIME, parents: [parentId] };
  const head = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/plain\r\n\r\n`);
  const body = Buffer.concat([head, Buffer.from(`\r\n--${boundary}--`)]);
  let createRes;
  try {
    createRes = await driveApiFn(token, `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
  } catch (error) {
    if (isGwsForbidden(error)) {
      appendLogFn(`${dataLabel}: フォルダ作成が GWS で拒否されたため合成名フォールバック（${name}）`);
      return null;
    }
    throw error;
  }
  const created = await createRes.json();
  if (!created.id) throw new Error(`フォルダ作成失敗: ${JSON.stringify(created)}`);
  try { await ensureKimEditorFn(created.id, { actingUser: IMPERSONATE, token, created: true }); } catch (e) {
    appendLogFn(`${dataLabel}: ensureKimEditor(フォルダ ${name}) 失敗 ${e.message}`);
  }
  return created.id;
}

/** Drive 側で親フォルダ以下に name のファイルを全件探す。検索失敗は例外のまま返す。 */
async function findDriveFiles(token, name, parentId, driveApiFn = driveApi) {
  const q = encodeURIComponent(`'${parentId}' in parents and name='${name.replace(/'/g, "\\'")}' and trashed=false`);
  const res = await driveApiFn(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime,lastModifyingUser(emailAddress,displayName))&supportsAllDrives=true&includeItemsFromAllDrives=true`, { method: 'GET' });
  const json = await res.json();
  if (!Array.isArray(json.files)) throw new Error(`Drive 名前検索の応答が不正: ${name}`);
  return json.files;
}

function chooseApiOwnedNewest(files, impersonate = IMPERSONATE) {
  const owned = files.filter((file) => file.lastModifyingUser?.emailAddress?.toLowerCase() === impersonate.toLowerCase());
  if (owned.length === 0) throw new Error(`同名重複の中に API 名義 (${impersonate}) のファイルがない`);
  return [...owned].sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')))[0];
}

/** state に固定した fileId を優先し、未固定時だけ検索または作成する。 */
export async function resolveRemoteFile({ remoteName, driveName = remoteName, stateEntry, search, create, log = appendLog, impersonate = IMPERSONATE, reportDuplicate = () => {} }) {
  if (stateEntry?.fileId) return { fileId: stateEntry.fileId, created: false, duplicates: [], source: 'state' };
  const txtName = /\.(md|mjs)$/i.test(driveName) ? `${driveName}.txt` : null;
  let files = await search(driveName);
  if (files.length === 0 && txtName) files = await search(txtName);
  if (files.length === 0) {
    let created;
    try {
      created = await create(driveName);
    } catch (error) {
      if (!txtName || !isGwsForbidden(error)) throw error;
      created = await create(txtName, 'text/plain');
      if (created?.id) log(`GWS 403: ${driveName} → ${txtName} で作成`);
    }
    if (!created?.id) throw new Error(`${remoteName}: Drive 新規作成の応答に fileId がない`);
    return { fileId: created.id, created: true, duplicates: [], source: 'created', result: created };
  }
  if (files.length === 1) return { fileId: files[0].id, created: false, duplicates: [], source: 'search' };
  const selected = chooseApiOwnedNewest(files, impersonate);
  const duplicates = files.map((file) => file.id);
  reportDuplicate({ remoteName, selectedFileId: selected.id, duplicateFileIds: duplicates });
  return { fileId: selected.id, created: false, duplicates, source: 'duplicate-search' };
}

/** A pinned ID may have been archived since the last sync, even if content is unchanged. */
export async function validatePinnedParent(token, state, key, parentId, { driveApiFn = driveApi, get = async (id) => {
  const response = await driveApiFn(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,parents,trashed`, { method: 'GET' });
  return response.json();
} } = {}) {
  const id = state[key]?.fileId;
  if (!id) return;
  let file;
  try { file = await get(id); } catch (error) {
    if (error.status !== 404 && !/^404\b/.test(error.message)) throw error;
  }
  if (!file || file.trashed || !file.parents?.includes(parentId)) delete state[key];
}

/** data ツリーを再帰同期。stateKey はローカル相対パス（例: sub/file.txt）。戻り値は未アップの配列 [{path,reason}]。
 * @param {string} [namePrefix=''] - 既存フォルダを使えない場合、ファイル名に付ける前置詞（例: "subdir__"）。空でなければフォルダ検索を省く。
 * @param {object} [deps] - テスト用依存注入。{ driveApiFn, ensureKimEditorFn, appendLogFn }
 */
export async function syncData011Tree(token, parentDriveId, localDir, remotePrefix, state, unuploaded, duplicates, dataLabel, namePrefix = '', { driveApiFn = driveApi, ensureKimEditorFn = ensureKimEditor, appendLogFn = appendLog, onStateChange = () => {}, recordSize = () => {} } = {}) {
  const MAX_SIZE = 100 * 1024 * 1024; // 100MB
  if (!existsSync(localDir)) return;
  for (const name of readdirSync(localDir)) {
    const localPath = join(localDir, name);
    const stat = statSync(localPath);
    const relKey = remotePrefix ? `${remotePrefix}/${name}` : name;

    if (stat.isDirectory()) {
      // 合成名フォールバック中は、親直下の同名・無関係なフォルダを検索しない
      const subId = namePrefix ? null : await ensureDriveFolder(token, name, parentDriveId, dataLabel, { driveApiFn, appendLogFn, ensureKimEditorFn });
      if (subId !== null) {
        await syncData011Tree(token, subId, localPath, relKey, state, unuploaded, duplicates, dataLabel, namePrefix, { driveApiFn, ensureKimEditorFn, appendLogFn, recordSize });
      } else {
        // 未存在・GWS 403 フォールバック: フォルダを作らず、親フォルダに合成名で配置
        const newPrefix = `${namePrefix}${name}__`;
        await syncData011Tree(token, parentDriveId, localPath, relKey, state, unuploaded, duplicates, dataLabel, newPrefix, { driveApiFn, ensureKimEditorFn, appendLogFn, recordSize });
      }
      continue;
    }

    if (!stat.isFile()) continue;

    // 除外判定: 名前ベース
    if (isExcludedName(name)) {
      unuploaded.push({ path: relKey, reason: `除外（名前ルール）` });
      continue;
    }

    // 一時ファイル: 書き込み中は次回
    if (/\.(tmp|part|crdownload)$/i.test(name)) {
      unuploaded.push({ path: relKey, reason: `除外（一時ファイル）` });
      continue;
    }

    // 100MB 超
    if (stat.size > MAX_SIZE) {
      unuploaded.push({ path: relKey, reason: `スキップ（100MB超: ${(stat.size / 1024 / 1024).toFixed(1)}MB）` });
      continue;
    }

    // 中身スキャン（テキスト系のみ先頭1MB）
    if (isTextExt(name)) {
      const fd = readFileSync(localPath);
      const head = fd.subarray(0, Math.min(fd.length, 1024 * 1024));
      const secret = scanContentForSecrets(head.toString('utf8'));
      if (secret) {
        unuploaded.push({ path: relKey, reason: `除外（${secret}）` });
        continue;
      }
    }

    // sha256 変更検出
    const buf = readFileSync(localPath);
    const digest = hashOf(buf);
    // Drive へアップロード（合成名があれば Drive 上のファイル名に使う）
    const remoteFileName = namePrefix ? `${namePrefix}${name}` : name;
    try {
      await validatePinnedParent(token, state, relKey, parentDriveId, { driveApiFn });
      if (state[relKey]?.hash === digest && state[relKey]?.fileId) {
        recordSize(dataLabel + '/' + relKey, buf.length);
        continue;
      }
      const mime = mimeFromExt(name);
      const resolved = await resolveRemoteFile({
        remoteName: relKey,
        stateEntry: state[relKey],
        driveName: remoteFileName,
        log: appendLogFn,
        search: (target) => findDriveFiles(token, target, parentDriveId, driveApiFn),
        create: (target, type = mime) => createFile(token, target, buf, type, parentDriveId, driveApiFn),
        reportDuplicate: (duplicate) => {
          duplicates.push(duplicate);
          appendLogFn(`${relKey}: 同名重複 selected=${duplicate.selectedFileId} ids=${duplicate.duplicateFileIds.join(',')}`);
        },
      });
      let result = resolved.result;
      if (!resolved.created) {
        result = await updateFile(token, resolved.fileId, buf, driveApiFn, mime);
      }
      if (!result?.id) throw new Error(`${relKey}: Drive 更新応答に fileId がない`);
      try { await ensureKimEditorFn(result.id, { actingUser: IMPERSONATE, token, created: resolved.created }); } catch (e) {
        appendLogFn(`${dataLabel}: ensureKimEditor(${relKey}) 失敗 ${e.message}`);
      }
      recordSize(dataLabel + '/' + relKey, buf.length);
      state[relKey] = { hash: digest, fileId: resolved.fileId, lastSync: new Date().toISOString() };
      if (resolved.created) { try { onStateChange(state); } catch (e) { appendLogFn(`${dataLabel}: onStateChange 失敗 ${e.message}`); } }
    } catch (error) {
      recordSize(dataLabel + '/' + relKey, buf.length, error);
      unuploaded.push({ path: relKey, reason: `失敗: ${error.message}` });
    }
  }
}

function loadState() {
  if (!existsSync(STATE_PATH)) return {};
  try { return JSON.parse(readFileSync(STATE_PATH, 'utf8')); } catch { return {}; }
}

function saveState(state) {
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), 'utf8');
}

function appendLog(line) {
  const ts = new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
  writeFileSync(LOG_PATH, `[${ts} JST] ${line}\n`, { flag: 'a' });
}

function hashOf(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/**
 * summary の先頭見出しと | usage生成 | 行を usage の値で更新する。
 * 内容が変わったときだけ書き込む。summary が無ければ何もしない。例外は appendLog に残して握りつぶす。
 */
function refreshSummaryHeader(summaryPath, usagePath, pc, now = new Date()) {
  if (!existsSync(summaryPath)) return;
  try {
    // 1. usage md から値を読む
    let acquiredTime = '不明';
    let acquiredResult = '不明';
    let fiveHourWindow = '不明';
    let weeklyTotal = '不明';
    if (existsSync(usagePath)) {
      const text = readFileSync(usagePath, 'utf8');
      const m1 = text.match(/^- 取得時刻:\s*(.+)$/m);
      if (m1) acquiredTime = m1[1].trim();
      const m2 = text.match(/^- 取得結果:\s*(.+)$/m);
      if (m2) acquiredResult = m2[1].trim();
      const m3 = text.match(/^- 5時間枠:\s*(.+)$/m);
      if (m3) fiveHourWindow = m3[1].trim();
      const m4 = text.match(/^- 週間全体:\s*(.+)$/m);
      if (m4) weeklyTotal = m4[1].trim();
    }

    // 2. summary を読んで新旧比較
    const original = readFileSync(summaryPath, 'utf8');
    const lines = original.split('\n');
    const headerRe = /^# gb-reports summary\s+PC=\S+\s+updated .*$/;
    const nowFormatted = nowJst(now).replace(/:\d{2} JST$/, ' JST');
    const newHeader = `# gb-reports summary PC=${pc} updated ${nowFormatted}`;

    let newContent;
    if (lines.length > 0 && headerRe.test(lines[0])) {
      lines[0] = newHeader;
      newContent = lines.join('\n');
    } else {
      newContent = newHeader + '\n' + original;
    }

    // 3. | usage生成 | 行
    const mmdd = acquiredTime !== '不明' ? acquiredTime.slice(5, 16) : '不明';
    const usageRe = /^\| usage生成 \|.*$/m;
    let usageRow;
    if (acquiredResult.startsWith('成功')) {
      usageRow = `| usage生成 | ${mmdd} | OK（5時間枠 ${fiveHourWindow}・週間 ${weeklyTotal}。自動更新） | 0 | usage-${pc}.md |`;
    } else {
      usageRow = `| usage生成 | ${mmdd} | 失敗（${acquiredResult}） | 1 | usage-${pc}.md |`;
    }
    if (usageRe.test(newContent)) {
      newContent = newContent.replace(usageRe, usageRow);
    }

    // 4. 内容が変わったときだけ書き込む
    if (newContent !== original) {
      writeFileSync(summaryPath, newContent, 'utf8');
    }
  } catch (error) {
    appendLog(`refreshSummaryHeader 失敗: ${error.message}`);
  }
}

/** 対象ファイル一覧: summary-<pc>.md があればそれを優先、無ければ summary.md。latest-*.md（すでに -<pc>. が付いているものは除く）。 */
function targetFiles(pc) {
  const list = [];
  const summaryPrefixed = join(SRC_DIR, `summary-${pc}.md`);
  if (existsSync(summaryPrefixed) && statSync(summaryPrefixed).isFile()) {
    list.push({ local: summaryPrefixed, remoteName: `summary-${pc}.md` });
  } else {
    const summaryPath = join(SRC_DIR, 'summary.md');
    if (existsSync(summaryPath) && statSync(summaryPath).isFile()) {
      list.push({ local: summaryPath, remoteName: `summary-${pc}.md` });
    }
  }
  if (existsSync(SRC_DIR)) {
    for (const name of readdirSync(SRC_DIR)) {
      if (!/^latest-.+\.md$/i.test(name)) continue;
      if (new RegExp(`-${pc}\\.md$`, 'i').test(name)) continue;
      const full = join(SRC_DIR, name);
      if (!statSync(full).isFile()) continue;
      const job = name.replace(/^latest-/i, '').replace(/\.md$/i, '');
      list.push({ local: full, remoteName: `latest-${job}-${pc}.md` });
    }
  }
  const usagePath = join(SRC_DIR, `usage-${pc}.md`);
  if (existsSync(usagePath) && statSync(usagePath).isFile()) {
    list.push({ local: usagePath, remoteName: `usage-${pc}.md` });
  }
  return list;
}

// driveApi throws on 308 and discards Range. Preserve the raw session response.
async function sessionRequest(token, url, options) {
  const target = new URL(url);
  if (target.origin !== 'https://www.googleapis.com' || !target.pathname.startsWith('/upload/drive/')) {
    throw new Error('Drive resumable: セッションURLが不正です');
  }
  return gwsFetch(url, { ...options, redirect: 'manual',
    headers: { ...options.headers, Authorization: `Bearer ${token}` } });
}

async function checkUploadResponse(res) {
  if (res.status >= 400) throw new Error(`${res.status} ${await res.text()}`);
}

export async function uploadResumable(token, { fileId, name, parentId, content, mime }, driveApiFn = driveApi,
  chunkBytes = driveApiFn === driveApi ? DRIVE_CHUNK_BYTES : CHUNK_BYTES) {
  const request = driveApiFn === driveApi ? sessionRequest : driveApiFn;
  const path = fileId ? '/' + encodeURIComponent(fileId) : '';
  const init = await request(token, `https://www.googleapis.com/upload/drive/v3/files${path}?uploadType=resumable&supportsAllDrives=true&fields=id,name,modifiedTime`, {
    method: fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fileId ? {} : { name, parents: [parentId] }),
  });
  await checkUploadResponse(init);
  const location = init.headers?.get('location');
  if (!location) throw new Error('中継が resumable に未対応（location ヘッダーなし）');
  const total = content.length;
  let start = 0;
  while (start < total) {
    const end = Math.min(start + chunkBytes, total);
    const res = await request(token, location, {
      method: 'PUT', body: content.subarray(start, end),
      headers: { 'Content-Type': mime, 'Content-Range': `bytes ${start}-${end - 1}/${total}` },
    });
    await checkUploadResponse(res);
    if (res.status === 200 || res.status === 201) {
      if (end !== total) throw new Error('Drive resumable: 全バイト送信前に完了応答');
      return res.json();
    }
    if (res.status !== 308) throw new Error(`Drive resumable: HTTP ${res.status}`);
    const range = res.headers?.get('range');
    const next = range ? Number(/^bytes=0-(\d+)$/i.exec(range)?.[1]) + 1 : end;
    if (!(next > start && next <= end)) throw new Error('Drive resumable: Range が不正または進捗なし');
    start = next;
  }
  throw new Error('Drive resumable: 完了応答なし');
}

export async function createFile(token, name, content, mime, parentId, driveApiFn = driveApi) {
  if (content.length > RELAY_MAX_BYTES) return uploadResumable(token, { name, parentId, content, mime }, driveApiFn, DRIVE_CHUNK_BYTES);
  const boundary = `gbr-sync-${Date.now().toString(36)}`;
  const metadata = { name, parents: [parentId] };
  const head = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`);
  const body = Buffer.concat([head, content, Buffer.from(`\r\n--${boundary}--`)]);
  const res = await driveApiFn(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,modifiedTime', {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
  });
  await checkUploadResponse(res);
  return res.json();
}

export async function updateFile(token, fileId, content, driveApiFn = driveApi, mime = 'text/markdown') {
  if (content.length > RELAY_MAX_BYTES) return uploadResumable(token, { fileId, content, mime }, driveApiFn, DRIVE_CHUNK_BYTES);
  const res = await driveApiFn(token, `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&supportsAllDrives=true&fields=id,name,modifiedTime`, {
    method: 'PATCH', headers: { 'Content-Type': mime }, body: content,
  });
  await checkUploadResponse(res);
  return res.json();
}

export async function syncOne(token, { local, remoteName }, state, deps = {}) {
  const content = readFileSync(local);
  deps.onBytes?.(content.length);
  const digest = hashOf(content);
  const driveApiFn = deps.driveApiFn ?? driveApi;
  await validatePinnedParent(token, state, remoteName, FOLDER_ID, { get: deps.get, driveApiFn });
  if (state[remoteName]?.hash === digest && state[remoteName]?.fileId) {
    return { remoteName, skipped: true, reason: 'unchanged' };
  }
  const search = deps.search || ((name) => findDriveFiles(token, name, FOLDER_ID, driveApiFn));
  const create = deps.create || ((name, mime = 'text/markdown') => createFile(token, name, content, mime, FOLDER_ID, driveApiFn));
  const patch = deps.patch || ((fileId) => updateFile(token, fileId, content, driveApiFn));
  const log = deps.log ?? appendLog;
  const duplicateReports = [];
  const resolved = await resolveRemoteFile({
    remoteName,
    stateEntry: state[remoteName],
    search,
    create,
    log,
    impersonate: deps.impersonate || IMPERSONATE,
    reportDuplicate: (duplicate) => {
      duplicateReports.push(duplicate);
      log(`${remoteName}: 同名重複 selected=${duplicate.selectedFileId} ids=${duplicate.duplicateFileIds.join(',')}`);
    },
  });
  const result = resolved.created ? resolved.result : await patch(resolved.fileId);
  if (!result?.id) throw new Error(`${remoteName}: Drive 書き込み応答に fileId がない`);
  try {
    if (!deps.skipEnsureKimEditor) await ensureKimEditor(result.id, { actingUser: IMPERSONATE, token, created: resolved.created });
  } catch (error) {
    log(`${remoteName}: ensureKimEditor 失敗（内容の書き込みは済） ${error.message}`);
  }
  state[remoteName] = { hash: digest, fileId: resolved.fileId, lastSync: new Date().toISOString() };
  return { remoteName, fileId: resolved.fileId, modifiedTime: result.modifiedTime, skipped: false, created: resolved.created, duplicates: duplicateReports.flatMap((r) => r.duplicateFileIds) };
}

export function notifyKimInbox(lines, spawn = spawnSync) {
  if (!lines.length) return;
  let dir;
  try {
    dir = mkdtempSync(join(tmpdir(), 'gbreports-inbox-'));
    const file = join(dir, 'body.txt');
    writeFileSync(file, lines.join('\n'), 'utf8');
    const result = spawn(process.execPath, [join(LIB_DIR, '..', 'kim-inbox.mjs'),
      '--add', '--kind', 'info', '--force-kind', '--dedupe-key', 'gbreports-drive-sync-413',
      '--source', 'gbreports-drive-sync', '--body-file', file],
    { windowsHide: true, timeout: 120000, encoding: 'utf8' });
    if (result?.error) throw result.error;
    if (result?.status) throw new Error('exit ' + result.status);
  } catch (e) {
    console.error('kim-inbox 通知失敗:', e.message);
  } finally {
    if (dir) { try { rmSync(dir, { recursive: true, force: true }); } catch {} }
  }
}

export function sizeReport({ spawn, log = appendLog } = {}) {
  const oversize = [];
  const alerts = [];
  function recordSize(remoteName, bytes, error) {
    const near = bytes >= RELAY_MAX_BYTES * 0.85;
    if (near) oversize.push({ remoteName, bytes, pctOfLimit: +(bytes * 100 / RELAY_MAX_BYTES).toFixed(2) });
    const message = String(error?.message ?? error ?? '');
    if (error) {
      // 413 に限らず、同期失敗はすべて知らせる（403・502 が数週間ログに埋もれていた）。
      const tooLarge = /413|request_too_large/i.test(message);
      alerts.push(`${remoteName} (${bytes ?? '?'} bytes) 同期失敗${tooLarge ? '（中継の上限超過）' : ''}。Drive の内容が古いままになっている。 ${message.slice(0, 200)}`);
    } else if (near) {
      alerts.push(`${remoteName} (${bytes} bytes) 中継上限まで残り ${Math.max(0, RELAY_MAX_BYTES - bytes)} bytes`);
    }
  }
  function finish() {
    const report = { oversize, alerts };
    notifyKimInbox(alerts, spawn);
    try { log(JSON.stringify(report)); } catch (e) { console.error('サイズ記録失敗:', e.message); }
    return report;
  }
  return { recordSize, finish };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  // --selftest: 除外ルールの単体確認
  if (args.selftest) {
    await selftest();
    return;
  }

  const sizes = sizeReport();
  const results = [];
  let data;
  try {
    if (!args.dataOnly) await syncReports(args, results, sizes.recordSize);
    data = await runData011Sync(args.pc, sizes.recordSize);
  } finally {
    const ok = Boolean(data?.ok) && !results.some(r => r.error);
    if (!ok) process.exitCode = 1;
    console.log(JSON.stringify({ ok, synced: results, data011: data?.synced,
      duplicates: [...results.flatMap(r => r.duplicates || []), ...(data?.duplicates || [])],
      unuploaded: data?.unuploaded ?? [], ...sizes.finish() }, null, 2));
  }
}

async function syncReports(args, results, recordSize) {

  // 通常実行: usage 取得 + summary/latest 同期
  const usagePath = join(SRC_DIR, `usage-${args.pc}.md`);
  // 収集処理も同じファイルに書き込むため、実行前に直前版を確保する。
  let prevMarkdown;
  try {
    prevMarkdown = readFileSync(usagePath, 'utf8');
  } catch {
    // 初回や読み取り失敗時は取得した本文をそのまま使う。
  }
  const nextMarkdown = await buildUsageMarkdown(args.reason, args.pc);
  writeFileSync(usagePath, preserveUsageRecords(nextMarkdown, prevMarkdown), 'utf8');
  // summary の見出し・usage生成行を更新
  const summarySrc = join(SRC_DIR, existsSync(join(SRC_DIR, `summary-${args.pc}.md`)) ? `summary-${args.pc}.md` : 'summary.md');
  refreshSummaryHeader(summarySrc, usagePath, args.pc);
  const files = targetFiles(args.pc);
  if (files.length === 0) {
    appendLog(`対象ファイルなし (SRC_DIR=${SRC_DIR})`);
    return;
  }
  const state = loadState();
  const token = await getDriveToken({ impersonate: IMPERSONATE, scope: 'https://www.googleapis.com/auth/drive' });
  for (const f of files) {
    let bytes;
    try {
      const r = await syncOne(token, f, state, { onBytes: n => { bytes = n; } });
      recordSize(f.remoteName, bytes);
      results.push(r);
      appendLog(r.skipped ? `${r.remoteName}: 変更なしのためスキップ` : `${r.remoteName}: ${r.created ? '新規作成' : '更新'} id=${r.fileId}`);
    } catch (error) {
      recordSize(f.remoteName, bytes, error);
      results.push({ remoteName: f.remoteName, error: error.message });
      appendLog(`${f.remoteName}: 失敗 ${error.message}`);
    }
  }
  saveState(state);
}

/** 既存の data ルートが無ければ、親フォルダ直下へ合成名で配置する。 */
export function resolveDataRoot(folderId, parentId, remoteName) {
  return folderId === null
    ? { rootId: parentId, namePrefix: `${remoteName}__` }
    : { rootId: folderId, namePrefix: '' };
}

/** data-<PC番号> ツリー同期の実行。戻り値: {ok, synced, unuploaded} */
async function runData011Sync(pc, recordSize) {
  const out = { ok: true, synced: [], duplicates: [], unuploaded: [] };
  const dataDir = getDataDir(pc);
  const remoteName = getDataRemote(pc);
  if (!existsSync(dataDir)) {
    appendLog(`${remoteName}: ディレクトリ無しのためスキップ`);
    out.synced = { status: 'skipped', reason: `${remoteName} directory does not exist` };
    return out;
  }
  const token = await getDriveToken({ impersonate: IMPERSONATE, scope: 'https://www.googleapis.com/auth/drive' });
  const folderId = await ensureDriveFolder(token, remoteName, FOLDER_ID, remoteName);
  const { rootId, namePrefix } = resolveDataRoot(folderId, FOLDER_ID, remoteName);
  if (namePrefix) appendLog(`${remoteName}: ルートフォルダを使えないため親フォルダ直下へ合成名フォールバック（${namePrefix}）`);
  const state = loadData011State(pc);
  const unuploaded = [];
  const duplicates = [];
  try {
    await syncData011Tree(token, rootId, dataDir, '', state, unuploaded, duplicates, remoteName, namePrefix, { recordSize, onStateChange: () => saveData011State(pc, state) });
  } finally {
    saveData011State(pc, state);
  }
  const syncedCount = Object.keys(state).length;
  // unuploaded.md を出力
  let unuploadedBody = `# ${remoteName} 未アップ\n\n`;
  if (unuploaded.length === 0) {
    unuploadedBody += '該当なし\n';
  } else {
    unuploadedBody += unuploaded.map(u => `- ${u.path}: ${u.reason}`).join('\n') + '\n';
  }
  try { writeFileSync(unuploadedPath(pc), unuploadedBody, 'utf8'); } catch {}
  out.synced = syncedCount;
  out.duplicates = duplicates;
  out.unuploaded = unuploaded;
  if (unuploaded.some(u => u.reason.startsWith('失敗'))) out.ok = false;
  appendLog(`${remoteName}: 同期完了（Drive内${syncedCount}ファイル、未アップ${unuploaded.length}）`);
  return out;
}

// ── セルフテスト ───────────────────────────────────────────────

async function selftest() {
  let passed = 0;
  let failed = 0;
  function check(ok, msg) { if (ok) { passed++; console.log(`PASS: ${msg}`); } else { failed++; console.log(`FAIL: ${msg}`); } }

  // ── 除外ルールの既存テスト ──
  (function testExclusions() {
  const cases = [
    // 名前除外
    { name: '.env', expected: 'excluded-name' },
    { name: 'config.env', expected: 'excluded-name' },
    { name: 'secret.key', expected: 'excluded-name' },
    { name: 'credentials.json', expected: 'excluded-name' },
    { name: 'id_rsa', expected: 'excluded-name' },
    { name: 'Login Data', expected: 'excluded-name' },
    { name: 'cookies.sqlite', expected: 'excluded-name' },
    { name: 'token.txt', expected: 'excluded-name' },
    { name: '~$temp.docx', expected: 'excluded-name' },
    { name: 'data.tmp', expected: 'excluded-name' },
    // 名前OK
    { name: 'readme.md', expected: null },
    { name: 'report.pdf', expected: null },
    { name: 'config.json', expected: null },
    // 中身除外 (テキストスキャン)
    { name: 'a.txt', content: 'password=abcdef123', expected: 'key-value-pair' },
    { name: 'a.txt', content: 'API_KEY=sk-abc123xyz456', expected: 'key-value-pair' },
    { name: 'a.txt', content: '-----BEGIN RSA PRIVATE KEY-----\nABCDEF', expected: 'private-key' },
    { name: 'a.txt', content: 'ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', expected: 'api-token' },
    { name: 'a.txt', content: 'AKIA12345678ABCDEF12', expected: 'aws-key' },
    // カード番号（Luhn検証通るもの）
    { name: 'a.txt', content: '4111 1111 1111 1111', expected: 'card-number' },
    // 通常ファイル（除外なし）
    { name: 'normal.txt', content: 'hello world this is fine\nline2\n', expected: null },
    { name: 'data.json', content: JSON.stringify({ key: 'value', count: 42 }), expected: null },
    { name: 'script.sh', content: '#!/bin/bash\necho hello', expected: null },
  ];

  for (const c of cases) {
    const nameExcluded = isExcludedName(c.name);
    let contentSecret = null;
    if (c.content !== undefined) {
      contentSecret = scanContentForSecrets(c.content);
    } else if (c.expected === null || c.expected === 'excluded-name') {
      // 中身検査なし
    } else {
      // 中身が必要なケース: 名前が通る前提で中身を検査
      contentSecret = null;
    }
    // 中身が指定されていて名前除外されていない場合のみ中身検査
    if (c.content !== undefined && !nameExcluded) {
      contentSecret = scanContentForSecrets(c.content);
    }

    // 判定
    const excluded = nameExcluded || (c.content !== undefined && !nameExcluded && contentSecret !== null);
    const expectedExcluded = c.expected !== null;
    const ruleName = nameExcluded ? 'name' : (contentSecret || 'none');

    if (excluded === expectedExcluded) {
      passed++;
      console.log(`PASS: ${c.name}${c.content ? ' (content)' : ''} -> ${expectedExcluded ? c.expected : '許可'}`);
    } else {
      failed++;
      console.log(`FAIL: ${c.name}${c.content ? ' (content)' : ''} expected=${c.expected} got=${ruleName}`);
    }
  }
  })();

  // ── targetFiles の summary優先テスト ──
  (function testTargetFilesSummary() {
    const tmpdir = join(homedir(), 'gb-reports');
    // (a) summary-<pc>.md が存在すればそれが同期元
    const hasPrefixed = existsSync(join(tmpdir, 'summary-099.md'));
    const hasBare = existsSync(join(tmpdir, 'summary.md'));
    // 実フォルダに依存せず判定できるよう targetFiles のロジックを直接テスト
    function testPriority(pc) {
      const prefixed = join(tmpdir, `summary-${pc}.md`);
      return existsSync(prefixed) && statSync(prefixed).isFile() ? prefixed : join(tmpdir, 'summary.md');
    }
    // 実ファイルがあるので存在確認だけ行う: summary-011.md が有ればそれが優先
    const resolved011 = testPriority('011');
    if (existsSync(join(tmpdir, 'summary-011.md'))) {
      check(resolved011.endsWith('summary-011.md'), `targetFiles: summary-011.md が優先 (${resolved011})`);
    } else {
      check(resolved011.endsWith('summary.md'), `targetFiles: summary-011.md 無しで summary.md にフォールバック (${resolved011})`);
    }
    // 存在しない PC 番号は summary.md へフォールバック
    const resolved999 = testPriority('999');
    check(resolved999.endsWith('summary.md'), `targetFiles: 存在しないPC番号(999)は summary.md (${resolved999})`);
  })();

  // ── refreshSummaryHeader テスト（一時ディレクトリ） ──
  (function testRefreshSummaryHeader() {
    const tmp = mkdtempSync(join(tmpdir(), 'gbreports-refresh-'));
    try {

      // テスト用 usage md
      const usageContent = [
        '# Claude Code 使用量 099',
        '- 書式: cc-usage-standard v1',
        '- 取得時刻: 2026-12-11 12:34:56 JST',
        '- 取得結果: 成功',
        '- 値の取得時刻: 2026-12-11 12:34:56 JST',
        '- 5時間枠: 4%（リセット 2026-12-11 14:00:00 JST）',
        '- 週間全体: 70%（リセット 2026-12-11 13:00:00 JST）',
      ].join('\n') + '\n';
      const usagePath = join(tmp, 'usage-099.md');
      writeFileSync(usagePath, usageContent, 'utf8');

      // (b) 見出しと usage生成行が置換され、他の行は1バイトも変わらない
      const summaryBody = [
        '# gb-reports summary PC=099 updated 2026-12-10 22:46 JST',
        '(要判断>0 の行だけ latest-<job>.md の「要判断」を読めばよい)',
        '',
        '| job | last | status | 要判断 | file |',
        '|---|---|---|---|---|',
        '| usage生成 | 12-10 22:40 | OK（5時間枠 4%・週間 70%） | 0 | usage-099.md |',
        '| order-poll | 12-10 15:13 | OK | 0 | latest-order-poll.md |',
      ].join('\n');
      const summaryPath = join(tmp, 'summary-099.md');
      writeFileSync(summaryPath, summaryBody, 'utf8');

      // 固定の now で refreshSummaryHeader を呼ぶ
      const fixedNow = new Date('2026-12-11T12:35:00+09:00');
      refreshSummaryHeader(summaryPath, usagePath, '099', fixedNow);
      const result = readFileSync(summaryPath, 'utf8');
      const resultLines = result.split('\n');

      // 見出しが update されている
      check(/^# gb-reports summary PC=099 updated 2026-12-11 12:35 JST$/.test(resultLines[0]),
        'refreshSummaryHeader: 見出しが更新される');

      // usage生成行が置換されている
      const usageLine = resultLines.find(l => l.startsWith('| usage生成 |'));
      check(usageLine && usageLine.includes('OK（5時間枠') && usageLine.includes('週間 70%') && /\|\s*0\s*\|/.test(usageLine),
        'refreshSummaryHeader: usage生成行が OK に置換');

      // 他の行が変わっていない
      check(resultLines[1] === '(要判断>0 の行だけ latest-<job>.md の「要判断」を読めばよい)',
        'refreshSummaryHeader: 2行目は変更なし');
      check(resultLines[3] === '| job | last | status | 要判断 | file |',
        'refreshSummaryHeader: ヘッダ行は変更なし');
      check(resultLines[4] === '|---|---|---|---|---|',
        'refreshSummaryHeader: 区切り行は変更なし');
      check(resultLines[6] === '| order-poll | 12-10 15:13 | OK | 0 | latest-order-poll.md |',
        'refreshSummaryHeader: order-poll 行は変更なし');

      // (c) 取得結果が失敗のとき要判断 1 の行になる
      const failUsage = [
        '# Claude Code 使用量 099',
        '- 取得時刻: 2026-12-11 13:00:00 JST',
        '- 取得結果: 失敗（API limit）',
        '- 5時間枠: 不明',
        '- 週間全体: 不明',
      ].join('\n') + '\n';
      const failUsagePath = join(tmp, 'usage-fail-099.md');
      writeFileSync(failUsagePath, failUsage, 'utf8');

      const failSummary = [
        '# gb-reports summary PC=099 updated 2026-12-11 12:35 JST',
        '',
        '| job | last | status | 要判断 | file |',
        '|---|---|---|---|---|',
        '| usage生成 | 12-10 22:40 | OK | 0 | usage-099.md |',
      ].join('\n');
      const failSummaryPath = join(tmp, 'summary-fail-099.md');
      writeFileSync(failSummaryPath, failSummary, 'utf8');
      refreshSummaryHeader(failSummaryPath, failUsagePath, '099', fixedNow);
      const failResult = readFileSync(failSummaryPath, 'utf8');
      const failUsageLine = failResult.split('\n').find(l => l.startsWith('| usage生成 |'));
      check(failUsageLine && failUsageLine.includes('失敗（API limit）') && /\|\s*1\s*\|/.test(failUsageLine),
        'refreshSummaryHeader: 取得結果が失敗のとき要判断 1 の行になる');

      // (d) 2回呼んでも行が重複しない
      refreshSummaryHeader(failSummaryPath, failUsagePath, '099', fixedNow);
      const afterDup = readFileSync(failSummaryPath, 'utf8');
      const usageCount = (afterDup.match(/\| usage生成 \|/g) || []).length;
      check(usageCount === 1, `refreshSummaryHeader: 2回呼んでも usage生成行が重複しない (${usageCount}行)`);

      // 一時ディレクトリを削除
      rmSync(tmp, { recursive: true, force: true });
    } catch (e) {
      failed++;
      console.log(`FAIL: refreshSummaryHeader テスト例外: ${e.message}`);
      try { rmSync(tmp, { recursive: true, force: true }); } catch {}
    }
  })();

  // ── onStateChange テスト ──
  await (async function testOnStateChange() {
    const tmp = mkdtempSync(join(tmpdir(), 'gbreports-onstate-'));
    try {
      // Test A: onStateChange is called when a new file is created
      writeFileSync(join(tmp, 'alpha.txt'), 'content alpha', 'utf8');

      let callIdx = 0;
      const stateA = {};
      const onStateChangeCallsA = [];
      const mockDriveA = async (token, url, opts) => {
        callIdx++;
        if (opts.method === 'GET') {
          return { json: () => ({ files: [] }) };
        }
        // POST or PATCH
        return { json: () => ({ id: `mock-id-${callIdx}`, name: 'alpha.txt' }) };
      };

      await syncData011Tree('mock-token', 'mock-parent', tmp, '', stateA, [], [], 'test-label', '', {
        driveApiFn: mockDriveA,
        ensureKimEditorFn: async () => {},
        appendLogFn: () => {},
        onStateChange: (s) => { onStateChangeCallsA.push(JSON.parse(JSON.stringify(s))); },
      });

      check(onStateChangeCallsA.length === 1, 'onStateChange: 新規作成で1回呼ばれる');
      check(stateA['alpha.txt']?.fileId !== undefined, `onStateChange: stateにfileIdが保存される (${stateA['alpha.txt']?.fileId})`);
      check(onStateChangeCallsA[0]?.['alpha.txt']?.fileId === stateA['alpha.txt']?.fileId,
        'onStateChange: コールバックに最新stateが渡される');
    } catch (e) {
      failed++;
      console.log(`FAIL: onStateChange テストA例外: ${e.message}`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }

    // Test B: exception for second file — first file's state preserved
    const tmpB = mkdtempSync(join(tmpdir(), 'gbreports-onstate-b-'));
    try {
      writeFileSync(join(tmpB, 'first.txt'), 'content first', 'utf8');
      writeFileSync(join(tmpB, 'second.txt'), 'content second', 'utf8');

      const stateB = {};
      const onStateChangeCallsB = [];
      let bCallIdx = 0;
      const mockDriveB = async (token, url, opts) => {
        bCallIdx++;
        // First file: GET (search) → POST (create) both succeed
        if (bCallIdx <= 2) {
          if (opts.method === 'GET') return { json: () => ({ files: [] }) };
          return { json: () => ({ id: 'mock-id-b1', name: 'first.txt' }) };
        }
        // Second file: throw on any call
        throw new Error('Test exception for second file');
      };

      await syncData011Tree('mock-token', 'mock-parent', tmpB, '', stateB, [], [], 'test-label-b', '', {
        driveApiFn: mockDriveB,
        ensureKimEditorFn: async () => {},
        appendLogFn: () => {},
        onStateChange: (s) => { onStateChangeCallsB.push(JSON.parse(JSON.stringify(s))); },
      });

      check(onStateChangeCallsB.length === 1, 'onStateChange B: 最初のファイルのみonStateChangeが呼ばれる');
      check(stateB['first.txt']?.fileId === 'mock-id-b1', `onStateChange B: 最初のファイルのfileIdがstateに残る (${stateB['first.txt']?.fileId})`);
      check(stateB['second.txt'] === undefined, 'onStateChange B: 失敗したファイルのstateは存在しない');
    } catch (e) {
      failed++;
      console.log(`FAIL: onStateChange テストB例外: ${e.message}`);
    } finally {
      rmSync(tmpB, { recursive: true, force: true });
    }
  })();

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
}

if (isEntry(import.meta.url)) {
  main().catch((error) => {
    appendLog(`致命的エラー: ${error.message}`);
    console.error(error);
    process.exitCode = 1;
  });
}
