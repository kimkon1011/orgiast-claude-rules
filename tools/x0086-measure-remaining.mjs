#!/usr/bin/env node
/**
 * x0086-measure-remaining.mjs — X-0086 残12問のスコアボード測定
 *
 * OpenRouter 検索APIを使用して測定済み3問以外の12問を検索し、
 * orgiast.jp の出現有無・引用ドメインを記録して CSV に追記する。
 * 使い方: node tools/x0086-measure-remaining.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const RESULTS_CSV = 'ai-visibility/x0086/x0086-scoreboard-results-20261213.csv';
const REPO_DIR = 'C:\\Users\\test\\.claude\\auto-session-repo';

// 未測定の12問（question_no, question, engine固定）
const REMAINING = [
  { q: 2,  question: '東京 展示会ブース制作会社' },
  { q: 3,  question: '大阪 展示会ブース デザイン 施工' },
  { q: 4,  question: '展示会ブース 費用 相場' },
  { q: 6,  question: '展示会ブース 安く 作る方法' },
  { q: 7,  question: '展示会ブース 短納期 制作' },
  { q: 8,  question: 'リユース 再利用 展示ブース' },
  { q: 9,  question: 'SDGs 環境配慮 展示会ブース' },
  { q: 10, question: '展示会ブース 集客 レイアウト' },
  { q: 11, question: '展示会ブース 工期 発注 タイミング' },
  { q: 12, question: '医療機器 展示会 ブース 注意点' },
  { q: 13, question: '展示会ブース 施工写真 実績' },
  { q: 14, question: '初出展 展示会 準備 流れ' },
];

function parseCsvLine(line) {
  const fields = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { fields.push(field); field = ''; }
    else field += ch;
  }
  fields.push(field);
  return fields;
}

function formatCsvField(val) {
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function extractDomains(urls) {
  const domains = new Set();
  for (const u of urls) {
    try {
      const hostname = new URL(u).hostname;
      if (hostname) domains.add(hostname);
    } catch {}
  }
  return [...domains].sort();
}

function checkOrgiast(urls) {
  const orgiastUrls = urls.filter(u => {
    try { return new URL(u).hostname.includes('orgiast'); }
    catch { return false; }
  });
  return orgiastUrls;
}

async function searchQuestion(q, index, total) {
  const webSearchPath = path.join(REPO_DIR, 'tools', 'web-search.mjs');
  console.error(`[${index + 1}/${total}] Searching: ${q.question}`);
  const start = Date.now();

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const child = spawn('node', [webSearchPath, q.question, '--provider', 'openrouter', '--json', '--timeout', '90'], {
      cwd: REPO_DIR,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => {
      const elapsed = Date.now() - start;
      if (code !== 0) {
        console.error(`[${q.q}] exit ${code}: ${stderr.slice(0, 200)}`);
        resolve({ ...q, orgiast_listed: 'unknown', orgiast_url: '', cited_domains: `(測定失敗: exit ${code} ${elapsed}ms)`, elapsedMs: elapsed, error: stderr.slice(0, 100) });
        return;
      }
      try {
        const result = JSON.parse(stdout);
        const urls = (result.urls || []).map(u => u.url || u).filter(Boolean);
        const domains = extractDomains(urls);
        const orgiastMatches = checkOrgiast(urls);
        const listed = orgiastMatches.length > 0 ? 'yes' : 'no';
        const orgiastUrl = orgiastMatches.length > 0 ? orgiastMatches[0] : '';

        console.error(`[${q.q}] ${listed} / ${domains.length} domains / ${Math.round(elapsed / 1000)}s`);
        resolve({
          ...q,
          orgiast_listed: listed,
          orgiast_url: orgiastUrl,
          cited_domains: domains.join('|'),
          elapsedMs: elapsed,
        });
      } catch (e) {
        console.error(`[${q.q}] parse error: ${e.message}`);
        resolve({ ...q, orgiast_listed: 'unknown', orgiast_url: '', cited_domains: `(測定失敗: ${e.message})`, elapsedMs: elapsed, error: e.message });
      }
    });
    child.on('error', (err) => {
      console.error(`[${q.q}] spawn error: ${err.message}`);
      resolve({ ...q, orgiast_listed: 'unknown', orgiast_url: '', cited_domains: `(spawn失敗: ${err.message})`, orgiast_url: '', elapsedMs: Date.now() - start });
    });
  });
}

async function main() {
  const csvPath = path.join(REPO_DIR, RESULTS_CSV);
  console.error(`Reading: ${csvPath}`);
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const lines = csvText.trimEnd().split('\n');
  const header = lines[0];
  const existingLines = lines.slice(1);

  // Find which questions are already measured
  const measuredNos = new Set();
  for (const l of existingLines) {
    const fields = parseCsvLine(l);
    if (fields.length >= 3) {
      const qno = Number(fields[0]);
      const listed = fields[3].trim().toLowerCase();
      if (listed !== 'unknown' && Number.isFinite(qno)) {
        measuredNos.add(qno);
        console.error(`  Already measured: Q${qno} (${fields[3]})`);
      }
    }
  }

  console.error(`\nAlready measured: ${[...measuredNos].sort().join(', ')}`);

  // Filter to only unmeasured questions
  const toMeasure = REMAINING.filter(r => !measuredNos.has(r.q));
  console.error(`To measure: ${toMeasure.length} questions\n`);

  if (toMeasure.length === 0) {
    console.error('All questions already measured. Skipping search.');
    // Write the existing CSV back (no changes)
    fs.writeFileSync(csvPath, csvText, 'utf8');
    // Still run verify and scoreboard
    return execVerify();
  }

  // Sequential measurements to avoid flooding
  const results = [];
  for (let i = 0; i < toMeasure.length; i++) {
    const r = await searchQuestion(toMeasure[i], i, toMeasure.length);
    results.push(r);
  }

  // Build new CSV content
  const newLines = [];
  for (const l of existingLines) {
    const fields = parseCsvLine(l);
    const qno = Number(fields[0]);
    if (Number.isFinite(qno) && toMeasure.some(r => r.q === qno)) {
      // Replace with measurement result
      const result = results.find(r => r.q === qno);
      if (result && result.orgiast_listed !== 'unknown') {
        const row = [
          String(result.q),
          result.question,
          'google-proxy',
          result.orgiast_listed,
          result.orgiast_url,
          result.cited_domains,
        ];
        newLines.push(row.map(formatCsvField).join(','));
        continue;
      }
    }
    newLines.push(l);
  }

  const newCsv = header + '\n' + newLines.join('\n') + '\n';
  fs.writeFileSync(csvPath, newCsv, 'utf8');

  const measured = results.filter(r => r.orgiast_listed !== 'unknown').length;
  const failed = results.filter(r => r.orgiast_listed === 'unknown').length;
  console.error(`\nResults: ${measured} measured, ${failed} failed`);
  for (const r of results) {
    console.error(`  Q${r.q}: ${r.orgiast_listed} (${r.elapsedMs}ms) domains: ${r.cited_domains.slice(0, 80)}`);
  }

  // Run verify
  await execVerify();
}

async function execVerify() {
  console.error('\n=== Running scoreboard summary ===');
  const scoreboardCmd = 'node';
  const triageMdPath = path.join(REPO_DIR, 'ai-visibility', 'x0086', 'triage.md');
  const scoreboardArgs = [
    path.join(REPO_DIR, 'tools', 'x0086-gsc-triage.mjs'),
    'scoreboard',
    '--results', path.join(REPO_DIR, RESULTS_CSV),
    '--out', path.join(REPO_DIR, 'ai-visibility', 'x0086', 'scoreboard.md'),
  ];
  await new Promise((resolve) => {
    const child = spawn(scoreboardCmd, scoreboardArgs, {
      cwd: REPO_DIR, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', () => {
      console.error(`scoreboard done`);
      resolve();
    });
  });

  // Verify needs triage.md to exist. Create placeholder if missing.
  try { fs.statSync(triageMdPath); } catch {
    fs.writeFileSync(triageMdPath, '# X-0086 減クリックトリアージ（未測定: GSC鍵なし）\n\nトリアージデータなし', 'utf8');
  }

  console.error('\n=== Running verify ===');
  const verifyArgs = [
    path.join(REPO_DIR, 'tools', 'x0086-gsc-triage.mjs'),
    'verify',
    '--triage', triageMdPath,
    '--results', path.join(REPO_DIR, RESULTS_CSV),
  ];
  await new Promise((resolve) => {
    const child = spawn('node', verifyArgs, {
      cwd: REPO_DIR, windowsHide: true, stdio: ['inherit', 'pipe', 'inherit'],
      env: { ...process.env },
    });
    child.on('close', () => {
      resolve();
    });
  });
}

main().catch(err => {
  console.error(`FATAL: ${err.message}`);
  process.exit(1);
});
