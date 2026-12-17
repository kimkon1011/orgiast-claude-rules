// FILE: tools/retry-gate.mjs
// 目的: K-062・事故86 — 作戦ボード 決まり R-015 の6〜9を機械化する関所。
//   6: 失敗した経路は条件（ブラウザ・ネットワーク・入力方法）を変えない限り再試行しない。--changed 必須。
//   7: 同じ壁に2回当たったら経路終了。switch で切替先を記録してから報告する。
//   8: 「あと1入力」の到達点（reach）を記録し、再開時はその経路で戻る。
//   9: 報告は「前に進んだ点と残り1点」＋到達点の1行。到達点の記録が無い report/resume は差し戻す。
// ネットワークアクセスなし。node 標準モジュールのみ（ESM）。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

// ---------- 純関数 ----------

export function normalize(s) {
  return String(s ?? '').trim().toLowerCase();
}

export function routeKey(service, route) {
  return `${normalize(service)}::${normalize(route)}`;
}

function normalizeWall(s) {
  return normalize(s).replace(/\s+/g, ' ');
}

function isFailResult(e) {
  return e.event === 'result' && normalize(e.outcome) === 'fail';
}

function routeEvents(events, service, route) {
  const key = routeKey(service, route);
  return events.filter((e) => routeKey(e.service, e.route) === key);
}

function lastFailIndex(evts) {
  for (let i = evts.length - 1; i >= 0; i--) {
    if (isFailResult(evts[i])) return i;
  }
  return -1;
}

// 直前の失敗した試行（同じ経路の最後の fail の result の直前の try）を返す
function lastFailedTry(evts) {
  const fi = lastFailIndex(evts);
  if (fi < 0) return null;
  for (let i = fi - 1; i >= 0; i--) {
    if (evts[i].event === 'try') return evts[i];
  }
  return null;
}

function hasSwitch(evts) {
  return evts.some((e) => e.event === 'switch');
}

function lastSwitch(evts) {
  for (let i = evts.length - 1; i >= 0; i--) {
    if (evts[i].event === 'switch') return evts[i];
  }
  return null;
}

// 同じ壁2回に達しているか
export function wallClosed(evts) {
  const counts = new Map();
  for (const e of evts) {
    if (!isFailResult(e)) continue;
    const w = normalizeWall(e.wall);
    if (!w) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
    if (counts.get(w) >= 2) return true;
  }
  return false;
}

// attempt: { service, route, browser, network, input, changed? }
export function evaluateTry(events, attempt) {
  const evts = routeEvents(events, attempt.service, attempt.route);
  const sw = lastSwitch(evts);
  if (sw) {
    return {
      ok: false,
      reason: `この経路は同じ壁2回で終了済み。切替先: ${sw.to}。別の方法で進める`,
    };
  }
  if (wallClosed(evts)) {
    return { ok: false, reason: '同じ壁2回で終了。switch の記録が先' };
  }
  const hasFail = evts.some(isFailResult);
  if (!hasFail) return { ok: true };
  if (!String(attempt.changed ?? '').trim()) {
    return {
      ok: false,
      reason: '前回と何を変えたか（--changed）が書かれていない',
    };
  }
  const prev = lastFailedTry(evts);
  if (prev) {
    const same =
      normalize(prev.browser) === normalize(attempt.browser) &&
      normalize(prev.network) === normalize(attempt.network) &&
      normalize(prev.input) === normalize(attempt.input);
    if (same) {
      return {
        ok: false,
        reason:
          '条件（ブラウザ・ネットワーク・入力方法）が前回の失敗と同じ。どれかを変えてから試す',
      };
    }
  }
  return { ok: true };
}

// result: { service, route, outcome, wall? }
export function evaluateResult(events, result) {
  const evts = routeEvents(events, result.service, result.route);
  const w = normalizeWall(result.wall);
  let sameWallCount = 0;
  for (const e of evts) {
    if (!isFailResult(e)) continue;
    if (normalizeWall(e.wall) === w) sameWallCount++;
  }
  // 今回の fail を加える
  if (normalize(result.outcome) === 'fail') sameWallCount++;
  return { closed: sameWallCount >= 2, sameWallCount };
}

function findReach(events, task) {
  const t = String(task ?? '');
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.event === 'reach' && String(e.task ?? '') === t) return e;
  }
  return null;
}

const COUNT_PATTERNS = [
  /\d+\s*回(?:目)?(?:試|試行|トライ|リトライ|やり直)/,
  /(?:試行|リトライ|再試行)\s*\d+\s*回/,
];

// report: { task, progress, remaining, reachPoint?, sessionAt?, resumeRoute? }
export function evaluateReport(events, report, text) {
  let { reachPoint, sessionAt, resumeRoute } = report;
  if (!reachPoint || !sessionAt || !resumeRoute) {
    const r = findReach(events, report.task);
    if (r) {
      reachPoint = reachPoint || r.reachPoint;
      sessionAt = sessionAt || r.sessionAt;
      resumeRoute = resumeRoute || r.resumeRoute;
    }
  }
  if (!reachPoint || !sessionAt || !resumeRoute) {
    return {
      ok: false,
      reason: '到達点の1行（到達点／セッションが残る場所／再開経路）が無い',
    };
  }
  if (text) {
    for (const re of COUNT_PATTERNS) {
      if (re.test(text)) {
        return {
          ok: false,
          reason: '報告は試した回数ではなく、前に進んだ点と残り1点だけ書く',
        };
      }
    }
  }
  const line = `前進: ${report.progress}／残り1点: ${report.remaining}／到達点: ${reachPoint}／セッション: ${sessionAt}／再開経路: ${resumeRoute}`;
  return { ok: true, line, reachPoint, sessionAt, resumeRoute };
}

export function evaluateResume(events, task) {
  const reach = findReach(events, task);
  if (!reach) {
    return { ok: false, reason: '到達点の記録が無いまま再開しようとしている' };
  }
  return { ok: true, reach };
}

// ---------- 台帳 ----------

function defaultLogPath() {
  const home = process.env.ORGIAST_HOME || os.homedir();
  const dir = process.env.RETRY_GATE_HOME || path.join(home, '.claude', 'retry-gate');
  return path.join(dir, 'attempts.jsonl');
}

function loadEvents(logPath) {
  try {
    const txt = fs.readFileSync(logPath, 'utf8');
    const out = [];
    for (const line of txt.split('\n')) {
      const s = line.trim();
      if (!s) continue;
      try {
        out.push(JSON.parse(s));
      } catch {
        // 壊れた行は読み飛ばす
      }
    }
    return out;
  } catch {
    return [];
  }
}

function appendEvent(logPath, ev) {
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.appendFileSync(logPath, JSON.stringify(ev) + '\n');
}

// ---------- CLI ----------

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function out(args, jsonObj, humanText) {
  if (args.json) {
    process.stdout.write(JSON.stringify(jsonObj) + '\n');
  } else if (humanText) {
    process.stdout.write(humanText + '\n');
  }
}

function err(args, msg, jsonExtra = {}) {
  if (args.json) {
    process.stdout.write(JSON.stringify({ ok: false, reason: msg, ...jsonExtra }) + '\n');
  } else {
    process.stderr.write(msg + '\n');
  }
}

function baseEvent(args) {
  const ev = { at: new Date().toISOString() };
  if (args.task) ev.task = args.task;
  if (args.service) ev.service = args.service;
  if (args.route) ev.route = args.route;
  if (args.actor) ev.actor = args.actor;
  return ev;
}

function requireArgs(args, names) {
  for (const n of names) {
    if (!String(args[n] ?? '').trim()) {
      return `--${n} が必要です`;
    }
  }
  return null;
}

function cmdTry(args, logPath) {
  const missing = requireArgs(args, ['service', 'route', 'browser', 'network', 'input']);
  if (missing) {
    // 台帳には書かない
    err(args, `エラー: ${missing}`);
    return 2;
  }
  const events = loadEvents(logPath);
  const attempt = {
    service: args.service,
    route: args.route,
    browser: args.browser,
    network: args.network,
    input: args.input,
    changed: args.changed,
  };
  const verdict = evaluateTry(events, attempt);
  if (!verdict.ok) {
    appendEvent(logPath, { ...baseEvent(args), event: 'reject', kind: 'try', reason: verdict.reason });
    err(args, verdict.reason, { closed: wallClosed(routeEvents(events, args.service, args.route)) });
    return 2;
  }
  const ev = {
    ...baseEvent(args),
    event: 'try',
    browser: args.browser,
    network: args.network,
    input: args.input,
  };
  if (args.changed) ev.changed = args.changed;
  appendEvent(logPath, ev);
  out(args, { ok: true, event: 'try', service: args.service, route: args.route },
    `試行OK: ${args.service} / ${args.route}${args.changed ? `（変更点: ${args.changed}）` : ''}`);
  return 0;
}

function cmdResult(args, logPath) {
  const missing = requireArgs(args, ['service', 'route', 'outcome']);
  if (missing) {
    err(args, `エラー: ${missing}`);
    return 2;
  }
  const outcome = normalize(args.outcome);
  if (outcome !== 'ok' && outcome !== 'fail') {
    err(args, 'エラー: --outcome は ok か fail');
    return 2;
  }
  if (outcome === 'fail' && !String(args.wall ?? '').trim()) {
    err(args, 'エラー: 失敗時は --wall（壁の種類）が必要です');
    return 2;
  }
  const events = loadEvents(logPath);
  const verdict = evaluateResult(events, {
    service: args.service,
    route: args.route,
    outcome,
    wall: args.wall,
  });
  const ev = { ...baseEvent(args), event: 'result', outcome };
  if (args.wall) ev.wall = args.wall;
  appendEvent(logPath, ev);
  if (verdict.closed) {
    const msg = '同じ壁に2回。この経路は終了。switch で切替先を記録してから報告する';
    out(args, { ok: true, event: 'result', closed: true, sameWallCount: verdict.sameWallCount, message: msg }, msg);
  } else {
    out(args, { ok: true, event: 'result', closed: false, sameWallCount: verdict.sameWallCount },
      `結果を記録: ${args.service} / ${args.route} → ${outcome}`);
  }
  return 0;
}

function cmdSwitch(args, logPath) {
  const missing = requireArgs(args, ['service', 'route', 'to']);
  if (missing) {
    err(args, `エラー: ${missing}`);
    return 2;
  }
  const ev = { ...baseEvent(args), event: 'switch', to: args.to };
  if (args.reason) ev.reason = args.reason;
  appendEvent(logPath, ev);
  out(args, { ok: true, event: 'switch', to: args.to },
    `切替を記録: ${args.service} / ${args.route} → ${args.to}`);
  return 0;
}

function cmdReach(args, logPath) {
  const events = loadEvents(logPath);
  const missing = requireArgs(args, ['task', 'reachPoint', 'sessionAt', 'resumeRoute']);
  if (missing) {
    appendEvent(logPath, { ...baseEvent(args), event: 'reject', kind: 'reach', reason: `エラー: ${missing}` });
    err(args, `エラー: ${missing}`);
    return 2;
  }
  const ev = {
    ...baseEvent(args),
    event: 'reach',
    reachPoint: args.reachPoint,
    sessionAt: args.sessionAt,
    resumeRoute: args.resumeRoute,
  };
  appendEvent(logPath, ev);
  out(args, { ok: true, event: 'reach', reachPoint: args.reachPoint, sessionAt: args.sessionAt, resumeRoute: args.resumeRoute },
    `到達点を記録: ${args.reachPoint}／セッション: ${args.sessionAt}／再開経路: ${args.resumeRoute}`);
  return 0;
}

function cmdReport(args, logPath) {
  const missing = requireArgs(args, ['task', 'progress', 'remaining']);
  if (missing) {
    appendEvent(logPath, { ...baseEvent(args), event: 'reject', kind: 'report', reason: `エラー: ${missing}` });
    err(args, `エラー: ${missing}`);
    return 2;
  }
  let text = null;
  if (args.textFile) {
    try {
      text = fs.readFileSync(args.textFile, 'utf8');
    } catch (e) {
      err(args, `エラー: --text-file が読めません: ${e.message}`);
      return 2;
    }
  }
  const events = loadEvents(logPath);
  const verdict = evaluateReport(events, {
    task: args.task,
    progress: args.progress,
    remaining: args.remaining,
    reachPoint: args.reachPoint,
    sessionAt: args.sessionAt,
    resumeRoute: args.resumeRoute,
  }, text);
  if (!verdict.ok) {
    appendEvent(logPath, { ...baseEvent(args), event: 'reject', kind: 'report', reason: verdict.reason });
    err(args, verdict.reason);
    return 2;
  }
  const ev = {
    ...baseEvent(args),
    event: 'report',
    progress: args.progress,
    remaining: args.remaining,
    reachPoint: verdict.reachPoint,
    sessionAt: verdict.sessionAt,
    resumeRoute: verdict.resumeRoute,
  };
  appendEvent(logPath, ev);
  out(args, { ok: true, event: 'report', line: verdict.line }, verdict.line);
  return 0;
}

function cmdResume(args, logPath) {
  const missing = requireArgs(args, ['task']);
  if (missing) {
    err(args, `エラー: ${missing}`);
    return 2;
  }
  const events = loadEvents(logPath);
  const verdict = evaluateResume(events, args.task);
  if (!verdict.ok) {
    appendEvent(logPath, { ...baseEvent(args), event: 'reject', kind: 'resume', reason: verdict.reason });
    err(args, verdict.reason);
    return 2;
  }
  const r = verdict.reach;
  const msg = `前回の到達点: ${r.reachPoint}／セッション: ${r.sessionAt}／再開経路: ${r.resumeRoute}。ログイン送信からやり直さず、この経路で戻る`;
  out(args, { ok: true, reachPoint: r.reachPoint, sessionAt: r.sessionAt, resumeRoute: r.resumeRoute, message: msg }, msg);
  return 0;
}

function cmdStatus(args, logPath) {
  let events = loadEvents(logPath);
  if (args.service) {
    const s = normalize(args.service);
    events = events.filter((e) => normalize(e.service) === s);
  }
  if (args.task) {
    const t = String(args.task);
    events = events.filter((e) => !e.task || String(e.task) === t);
  }
  const routes = new Map();
  for (const e of events) {
    if (!e.service || !e.route) continue;
    const key = routeKey(e.service, e.route);
    if (!routes.has(key)) {
      routes.set(key, { service: e.service, route: e.route, events: [] });
    }
    routes.get(key).events.push(e);
  }
  const list = [];
  for (const r of routes.values()) {
    const tries = r.events.filter((e) => e.event === 'try').length;
    const fails = r.events.filter(isFailResult).length;
    const walls = {};
    for (const e of r.events) {
      if (!isFailResult(e)) continue;
      const w = normalizeWall(e.wall) || '(不明)';
      walls[w] = (walls[w] || 0) + 1;
    }
    const sw = lastSwitch(r.events);
    const closedWall = wallClosed(r.events);
    list.push({
      service: r.service,
      route: r.route,
      tries,
      fails,
      walls,
      closed: Boolean(sw) || closedWall,
      closedReason: sw ? 'switch済み' : closedWall ? '同じ壁2回' : null,
      switchedTo: sw ? sw.to : null,
    });
  }
  if (args.json) {
    process.stdout.write(JSON.stringify({ ok: true, routes: list }) + '\n');
  } else {
    if (list.length === 0) {
      process.stdout.write('記録なし\n');
    }
    for (const r of list) {
      const wallStr = Object.entries(r.walls).map(([w, c]) => `${w}:${c}`).join(', ') || 'なし';
      process.stdout.write(
        `${r.service} / ${r.route}: 試行${r.tries} 失敗${r.fails} 壁[${wallStr}] ${r.closed ? `終了（${r.closedReason}${r.switchedTo ? ` → ${r.switchedTo}` : ''}）` : '継続可'}\n`
      );
    }
  }
  return 0;
}

function usage() {
  process.stderr.write(
    '使い方: node tools/retry-gate.mjs <try|result|switch|reach|report|resume|status> [options] [--log <path>] [--json]\n'
  );
  return 2;
}

function main(argv) {
  const args = parseArgs(argv);
  const cmd = args._[0];
  const logPath = args.log ? path.resolve(args.log) : defaultLogPath();
  switch (cmd) {
    case 'try': return cmdTry(args, logPath);
    case 'result': return cmdResult(args, logPath);
    case 'switch': return cmdSwitch(args, logPath);
    case 'reach': return cmdReach(args, logPath);
    case 'report': return cmdReport(args, logPath);
    case 'resume': return cmdResume(args, logPath);
    case 'status': return cmdStatus(args, logPath);
    default: return usage();
  }
}

const isMain = (() => {
  try {
    return process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  process.exit(main(process.argv.slice(2)));
}
