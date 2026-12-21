#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS_FILE = path.join(ROOT, 'config', 'llmo-prompt-targets.json');
const LEDGER_FILE = path.join(ROOT, 'seo', 'data', 'llmo-prompt-ledger.json');

const USAGE = `LLMOプロンプト選定・週次計測

使い方:
  node tools/llmo-prompt-tracker.mjs --list [--kind generic|branded] [--tier small|middle|big] [--json]
  node tools/llmo-prompt-tracker.mjs --select-small [--limit 5] [--json]
  node tools/llmo-prompt-tracker.mjs --check
  node tools/llmo-prompt-tracker.mjs --import <csv> [--week 2026-W52] [--apply]
  node tools/llmo-prompt-tracker.mjs --report [--week 2026-W52] [--output <path>] [--json]
  node tools/llmo-prompt-tracker.mjs --set-condition <promptId> <conditionKey> --evidence <url> [--undone]
  node tools/llmo-prompt-tracker.mjs --help
`;

export function loadTargets(filePath) {
  const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  for (const key of ['version', 'site', 'policy', 'tierRules', 'conditions', 'prompts']) {
    if (value[key] === undefined) throw new Error(`必須キーがありません: ${key}`);
  }
  if (!Array.isArray(value.conditions) || !Array.isArray(value.prompts)) throw new Error('conditions/prompts は配列が必要です');
  return value;
}

export function classifyTier(volume, tierRules) {
  if (typeof volume !== 'number' || !Number.isFinite(volume)) return 'small';
  if (volume >= tierRules.big) return 'big';
  if (volume >= tierRules.middle) return 'middle';
  return 'small';
}

export function stanceFor(kind, policy) {
  if (kind === 'branded') return policy?.branded || 'defend';
  if (kind === 'generic') return policy?.generic || 'attack';
  return 'attack';
}

export function conditionCoverage(prompt, conditions) {
  const total = conditions.length;
  const done = conditions.filter(({ key }) => prompt.conditions?.[key]?.done === true).length;
  return { done, total, ratio: total ? Number((done / total).toFixed(2)) : 0 };
}

export function readinessScore(prompt, conditions) {
  const totalWeight = conditions.reduce((sum, item) => sum + (Number(item.weight) || 0), 0);
  if (!totalWeight) return 0;
  const doneWeight = conditions.reduce((sum, item) => sum + (prompt.conditions?.[item.key]?.done ? (Number(item.weight) || 0) : 0), 0);
  return Math.round(doneWeight / totalWeight * 100);
}

export function missingConditions(prompt, conditions) {
  return conditions.filter(({ key }) => prompt.conditions?.[key]?.done !== true).map(({ key, label }) => ({ key, label }));
}

export function selectSmallPrompts(targets, { limit = 5 } = {}) {
  return targets.prompts.filter(p => p.kind === 'generic' && p.tier === 'small')
    .sort((a, b) => (a.priority - b.priority) || (readinessScore(a, targets.conditions) - readinessScore(b, targets.conditions)))
    .slice(0, Math.max(0, limit));
}

function parseCSVLine(line) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; } else quoted = !quoted;
    } else if (ch === ',' && !quoted) { cells.push(value); value = ''; } else value += ch;
  }
  cells.push(value);
  return cells.map(cell => cell.trim());
}

function numberOrNull(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const parsed = Number(String(value).replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseAhrefsPromptCsv(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) return [];
  const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase());
  const find = names => headers.findIndex(h => names.map(n => n.toLowerCase()).includes(h));
  const indexes = {
    prompt: find(['Keyword', 'Prompt', 'Query']), volume: find(['Volume', 'Search volume']),
    position: find(['Position', 'Rank']), mentions: find(['Mentions', 'Citations', 'Brand mentions']),
    url: find(['URL', 'Target URL']), date: find(['Date', 'Week']),
  };
  if (indexes.prompt < 0) return [];
  return lines.slice(1).map(parseCSVLine).filter(cells => cells[indexes.prompt]?.trim()).map(cells => ({
    prompt: cells[indexes.prompt], volume: numberOrNull(cells[indexes.volume]),
    position: numberOrNull(cells[indexes.position]), mentions: numberOrNull(cells[indexes.mentions]),
    url: indexes.url >= 0 ? (cells[indexes.url] || '') : '', date: indexes.date >= 0 ? (cells[indexes.date] || '') : '',
  }));
}

function normalizePrompt(value) {
  return String(value).normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
}

export function matchMeasurements(targets, rows) {
  const byText = new Map(targets.prompts.map(prompt => [normalizePrompt(prompt.text), prompt]));
  const matched = [];
  const unmatched = [];
  for (const row of rows) {
    const prompt = byText.get(normalizePrompt(row.prompt));
    if (prompt) matched.push({ id: prompt.id, row }); else unmatched.push(row);
  }
  return { matched, unmatched };
}

export function buildSnapshot(targets, rows, { week, source }) {
  const matched = new Map(matchMeasurements(targets, rows).matched.map(item => [item.id, item.row]));
  return {
    week, source, capturedAt: new Date().toISOString(), site: targets.site,
    entries: targets.prompts.map(prompt => {
      const row = matched.get(prompt.id);
      return {
        id: prompt.id, text: prompt.text, kind: prompt.kind, tier: prompt.tier,
        stance: stanceFor(prompt.kind, targets.policy), volume: row?.volume ?? null,
        position: row?.position ?? null, mentions: row?.mentions ?? null,
        coverage: conditionCoverage(prompt, targets.conditions), readiness: readinessScore(prompt, targets.conditions),
      };
    }),
  };
}

export function weeklyDelta(prevSnapshot, currSnapshot) {
  const previous = new Map((prevSnapshot?.entries || []).map(entry => [entry.id, entry]));
  return currSnapshot.entries.map(curr => {
    const prev = previous.get(curr.id);
    const metric = key => ({ prev: prev?.[key] ?? null, curr: curr[key] ?? null,
      delta: prev?.[key] == null || curr[key] == null ? null : curr[key] - prev[key] });
    return { id: curr.id, text: curr.text, position: metric('position'), mentions: metric('mentions'), readiness: metric('readiness') };
  });
}

export function appendSnapshot(ledger, snapshot) {
  if (snapshot.source === 'dry-run') return ledger;
  const result = structuredClone(ledger);
  const index = result.snapshots.findIndex(item => item.week === snapshot.week && item.source === snapshot.source);
  if (index >= 0) result.snapshots[index] = snapshot; else result.snapshots.push(snapshot);
  return result;
}

function shown(value) { return value == null ? '未計測' : String(value); }
function deltaShown(metric) { return metric.delta == null ? '未計測' : `${metric.delta > 0 ? '+' : ''}${metric.delta}`; }

export function buildWeeklyReport(targets, snapshot, delta) {
  const selected = selectSmallPrompts(targets, { limit: 6 });
  const lines = [`# LLMOプロンプト週次レポート — ${snapshot.week}`, '', '## 1. サマリ', '',
    `- 対象: ${snapshot.entries.length}件`, `- データソース: ${snapshot.source}`, `- サイト: ${snapshot.site}`, '',
    '## 2. 攻める一般スモールの優先順', '', '| 優先 | プロンプト | volume | 準備度 |', '|---:|---|---:|---:|'];
  for (const prompt of selected) {
    const entry = snapshot.entries.find(item => item.id === prompt.id);
    const volume = prompt.volumeSource === 'estimate' ? `${prompt.volume} (推定)` : shown(entry?.volume);
    lines.push(`| ${prompt.priority} | ${prompt.text} | ${volume} | ${entry?.readiness ?? 0} |`);
  }
  lines.push('', '## 3. 充足条件マトリクス', '', `| プロンプト | ${targets.conditions.map(c => c.label).join(' | ')} |`, `|---|${targets.conditions.map(() => '---').join('|')}|`);
  for (const prompt of targets.prompts) lines.push(`| ${prompt.text} | ${targets.conditions.map(c => prompt.conditions?.[c.key]?.done ? '済' : '未').join(' | ')} |`);
  lines.push('', '## 4. 週次差分', '', '| プロンプト | 順位 | 順位差 | 言及 | 言及差 | 準備度差 |', '|---|---:|---:|---:|---:|---:|');
  for (const item of delta) lines.push(`| ${item.text} | ${shown(item.position.curr)} | ${deltaShown(item.position)} | ${shown(item.mentions.curr)} | ${deltaShown(item.mentions)} | ${deltaShown(item.readiness)} |`);
  lines.push('', '## 5. 次の一手', '');
  for (const prompt of selected) {
    const missing = missingConditions(prompt, targets.conditions);
    lines.push(`- **${prompt.text}**: ${missing.length ? missing.map(item => `${item.label}を確認・充足する`).join('、') : '4条件を維持し週次計測する'}`);
  }
  lines.push('');
  return lines.join('\n');
}

export function formatCheck(env) {
  const hasApiKey = Boolean(env.AHREFS_API_KEY?.trim());
  return { hasApiKey, mode: 'manual-import', message: `API鍵: ${hasApiKey ? 'あり' : 'なし'}。現在は手動CSVインポート経路です。` };
}

function parseArgs(argv) {
  const args = argv.slice(2); const opts = { args };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['--kind', '--tier', '--limit', '--week', '--output', '--evidence'].includes(arg)) opts[arg.slice(2)] = args[++i];
    else if (['--list', '--select-small', '--check', '--report', '--json', '--apply', '--undone', '--help'].includes(arg)) opts[arg.slice(2).replace('-', '')] = true;
    else if (arg === '--import') opts.import = args[++i];
    else if (arg === '--set-condition') { opts.setCondition = [args[++i], args[++i]]; }
  }
  return opts;
}

function loadLedger() { return fs.existsSync(LEDGER_FILE) ? JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8')) : { version: 1, snapshots: [] }; }
function currentWeek() {
  const date = new Date(); const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); const year = d.getUTCFullYear();
  const first = new Date(Date.UTC(year, 0, 1)); return `${year}-W${String(Math.ceil((((d - first) / 86400000) + 1) / 7)).padStart(2, '0')}`;
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help || process.argv.length === 2) { process.stdout.write(USAGE); return; }
  const targets = loadTargets(TARGETS_FILE);
  if (opts.list) {
    const prompts = targets.prompts.filter(p => (!opts.kind || p.kind === opts.kind) && (!opts.tier || p.tier === opts.tier));
    process.stdout.write(opts.json ? `${JSON.stringify(prompts, null, 2)}\n` : prompts.map(p => `${p.id}\t${p.kind}/${p.tier}\t${p.text}`).join('\n') + '\n'); return;
  }
  if (opts.selectsmall) {
    const prompts = selectSmallPrompts(targets, { limit: Number(opts.limit || 5) });
    process.stdout.write(opts.json ? `${JSON.stringify(prompts, null, 2)}\n` : prompts.map(p => `${p.priority}. ${p.text}`).join('\n') + '\n'); return;
  }
  if (opts.check) { const check = formatCheck(process.env); process.stdout.write(`${check.message}\n`); return; }
  if (opts.setCondition) {
    const [id, key] = opts.setCondition; const prompt = targets.prompts.find(p => p.id === id);
    if (!prompt) throw new Error(`promptId が見つかりません: ${id}`);
    if (!targets.conditions.some(c => c.key === key)) throw new Error(`conditionKey が見つかりません: ${key}`);
    if (!opts.undone && !opts.evidence) throw new Error('--evidence は必須です');
    prompt.conditions[key] = { done: !opts.undone, evidence: opts.undone ? '' : opts.evidence, checkedAt: new Date().toISOString().slice(0, 10) };
    targets.updatedAt = new Date().toISOString().slice(0, 10); fs.writeFileSync(TARGETS_FILE, `${JSON.stringify(targets, null, 2)}\n`); return;
  }
  const ledger = loadLedger(); const week = opts.week || currentWeek();
  if (opts.import) {
    const rows = parseAhrefsPromptCsv(fs.readFileSync(path.resolve(opts.import), 'utf8'));
    const source = opts.apply ? 'ahrefs-csv' : 'dry-run'; const snapshot = buildSnapshot(targets, rows, { week, source });
    const previous = [...ledger.snapshots].filter(s => s.week < week).sort((a, b) => b.week.localeCompare(a.week))[0];
    const delta = weeklyDelta(previous, snapshot); process.stdout.write(buildWeeklyReport(targets, snapshot, delta));
    if (opts.apply) { fs.mkdirSync(path.dirname(LEDGER_FILE), { recursive: true }); fs.writeFileSync(LEDGER_FILE, `${JSON.stringify(appendSnapshot(ledger, snapshot), null, 2)}\n`); }
    return;
  }
  if (opts.report) {
    const snapshot = ledger.snapshots.filter(s => !opts.week || s.week === opts.week).sort((a, b) => b.week.localeCompare(a.week))[0]
      || buildSnapshot(targets, [], { week, source: 'dry-run' });
    const previous = ledger.snapshots.filter(s => s.week < snapshot.week).sort((a, b) => b.week.localeCompare(a.week))[0];
    const delta = weeklyDelta(previous, snapshot); const report = buildWeeklyReport(targets, snapshot, delta);
    if (opts.json) process.stdout.write(`${JSON.stringify({ snapshot, delta }, null, 2)}\n`);
    else if (opts.output) { const output = path.resolve(opts.output); fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, report); process.stdout.write(`${output}\n`); }
    else process.stdout.write(report);
    return;
  }
  throw new Error('サブコマンドを指定してください。--help を参照してください。');
}

if (isEntry(import.meta.url)) {
  try { main(); } catch (error) { process.stderr.write(`エラー: ${error.message}\n`); process.exitCode = 1; }
}
