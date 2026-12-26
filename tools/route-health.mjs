#!/usr/bin/env node
// route-health.mjs — 依頼経路（keyserve・Gmail送信など）の死活をプローブし、up/down を state に記録する。
// なぜ要るか: 障害（HTTP 500 など）で止まった作業の回復を、人間の記憶ではなく機械測定で捉えるため。
//            followup-ledger の route_ok 検知（lib/conditional-next.mjs）が state.json を読んで再開判定する。
// 方式: config の各経路を1回だけプローブする（--once が既定）。
//   command: cmd を実行し stdout の最終 JSON 行の okJsonPath が true なら ok。終了コードは判定に使わない
//            （keyserve-status は HTTP 500 でも終了コード 0 で終わるため、出力の JSON だけが真実）。
//   http: GET してステータスが expectStatus（既定 200）なら ok。
//   up は minConsecutiveOk（既定 2）連続成功後のみ（フラップ防止）。失敗1回で down。初期値は unknown。
// 使い方:
//   node tools/route-health.mjs [--config <path>] [--state <path>] [--only <id>] [--all-seats]
//     [--once] [--now <ISO>] [--dry-run] [--help]
// 出力: 1行 JSON {ok:true, probed:N, skipped:N, transitions:[{id,from,to,at}]}。
//   config 破損・state 書き込み失敗は理由を印字して exit 1（黙らない）。LLM は使わない。
//   seat が不一致の経路はその PC では探査しない（--all-seats で回避）。
//   秘密値は出力しない（lastDetail は redactSecrets を通し 300 字まで）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { redactSecrets } from './redact-secrets.mjs';
import { isEntry } from './is-entry.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = '使い方: node tools/route-health.mjs [--config <path>] [--state <path>] [--only <id>] [--all-seats] [--once] [--now <ISO>] [--dry-run] [--help]';

// okJsonPath 用に "a.b.c" の形式で入れ子の値を取り出す。
export function getPathValue(obj, dotted) {
  let cur = obj;
  for (const key of String(dotted || '').split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[key];
  }
  return cur;
}

// stdout の最終 JSON 行を返す。JSON 行が無ければ null。
export function parseLastJsonLine(text) {
  for (const line of String(text || '').split(/\r?\n/).reverse()) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try { return JSON.parse(trimmed); } catch { /* 次の行を見る */ }
  }
  return null;
}

const lastLine = (text) => String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() || '';

// 1経路分の状態を1プローブ分進める。遷移があれば {at, from, to}、無ければ null を返す。
// 秘密値は lastDetail / transitions に残さない（redactSecrets 通し・300 字まで）。
export function updateRouteState(rec, ok, rawDetail, { now = new Date(), minConsecutiveOk = 2 } = {}) {
  const r = rec ?? {};
  r.state ??= 'unknown'; r.consecutiveOk ??= 0; r.consecutiveFail ??= 0; r.transitions ??= [];
  const at = now.toISOString();
  const detail = redactSecrets(String(rawDetail ?? '')).slice(0, 300);
  r.lastDetail = detail;
  let transition = null;
  if (ok) {
    r.consecutiveOk += 1; r.consecutiveFail = 0; r.lastOkAt = at;
    if (r.state !== 'up' && r.consecutiveOk >= minConsecutiveOk) {
      transition = { at, from: r.state, to: 'up' };
      r.state = 'up'; r.upSince = at; delete r.downSince;
      r.transitions.push({ at, from: transition.from, to: 'up', detail });
    }
  } else {
    r.consecutiveFail += 1; r.consecutiveOk = 0; r.lastFailAt = at;
    if (r.state !== 'down') {
      transition = { at, from: r.state, to: 'down' };
      r.state = 'down'; r.downSince = at; delete r.upSince;
      r.transitions.push({ at, from: transition.from, to: 'down', detail });
    }
  }
  if (r.transitions.length > 20) r.transitions = r.transitions.slice(-20);
  return transition;
}

// cmd[0] === 'node' は process.execPath に置き換える。相対パスは cwd（repo root）で解決する。
function probeCommand(route, { exec, cwd, timeoutMs }) {
  const argv = [...route.cmd];
  if (argv[0] === 'node') argv[0] = process.execPath;
  const r = exec(argv[0], argv.slice(1), { cwd, encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
  if (r.error) return { ok: false, detail: `${r.error.code || ''} ${r.error.message}`.trim() };
  const payload = parseLastJsonLine(r.stdout);
  if (payload && typeof payload === 'object') {
    const value = getPathValue(payload, route.okJsonPath);
    return value === true
      ? { ok: true, detail: `${route.okJsonPath}=true` }
      : { ok: false, detail: `${route.okJsonPath}=${JSON.stringify(value) ?? String(value)}` };
  }
  return { ok: false, detail: lastLine(r.stdout) || lastLine(r.stderr) || 'stdout に JSON 行が無い' };
}

async function probeHttp(route, { fetchImpl, timeoutMs }) {
  try {
    const response = await fetchImpl(route.url, { signal: AbortSignal.timeout(timeoutMs) });
    const ok = response.status === Number(route.expectStatus ?? 200);
    try { await response.body?.cancel(); } catch { /* 本文は使わないので破棄できなくても判定は済んでいる */ }
    return { ok, detail: `HTTP ${response.status}` };
  } catch (e) {
    return { ok: false, detail: e?.message || String(e) };
  }
}

function loadConfig(file) {
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { throw new Error(`config 読込失敗: ${file}: ${e.message}`); }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.routes)) throw new Error(`config 読込失敗: ${file}: routes 配列がありません`);
  const ids = new Set();
  for (const route of parsed.routes) {
    if (!route || typeof route !== 'object' || typeof route.id !== 'string' || !route.id.trim()) throw new Error(`config 読込失敗: ${file}: id の無い経路`);
    if (ids.has(route.id)) throw new Error(`config 読込失敗: ${file}: 経路IDの重複: ${route.id}`);
    ids.add(route.id);
    if (route.kind === 'command') {
      if (!Array.isArray(route.cmd) || route.cmd.length === 0) throw new Error(`config 読込失敗: ${file}: ${route.id}: cmd 配列がありません`);
      if (typeof route.okJsonPath !== 'string' || !route.okJsonPath.trim()) throw new Error(`config 読込失敗: ${file}: ${route.id}: okJsonPath がありません`);
    } else if (route.kind === 'http') {
      if (typeof route.url !== 'string' || !/^https?:\/\//.test(route.url)) throw new Error(`config 読込失敗: ${file}: ${route.id}: url が不正`);
    } else {
      throw new Error(`config 読込失敗: ${file}: ${route.id}: 未知のkind: ${String(route.kind)}`);
    }
  }
  return parsed;
}

// state が壊れている場合は上書きせず止める（過去の遷移を失わせない）。
function loadState(file) {
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new Error(`state.json 読込失敗（上書きしない）: ${e.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('state.json 読込失敗（上書きしない）: JSON オブジェクトではありません');
  if (parsed.routes != null && (typeof parsed.routes !== 'object' || Array.isArray(parsed.routes))) throw new Error('state.json 読込失敗（上書きしない）: routes が不正');
  return parsed;
}

function writeState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
    fs.renameSync(tmp, file);
  } catch (e) { throw new Error(`state 書き込み失敗: ${file}: ${e.message}`); }
}

// 人間用の表（経路ID・状態・いつから・最後の詳細）。state.json と同じ場所に置く。
function writeMarkdown(stateFile, state) {
  try {
    const lines = [
      '# 経路ヘルス（route-health）', '',
      `更新: ${state.updatedAt}`,
      `staleMinutes: ${state.staleMinutes}`, '',
      '| 経路ID | 状態 | いつから | 最後の詳細 |', '|---|---|---|---|',
    ];
    for (const [id, r] of Object.entries(state.routes || {})) {
      const since = (r.state === 'up' ? r.upSince : r.state === 'down' ? r.downSince : '') || '-';
      const detail = String(r.lastDetail ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ');
      lines.push(`| ${id} | ${r.state} | ${since} | ${detail} |`);
    }
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(path.join(path.dirname(stateFile), 'route-health.md'), lines.join('\n') + '\n');
  } catch (e) { throw new Error(`route-health.md 書き込み失敗: ${e.message}`); }
}

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (['--once', '--all-seats', '--dry-run', '--help'].includes(name)) { flags[name.slice(2)] = true; continue; }
    if (['--config', '--state', '--now', '--only'].includes(name)) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`${name} には値が必要です`);
      flags[name.slice(2)] = argv[++i];
      continue;
    }
    throw new Error(`未知の引数: ${name}`);
  }
  return flags;
}

export async function main(argv = process.argv.slice(2), ctx = {}) {
  const flags = parseFlags(argv);
  if (flags.help) { (ctx.error ?? console.error)(USAGE); return 2; }
  const now = flags.now ? new Date(flags.now) : (ctx.now ?? new Date());
  if (Number.isNaN(now.getTime())) throw new Error(`--now の時刻が不正: ${flags.now}`);
  const hostname = ctx.hostname ?? os.hostname();
  const home = ctx.home ?? process.env.ORGIAST_HOME ?? os.homedir();
  const configPath = flags.config ?? path.join(repoRoot, 'config', 'route-health.json');
  const stateFile = flags.state ?? process.env.ROUTE_HEALTH_STATE ?? path.join(home, '.claude', 'route-health', 'state.json');
  const config = loadConfig(configPath);
  const routes = flags.only ? config.routes.filter((r) => r.id === flags.only) : config.routes;
  if (flags.only && !routes.length) throw new Error(`--only の経路が config にありません: ${flags.only}`);
  const state = loadState(stateFile);
  const minConsecutiveOk = Math.max(1, Number(config.minConsecutiveOk ?? 2));
  state.routes ??= {};
  const transitions = [];
  let probed = 0, skipped = 0;
  for (const route of routes) {
    if (route.seat && route.seat !== hostname && !flags['all-seats']) { skipped++; continue; }
    probed++;
    const timeoutMs = Number(route.timeoutMs ?? 30000);
    const result = route.kind === 'http'
      ? await probeHttp(route, { fetchImpl: ctx.fetchImpl ?? fetch, timeoutMs })
      : probeCommand(route, { exec: ctx.exec ?? spawnSync, cwd: repoRoot, timeoutMs });
    const transition = updateRouteState(state.routes[route.id] ??= {}, result.ok, result.detail, { now, minConsecutiveOk });
    if (transition) transitions.push({ id: route.id, from: transition.from, to: transition.to, at: transition.at });
  }
  // route_ok 検知（lib/conditional-next.mjs）が state.json を読む: updatedAt + staleMinutes の組で鮮度を判定。
  state.version = 1;
  state.updatedAt = now.toISOString();
  state.staleMinutes = Number(config.staleMinutes ?? 60);
  if (!flags['dry-run']) {
    writeState(stateFile, state);
    writeMarkdown(stateFile, state);
  }
  (ctx.stdout ?? console.log)(JSON.stringify({ ok: true, probed, skipped, transitions }));
  return 0;
}

if (isEntry(import.meta.url)) {
  main().then((code) => {
    if (typeof code === 'number' && code !== 0) process.exit(code);
  }).catch((error) => {
    console.error(`route-health: ${error.message || error}`);
    process.exit(1);
  });
}
