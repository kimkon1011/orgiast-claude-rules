#!/usr/bin/env node
/**
 * X-0172: 内部リンクの「詳しくはこちら」を記事タイトルに変える
 *
 * 「詳しくはこちら」は情報量ゼロのアンカーテキストで、SEO・クリック率の両面で
 * 不利になる。リンク先の記事タイトル（ローカル Markdown の先頭 h1 / 外部 URL の
 * title）をアンカーテキストに置き換える。
 *
 * 変換ルール:
 *   - リンクの前に文脈（「〜の実績は」等）がある場合:
 *       [詳しくはこちら](url)  ->  [記事タイトル](url)
 *   - 行頭・箇条書きのみで文脈が無い場合:
 *       [詳しくはこちら](url)  ->  [→ 詳細: 記事タイトル](url)
 *
 * モード:
 *   --dry-run (既定) : 変更内容を表示するだけ（ファイルは変更しない）
 *   --apply          : ファイルを書き換える
 *   --report         : 置換候補を JSON / CSV で出力する
 *
 * 使い方:
 *   node tools/x0172-internal-link-anchor.mjs <dir> --dry-run
 *   node tools/x0172-internal-link-anchor.mjs <dir> --apply
 *   node tools/x0172-internal-link-anchor.mjs <dir> --report --format json --out report.json
 *   node tools/x0172-internal-link-anchor.mjs <dir> --report --format csv
 *   node tools/x0172-internal-link-anchor.mjs <dir> --dry-run --title-map titles.json
 *   node tools/x0172-internal-link-anchor.mjs <dir> --apply --fetch-title
 *
 * オプション:
 *   --title-map <json>  URL -> タイトルの対応表（外部 URL 用）
 *   --fetch-title       外部 URL の title を HTTP 取得して補完（既定は無効）
 *   --format json|csv   --report の出力形式（既定 json）
 *   --out <file>        出力先ファイル（既定 stdout）
 */

import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

const DETAIL_ANCHOR = '詳しくはこちら';
const DETAIL_PREFIX = '→ 詳細: ';
const MARKDOWN_EXT = new Set(['.md', '.mdx', '.markdown']);
const LINK_RE = /\[詳しくはこちら\]\(\s*(<[^>]+>|[^)\s]+)(\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const FETCH_TIMEOUT_MS = 10000;

// ── タイトル抽出 ────────────────────────────────────────────────

function stripFencedLines(markdown) {
  const out = [];
  let fence = null;
  for (const line of markdown.split(/\r?\n/)) {
    const t = line.trimStart();
    if (fence) {
      if (t.startsWith(fence)) fence = null;
      continue;
    }
    if (t.startsWith('```') || t.startsWith('~~~')) {
      fence = t.slice(0, 3);
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

export function extractTitle(markdown) {
  if (typeof markdown !== 'string' || !markdown) return null;
  const body = stripFencedLines(markdown);

  const h1 = body.match(/^\s{0,3}#\s+(.+?)\s*#*\s*$/m);
  if (h1) return h1[1].trim();

  // フォールバック: frontmatter の title:
  const fm = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fm) {
    const t = fm[1].match(/^title:\s*["']?(.+?)["']?\s*$/m);
    if (t) return t[1].trim();
  }
  return null;
}

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ');
}

export function parseHtmlTitle(html) {
  if (typeof html !== 'string') return null;
  const strip = (s) => decodeEntities(s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) {
    const t = strip(h1[1]);
    if (t) return t;
  }
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (title) {
    const t = strip(title[1]);
    if (t) return t;
  }
  return null;
}

export async function fetchTitle(url, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      signal: ctrl.signal,
      headers: { 'user-agent': 'x0172-internal-link-anchor/1.0' },
    });
    if (!res || !res.ok) return null;
    const html = await res.text();
    return parseHtmlTitle(html);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ── URL 分類・解決 ──────────────────────────────────────────────

export function classifyUrl(url) {
  if (/^https?:\/\//i.test(url)) return 'external';
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return 'other'; // mailto:, tel:, data: 等
  return 'local';
}

function stripHashAndQuery(url) {
  return url.split('#')[0].split('?')[0];
}

export function resolveLocalPath(url, baseDir, rootDir) {
  const clean = stripHashAndQuery(url);
  if (!clean) return null;
  if (clean.startsWith('/')) return path.join(rootDir, clean.replace(/^\/+/, ''));
  return path.resolve(baseDir, clean);
}

function normalizeTitleMap(raw) {
  const map = new Map();
  if (!raw || typeof raw !== 'object') return map;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim()) map.set(k, v.trim());
    else if (v && typeof v === 'object' && typeof v.title === 'string' && v.title.trim()) {
      map.set(k, v.title.trim());
    }
  }
  return map;
}

export function loadTitleMap(file) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  return normalizeTitleMap(json);
}

/**
 * URL からタイトルを解決する。
 * @returns {Promise<{resolved:boolean, title:string|null, kind:string, reason?:string}>}
 */
export async function resolveTitle(url, ctx, cache) {
  const key = url;
  if (cache && cache.has(key)) return cache.get(key);

  let result;
  const kind = classifyUrl(url);

  if (kind === 'other') {
    result = { resolved: false, title: null, kind, reason: 'unsupported-protocol' };
  } else if (kind === 'local') {
    const target = resolveLocalPath(url, ctx.baseDir, ctx.rootDir);
    const ext = target ? path.extname(target).toLowerCase() : '';
    if (!target || !MARKDOWN_EXT.has(ext)) {
      result = { resolved: false, title: null, kind: 'local', reason: 'not-markdown' };
    } else if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      result = { resolved: false, title: null, kind: 'local', reason: 'missing-target' };
    } else {
      let title = null;
      try {
        title = extractTitle(fs.readFileSync(target, 'utf8'));
      } catch {
        title = null;
      }
      result = title
        ? { resolved: true, title, kind: 'local' }
        : { resolved: false, title: null, kind: 'local', reason: 'no-title' };
    }
  } else {
    // external
    if (ctx.titleMap && ctx.titleMap.has(url)) {
      result = { resolved: true, title: ctx.titleMap.get(url), kind: 'external' };
    } else if (ctx.fetchTitle) {
      const title = await fetchTitle(url, ctx.fetchImpl);
      result = title
        ? { resolved: true, title, kind: 'external' }
        : { resolved: false, title: null, kind: 'external', reason: 'fetch-failed' };
    } else {
      result = { resolved: false, title: null, kind: 'external', reason: 'no-title-map' };
    }
  }

  if (cache) cache.set(key, result);
  return result;
}

// ── 変換 ────────────────────────────────────────────────────────

function inlineCodeRanges(line) {
  const ranges = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      let j = i;
      while (line[j] === '`') j++;
      const ticks = line.slice(i, j);
      const close = line.indexOf(ticks, j);
      if (close === -1) break;
      ranges.push([i, close + ticks.length]);
      i = close + ticks.length;
    } else {
      i++;
    }
  }
  return ranges;
}

function inRanges(index, ranges) {
  return ranges.some(([s, e]) => index >= s && index < e);
}

/** リンクの前に文脈テキストがあるか（行頭・箇条書き記号のみなら false）。 */
export function hasLeadingContext(linePrefix) {
  const stripped = linePrefix
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/^\s*>\s*/, '')
    .trim();
  return stripped.length > 0;
}

export function buildAnchor(title, leadingContext) {
  const clean = String(title).replace(/\s+/g, ' ').trim();
  return leadingContext ? clean : `${DETAIL_PREFIX}${clean}`;
}

/**
 * 1 ファイル分の Markdown を変換する。
 * @returns {Promise<{content:string, changes:Array}>}
 */
export async function transformMarkdown(content, options = {}) {
  const ctx = {
    rootDir: options.rootDir || process.cwd(),
    baseDir: options.baseDir || options.rootDir || process.cwd(),
    titleMap: options.titleMap || new Map(),
    fetchTitle: !!options.fetchTitle,
    fetchImpl: options.fetchImpl,
  };
  const cache = new Map();
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const changes = [];

  let fence = null;
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln];
    const trimmedStart = line.trimStart();

    if (fence) {
      if (trimmedStart.startsWith(fence)) fence = null;
      continue;
    }
    if (trimmedStart.startsWith('```') || trimmedStart.startsWith('~~~')) {
      fence = trimmedStart.slice(0, 3);
      continue;
    }

    if (!line.includes(DETAIL_ANCHOR)) continue;

    const codeRanges = inlineCodeRanges(line);
    let replaced = '';
    let cursor = 0;
    let matched = false;
    LINK_RE.lastIndex = 0;
    let m;
    while ((m = LINK_RE.exec(line)) !== null) {
      if (inRanges(m.index, codeRanges)) continue;
      const rawUrl = m[1];
      const url = rawUrl.startsWith('<') && rawUrl.endsWith('>') ? rawUrl.slice(1, -1) : rawUrl;
      const titlePart = m[2] || '';
      const prefix = line.slice(0, m.index);
      const leading = hasLeadingContext(prefix);

      const resolved = await resolveTitle(url, ctx, cache);
      if (!resolved.resolved) {
        changes.push({
          line: ln + 1,
          url,
          kind: resolved.kind,
          resolved: false,
          reason: resolved.reason,
          title: null,
          newAnchor: null,
          before: m[0],
          after: null,
        });
        continue;
      }

      const newAnchor = buildAnchor(resolved.title, leading);
      const replacement = `[${newAnchor}](${rawUrl}${titlePart})`;
      replaced += line.slice(cursor, m.index) + replacement;
      cursor = m.index + m[0].length;
      matched = true;

      changes.push({
        line: ln + 1,
        url,
        kind: resolved.kind,
        resolved: true,
        reason: null,
        title: resolved.title,
        newAnchor,
        before: m[0],
        after: replacement,
      });
    }

    if (matched) {
      replaced += line.slice(cursor);
      lines[ln] = replaced;
    }
  }

  return { content: lines.join(eol), changes };
}

// ── ファイル走査 ────────────────────────────────────────────────

export function scanMarkdownFiles(rootDir) {
  const files = [];
  const stack = [rootDir];
  const skipDirs = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor']);

  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) stack.push(full);
      } else if (entry.isFile() && MARKDOWN_EXT.has(path.extname(entry.name).toLowerCase())) {
        files.push(full);
      }
    }
  }
  return files.sort();
}

// ── レポート ────────────────────────────────────────────────────

export function toCsv(report) {
  const header = ['file', 'line', 'url', 'kind', 'resolved', 'reason', 'title', 'new_anchor'];
  const rows = [header.join(',')];
  for (const c of report.changes) {
    const cells = [
      c.file,
      String(c.line),
      c.url,
      c.kind,
      String(c.resolved),
      c.reason || '',
      c.title || '',
      c.newAnchor || '',
    ].map((v) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    });
    rows.push(cells.join(','));
  }
  return rows.join('\n');
}

/**
 * ディレクトリを走査して変換レポートを作る。
 * @returns {Promise<object>}
 */
export async function run(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const mode = options.mode || 'dry-run';
  const files = scanMarkdownFiles(rootDir);
  const titleMap = options.titleMap || new Map();

  const report = {
    root: rootDir,
    mode,
    scanned_files: files.length,
    files_with_changes: 0,
    total_changes: 0,
    applied: 0,
    changes: [],
    unresolved: [],
  };

  for (const file of files) {
    let original;
    try {
      original = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (!original.includes(DETAIL_ANCHOR)) continue;

    const { content, changes } = await transformMarkdown(original, {
      rootDir,
      baseDir: path.dirname(file),
      titleMap,
      fetchTitle: options.fetchTitle,
      fetchImpl: options.fetchImpl,
    });

    if (!changes.length) continue;

    let fileChanged = false;
    for (const c of changes) {
      const entry = { file: path.relative(rootDir, file) || path.basename(file), ...c };
      report.changes.push(entry);
      if (!c.resolved) {
        report.unresolved.push(entry);
        continue;
      }
      fileChanged = true;
    }

    if (fileChanged) {
      report.files_with_changes++;
      if (mode === 'apply' && content !== original) {
        fs.writeFileSync(file, content, 'utf8');
        report.applied++;
      }
    }
  }

  report.total_changes = report.changes.filter((c) => c.resolved).length;
  return report;
}

// ── CLI ─────────────────────────────────────────────────────────

function parseArgs(argv) {
  const opts = {
    rootDir: null,
    mode: 'dry-run',
    format: 'json',
    out: null,
    titleMapFile: null,
    fetchTitle: false,
    help: false,
  };
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--dry-run':
        opts.mode = 'dry-run';
        break;
      case '--apply':
        opts.mode = 'apply';
        break;
      case '--report':
        opts.mode = 'report';
        break;
      case '--fetch-title':
        opts.fetchTitle = true;
        break;
      case '--format':
        opts.format = argv[++i] || 'json';
        break;
      case '--out':
        opts.out = argv[++i] || null;
        break;
      case '--title-map':
        opts.titleMapFile = argv[++i] || null;
        break;
      case '--help':
      case '-h':
        opts.help = true;
        break;
      default:
        if (a.startsWith('-')) {
          // 未知のフラグは無視せずエラー
          throw new Error(`Unknown option: ${a}`);
        }
        positional.push(a);
    }
  }
  opts.rootDir = positional[0] || process.cwd();
  return opts;
}

function printHuman(report) {
  const lines = [];
  lines.push(`root: ${report.root}`);
  lines.push(`mode: ${report.mode}`);
  lines.push(`scanned: ${report.scanned_files} files / ${report.total_changes} replaceable links`);

  for (const c of report.changes) {
    if (c.resolved) {
      lines.push(`  ${c.file}:${c.line}  ${c.before}  ->  ${c.after}`);
    } else {
      lines.push(`  ${c.file}:${c.line}  [skip:${c.reason}]  ${c.before}`);
    }
  }
  if (report.mode === 'apply') {
    lines.push(`applied: ${report.applied} files`);
  }
  return lines.join('\n');
}

function emit(report, opts) {
  let text;
  if (opts.mode === 'report') {
    text = opts.format === 'csv' ? toCsv(report) : JSON.stringify(report, null, 2);
  } else {
    text = printHuman(report);
  }

  if (opts.out) {
    fs.writeFileSync(opts.out, text.endsWith('\n') ? text : text + '\n', 'utf8');
  } else {
    process.stdout.write(text + '\n');
  }
}

async function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
    return;
  }

  if (opts.help) {
    console.error(
      'Usage: node tools/x0172-internal-link-anchor.mjs <dir> [--dry-run|--apply|--report] [--format json|csv] [--out file] [--title-map file] [--fetch-title]'
    );
    return;
  }

  let titleMap = new Map();
  if (opts.titleMapFile) {
    try {
      titleMap = loadTitleMap(opts.titleMapFile);
    } catch (err) {
      console.error(`Failed to load --title-map: ${err.message}`);
      process.exitCode = 2;
      return;
    }
  }

  const report = await run({
    rootDir: opts.rootDir,
    mode: opts.mode,
    titleMap,
    fetchTitle: opts.fetchTitle,
  });

  emit(report, opts);
}

if (isEntry(import.meta.url)) {
  main();
}

export { DETAIL_ANCHOR, DETAIL_PREFIX, LINK_RE, normalizeTitleMap };
