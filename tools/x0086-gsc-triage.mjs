#!/usr/bin/env node
/**
 * x0086-gsc-triage.mjs — X-0086: GSC減クリック20分トリアージと15質問スコアボード
 *
 * Search Console の「比較」で 12/8 前後（例: 11/10〜12/7 vs 12/8〜12/12）の
 * ページ別クリックを2つのCSVで書き出し、減クリック上位10ページを
 * 「自社しか書けない証明（施工写真・実績）」の有無で3分類する。
 * 15質問スコアボードは、AI検索（ChatGPT・Gemini・Perplexity）に買い手質問15個を
 * 投げた結果CSVを集計する。
 *
 * 使い方:
 *   node tools/x0086-gsc-triage.mjs triage \
 *     --before seo/data/x0086-gsc-before.csv --after seo/data/x0086-gsc-after.csv \
 *     [--proof seo/data/x0086-booth-pages-proof.csv] [--top 10] [--out ai-visibility/x0086/triage.md]
 *   node tools/x0086-gsc-triage.mjs scoreboard \
 *     --results ai-visibility/x0086/x0086-scoreboard-results.csv \
 *     [--out ai-visibility/x0086/scoreboard.md]
 *   node tools/x0086-gsc-triage.mjs verify \
 *     --triage ai-visibility/x0086/triage.md \
 *     --results ai-visibility/x0086/x0086-scoreboard-results.csv \
 *     [--questions 15] [--top 10]
 *
 * 3分類（証明フラグCSVの列: url,施工写真,実績,機械可読。値は yes/no/unknown）:
 *   A 自社証明あり（施工写真・実績が揃い機械可読）→ AI引用の資産。構造化・alt整備のみ
 *   B 自社証明なし（他社でも書ける汎用ページ）  → 施工写真・実績への差し替え対象
 *   C 証明はあるが機械可読でない（alt無し等）  → 修正でAへ移行できる最優先ページ
 *   未照会 = 証明フラグCSVに該当URLが無い（施工写真・実績を確認していない）
 *
 * GSC CSV は UI 書き出しの列名（ページ/クリック数 または page/clicks）両方に対応する。
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const CATEGORIES = ['A', 'B', 'C', '未照会'];

// ---- CSV（引用符つきフィールド対応の最小パーサ） ----
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  // 空行・ヘッダ行の空白を除去したもの
  return rows.filter(r => r.length > 1 || (r[0] && r[0].trim() !== ''));
}

function pickCol(headers, candidates) {
  const h = headers.map(x => String(x).trim().toLowerCase());
  for (const c of candidates) {
    const idx = h.indexOf(String(c).trim().toLowerCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

/** GSC書き出しCSV読み込み → { url: clicks }（数値化できない行は0扱い） */
export function loadGscClicks(csvText) {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return {};
  const headers = rows[0];
  const urlIdx = pickCol(headers, ['ページ', 'page', 'url']);
  const clickIdx = pickCol(headers, ['クリック数', 'クリック', 'clicks', 'click']);
  const out = {};
  if (urlIdx === -1) return out;
  for (const r of rows.slice(1)) {
    const url = String(r[urlIdx] || '').trim();
    if (!url) continue;
    const raw = clickIdx === -1 ? '0' : String(r[clickIdx] || '0');
    const n = Number(raw.replace(/[,，]/g, '').trim());
    out[url] = Number.isFinite(n) ? n : 0;
  }
  return out;
}

/** 証明フラグCSV読み込み → { url: {photos, cases, readable} } */
export function loadProofFlags(csvText) {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return {};
  const headers = rows[0].map(x => String(x).trim());
  const idxOf = (names) => {
    for (const n of names) {
      const i = headers.findIndex(h => h.toLowerCase() === n.toLowerCase());
      if (i !== -1) return i;
    }
    return -1;
  };
  const urlI = idxOf(['url', 'URL', 'ページ']);
  const phI = idxOf(['施工写真', 'photos']);
  const caI = idxOf(['実績', 'cases']);
  const rdI = idxOf(['機械可読', 'readable']);
  const out = {};
  for (const r of rows.slice(1)) {
    const url = String(r[urlI] || '').trim();
    if (!url) continue;
    const v = (i) => (String(r[i] || 'unknown').trim().toLowerCase() === 'yes');
    out[url] = {
      photos: phI === -1 ? 'unknown' : v(phI) ? 'yes' : 'no',
      cases: caI === -1 ? 'unknown' : v(caI) ? 'yes' : 'no',
      readable: rdI === -1 ? 'unknown' : v(rdI) ? 'yes' : 'no',
    };
  }
  return out;
}

/** 証明フラグから3分類（A/B/C）を決める。フラグが無い行は「未照会」 */
export function classify(proof) {
  if (!proof) return '未照会';
  const hasProof = proof.photos === 'yes' || proof.cases === 'yes';
  if (!hasProof) {
    if (proof.photos === 'no' && proof.cases === 'no') return 'B';
    return '未照会';
  }
  if (proof.readable === 'yes') return 'A';
  if (proof.readable === 'no') return 'C';
  return '未照会';
}

/**
 * 減クリック上位のトリアージ行を作る。
 * before/after: { url: clicks }、proofMap: loadProofFlags の戻り値
 * 戻り値: 減少量降順（減ったページのみ）topN 件
 */
export function triage(before, after, proofMap, topN = 10) {
  const urls = new Set([...Object.keys(before), ...Object.keys(after)]);
  const rows = [];
  for (const url of urls) {
    const b = before[url] ?? 0;
    const a = after[url] ?? 0;
    const delta = a - b;
    if (delta >= 0) continue; // 減っていないページは対象外
    const proof = proofMap[url];
    rows.push({ url, before: b, after: a, delta, category: classify(proof) });
  }
  rows.sort((x, y) => x.delta - y.delta); // 減少量が大きい順
  return rows.slice(0, topN);
}

export function renderTriageMarkdown(rows, beforeLabel, afterLabel) {
  const lines = [
    `# X-0086 減クリックトリアージ（${beforeLabel} → ${afterLabel}）`,
    '',
    '| ページ | 前期間 | 後期間 | 増減 | 分類 |',
    '|---|---|---|---|---|',
  ];
  for (const r of rows) {
    lines.push(`| ${r.url} | ${r.before} | ${r.after} | ${r.delta} | ${r.category} |`);
  }
  lines.push('');
  lines.push('分類: A=自社証明あり（機械可読）/ B=自社証明なし（汎用）/ C=証明あるが機械可読でない / 未照会=証明フラグ未確認');
  return lines.join('\n') + '\n';
}

/** スコアボード結果CSV読み込み → 行の配列 */
export function loadScoreboardResults(csvText) {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map(x => String(x).trim());
  const idx = (names) => {
    for (const n of names) {
      const i = headers.findIndex(h => h.toLowerCase() === n.toLowerCase());
      if (i !== -1) return i;
    }
    return -1;
  };
  const qI = idx(['question_no', 'no']);
  const qtI = idx(['question', '質問']);
  const eI = idx(['engine', 'エンジン']);
  const oI = idx(['orgiast_listed', '指名・引用']);
  const uI = idx(['orgiast_url', 'url']);
  const cI = idx(['cited_domains', '引用サイト']);
  return rows.slice(1).map(r => ({
    question_no: qI === -1 ? '' : String(r[qI] || '').trim(),
    question: qtI === -1 ? '' : String(r[qtI] || '').trim(),
    engine: eI === -1 ? '' : String(r[eI] || '').trim(),
    orgiast_listed: oI === -1 ? '' : String(r[oI] || '').trim().toLowerCase(),
    orgiast_url: uI === -1 ? '' : String(r[uI] || '').trim(),
    cited_domains: cI === -1 ? '' : String(r[cI] || '').trim(),
  })).filter(r => r.question || r.engine);
}

/** エンジン別の指名・引用率と、よく引用されるドメインを集計 */
export function summarizeScoreboard(resultRows) {
  const byEngine = {};
  const domainCount = {};
  for (const r of resultRows) {
    const e = r.engine || '(unknown)';
    byEngine[e] ??= { total: 0, listed: 0, measured: 0 };
    byEngine[e].total++;
    if (r.orgiast_listed === 'yes' || r.orgiast_listed === 'no') byEngine[e].measured++;
    if (r.orgiast_listed === 'yes') byEngine[e].listed++;
    for (const d of r.cited_domains.split(/[|、,]/).map(s => s.trim()).filter(Boolean)) {
      domainCount[d] = (domainCount[d] || 0) + 1;
    }
  }
  const questions = new Set(resultRows.map(r => r.question_no || r.question).filter(Boolean));
  return { byEngine, domainCount, questionCount: questions.size };
}

export function renderScoreboardMarkdown(summary) {
  const lines = ['# X-0086 15質問スコアボード', '', '| エンジン | 質問数 | 測定済み | 指名・引用あり | 率(測定済み中) |', '|---|---|---|---|---|'];
  for (const [engine, s] of Object.entries(summary.byEngine)) {
    const rate = s.measured ? (s.listed / s.measured * 100).toFixed(1) : '0.0';
    lines.push(`| ${engine} | ${s.total} | ${s.measured} | ${s.listed} | ${rate}% |`);
  }
  lines.push('', `質問数（ユニーク）: ${summary.questionCount}`, '', 'よく引用・指名されるドメイン:', '');
  const top = Object.entries(summary.domainCount).sort((a, b) => b[1] - a[1]).slice(0, 10);
  for (const [d, n] of top) lines.push(`- ${d} (${n})`);
  return lines.join('\n') + '\n';
}

/** 稼働確認: トリアージ出力とスコアボード結果を読み戻して検査する */
export function verifyReadback(triageMd, resultRows, { questions = 15, top = 10 } = {}) {
  const failures = [];
  const passes = [];
  const tableRows = triageMd.split('\n').filter(l => l.startsWith('| http'));
  if (tableRows.length === 0) passes.push('トリアージ表: 行あり');
  else {
    if (tableRows.length <= top) passes.push(`トリアージ表: ${tableRows.length}行（上限${top}以下）`);
    else failures.push(`トリアージ表: ${tableRows.length}行 > 上限${top}`);
    const bad = tableRows.filter(l => {
      const cat = l.trim().replace(/^\|/, '').split('|').pop().trim();
      return !CATEGORIES.includes(cat);
    });
    if (bad.length === 0) passes.push(`トリアージ表: 全行の分類が A/B/C/未照会`);
    else failures.push(`トリアージ表: 分類不能の行 ${bad.length}件`);
  }
  const summary = summarizeScoreboard(resultRows);
  if (summary.questionCount === questions) passes.push(`スコアボード: 質問${questions}件すべて結果行あり`);
  else failures.push(`スコアボード: 質問${summary.questionCount}件（期待値${questions}）`);
  const unknowns = resultRows.filter(r => r.orgiast_listed === 'unknown').length;
  const noVerdict = resultRows.filter(r => !['yes', 'no', 'unknown'].includes(r.orgiast_listed));
  if (noVerdict.length === 0) {
    passes.push(`スコアボード: 全${resultRows.length}行に判定あり（測定済み${resultRows.length - unknowns}・unknown ${unknowns}）`);
  } else {
    failures.push(`スコアボード: 判定無し ${noVerdict.length}行`);
  }
  return { passes, failures };
}

// ---- CLI ----
function usage(exitCode) {
  const u = [
    'Usage:',
    '  node tools/x0086-gsc-triage.mjs triage --before <前.csv> --after <後.csv> [--proof <証明.csv>] [--top 10] [--out <md>]',
    '  node tools/x0086-gsc-triage.mjs scoreboard --results <結果.csv> [--out <md>]',
    '  node tools/x0086-gsc-triage.mjs verify --triage <md> --results <結果.csv> [--questions 15] [--top 10]',
  ];
  console.error(u.join('\n'));
  process.exit(exitCode);
}

function readIfExists(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

function cliMain() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const opt = {};
  for (let i = 1; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { opt[key] = next; i++; }
      else opt[key] = 'true';
    }
  }
  if (cmd === 'triage') {
    const beforeText = opt.before ? fs.readFileSync(opt.before, 'utf8') : usage(2);
    const afterText = opt.after ? fs.readFileSync(opt.after, 'utf8') : usage(2);
    const proofText = readIfExists(opt.proof || '');
    const top = Number(opt.top || 10);
    const rows = triage(loadGscClicks(beforeText), loadGscClicks(afterText),
      proofText ? loadProofFlags(proofText) : {}, top);
    const md = renderTriageMarkdown(rows, opt.beforeLabel || opt.before, opt.afterLabel || opt.after);
    if (opt.out) fs.mkdirSync(path.dirname(opt.out), { recursive: true });
    if (opt.out) fs.writeFileSync(opt.out, md, 'utf8');
    else process.stdout.write(md);
    console.error(`triage: ${rows.length}行（減クリック上位${top}）${opt.out ? `-> ${opt.out}` : ''}`);
    return 0;
  }
  if (cmd === 'scoreboard') {
    const text = opt.results ? fs.readFileSync(opt.results, 'utf8') : usage(2);
    const md = renderScoreboardMarkdown(summarizeScoreboard(loadScoreboardResults(text)));
    if (opt.out) fs.mkdirSync(path.dirname(opt.out), { recursive: true });
    if (opt.out) fs.writeFileSync(opt.out, md, 'utf8');
    else process.stdout.write(md);
    return 0;
  }
  if (cmd === 'verify') {
    const md = opt.triage ? fs.readFileSync(opt.triage, 'utf8') : usage(2);
    const text = opt.results ? fs.readFileSync(opt.results, 'utf8') : usage(2);
    const res = verifyReadback(md, loadScoreboardResults(text),
      { questions: Number(opt.questions || 15), top: Number(opt.top || 10) });
    for (const p of res.passes) console.log(`PASS ${p}`);
    for (const f of res.failures) console.log(`FAIL ${f}`);
    return res.failures.length === 0 ? 0 : 1;
  }
  usage(2);
  return 2;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) process.exit(cliMain());
