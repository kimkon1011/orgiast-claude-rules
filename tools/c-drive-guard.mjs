#!/usr/bin/env node
// REQUESTED-BY: kim 2026-12-23（000 の C: 空き容量の監視。通知先は kim-inbox のみ）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { freeBytes, GiB, LOW_DISK, RELIEF_DISK } from './lib/disk-space.mjs';
import { launchDetachedWin } from './lib/launch-detached-win.mjs';

const HOUR = 3600000;
const MINUTE = 60000;
const DAY = 24 * HOUR;
const scriptFile = fileURLToPath(import.meta.url);
const RELIEF_SCRIPT = path.join(path.dirname(scriptFile), 'c-drive-relief.mjs');
const WATCH_SCRIPT = path.join(path.dirname(scriptFile), 'c-drive-guard-watch.mjs');
const RESERVE_SIZE = 1024 * 1024; // 1 MiB

// 試験中に本物の外部効果（kim-inbox・spawn・schtasks・compact・イベントログ等）を遮断する。
export function realEffect(name) {
  if (process.env.NODE_TEST_CONTEXT) {
    throw new Error(`real effect blocked in test: ${name}`);
  }
}

export function level(bytes) {
  return bytes < 5 * GiB ? 'critical' : bytes < LOW_DISK ? 'low' : 'ok';
}

export function safePath(directory) {
  if (/^d:/i.test(directory) || /^\/mnt\/d(?:\/|$)/i.test(directory)) return false;
  const full = path.resolve(directory);
  const root = path.parse(full).root;
  if (process.platform === 'win32' && root.toUpperCase() !== 'C:\\') return false;
  let current = root;
  for (const part of full.slice(root.length).split(path.sep)) {
    if (!part) continue;
    current = path.join(current, part);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) return false;
    } catch (error) {
      if (error.code === 'ENOENT') return true;
      return false;
    }
  }
  return true;
}

function getDir(home) {
  return path.join(home, '.claude', 'c-drive-guard');
}

// --- Shared sent-state ---

export function readSentState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export function writeSentState(file, state) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// 送信判定は1つだけ。critical は6時間、low は24時間。critical を抜けた記録があれば
// 次に critical へ悪化したとき即時に送る（ただし前回の critical 送信から1時間以内は送らない）。
export function shouldNotify(state, levelName, now) {
  if (levelName === 'critical') {
    const last = state.critical || 0;
    if (state.criticalExited) return now - last >= HOUR;
    return now - last >= 6 * HOUR;
  }
  const last = state.low || 0;
  return now - last >= DAY;
}

export function markSent(state, levelName, now) {
  if (levelName === 'critical') {
    state.critical = now;
    state.criticalExited = false;
  } else {
    state.low = now;
  }
}

// 現在の段階を観測して critical からの離脱を記録する（両スクリプトで必ず呼ぶ）。
export function noteLevel(state, levelName) {
  if (levelName !== 'critical') state.criticalExited = !!state.critical;
}

// Initialize sent-state from history if missing
function initSentState(sentFile, history) {
  if (fs.existsSync(sentFile)) return;
  const state = {};
  for (const e of history) {
    if (e.sent && e.level) {
      if (e.level === 'critical') state.critical = Math.max(state.critical || 0, e.time);
      else state.low = Math.max(state.low || 0, e.time);
    }
  }
  if (state.critical || state.low) writeSentState(sentFile, state);
}

// --- Process writes ---

export function readProcessWrites(psExec = 'powershell.exe') {
  realEffect('readProcessWrites');
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Select-Object ProcessId,CreationDate,Name,WriteTransferCount,CommandLine | ConvertTo-Json -Compress";
  const out = execFileSync(psExec, ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(out);
}

export function redactCommandLine(cmd) {
  if (typeof cmd !== 'string') return '';
  let v = cmd.slice(0, 2000); // 表示は200字。極端に長い行で正規表現が固まるのを防ぐ
  // 接頭辞つきトークン（sk- / ghp_ / gho_ / github_pat_ / AIza / xox）
  v = v.replace(/\b(sk-|ghp_|gho_|github_pat_|AIza|xox)[A-Za-z0-9._-]{6,}/g, '$1***');
  // URL user:pass@
  v = v.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, '$1***:***@');
  // Authorization: Bearer xxx（先に）／ Bearer xxx
  v = v.replace(/\b(authorization)\s*[:=]\s*bearer\s+[^\s"']+/gi, '$1: Bearer ***');
  v = v.replace(/\bbearer\s+[^\s"']+/gi, 'Bearer ***');
  // "--flag value" 空白区切り（秘密語を含むフラグ）
  v = v.replace(/(--?[A-Za-z0-9_-]*(?:token|key|secret|password|passwd|pass|credential|auth)[A-Za-z0-9_-]*)[ \t]+("[^"]*"|\S+)/gi, '$1 ***');
  // KEY=value（--flag=value, API_KEY=... を含む）
  v = v.replace(/([A-Za-z0-9_.-]*(?:token|key|secret|password|passwd|pass|credential|auth)[A-Za-z0-9_.-]*)=([^\s"']+)/gi, '$1=***');
  // KEY: value（Authorization: xxx など）
  v = v.replace(/([A-Za-z0-9_.-]*(?:token|key|secret|password|passwd|pass|credential|auth)[A-Za-z0-9_.-]*)\s*:\s*([^\s"']+)/gi, '$1: ***');
  // URL クエリ（? 以降を空白・引用符まで伏せる。? が無ければ何もしない）
  v = v.replace(/\?[^"'\s]*/g, '?***');
  return v.slice(0, 200);
}

function computeDiffs(current, previous) {
  const diffs = [];
  for (const cur of current) {
    const pid = cur.ProcessId;
    const prev = previous[String(pid)];
    const write = Number(cur.WriteTransferCount) || 0;
    if (!prev) {
      diffs.push({ pid, name: cur.Name, write, cmd: cur.CommandLine, label: '起動からの累計' });
    } else if (prev.creationDate !== cur.CreationDate) {
      diffs.push({ pid, name: cur.Name, write, cmd: cur.CommandLine, label: '起動からの累計' });
    } else {
      const delta = write - (prev.writeTransferCount || 0);
      if (delta > 0) diffs.push({ pid, name: cur.Name, write: delta, cmd: cur.CommandLine });
    }
  }
  diffs.sort((a, b) => b.write - a.write);
  // 伏せるのは上位5件だけ（全プロセスの長いコマンドラインを毎回処理しない）
  return diffs.slice(0, 5).map(d => ({ ...d, cmd: redactCommandLine(d.cmd) }));
}

// --- Reliable append with reserve.bin ---

// 追記の前に、末尾が改行でなければ改行を足してから書く。再試行は ENOSPC 以外の例外でも行う。
export function reliableAppend(file, line, reserveFile) {
  const ensureNewline = () => {
    try {
      if (!fs.existsSync(file)) return;
      const size = fs.statSync(file).size;
      if (size > 0) {
        const fd = fs.openSync(file, 'r');
        try {
          const buf = Buffer.alloc(1);
          fs.readSync(fd, buf, 0, 1, size - 1);
          if (buf[0] !== 0x0a) fs.appendFileSync(file, '\n');
        } finally {
          fs.closeSync(fd);
        }
      }
    } catch {
      /* ignore */
    }
  };
  const tryAppend = () => fs.appendFileSync(file, line);
  try {
    ensureNewline();
    tryAppend();
  } catch (err) {
    if (reserveFile) {
      try {
        if (fs.existsSync(reserveFile)) fs.truncateSync(reserveFile, 0);
        ensureNewline();
        tryAppend();
        return;
      } catch {
        /* fall through to rethrow */
      }
    }
    throw err;
  }
}

export function ensureReserve(reserveFile) {
  try {
    if (fs.existsSync(reserveFile) && fs.statSync(reserveFile).size > 0) return;
    const buf = Buffer.alloc(RESERVE_SIZE, 0x42); // non-zero fill
    fs.writeFileSync(reserveFile, buf, { mode: 0o600 });
  } catch {
    /* best effort: 満杯のとき追記より前に落ちてはいけない */
  }
}

function rebuildReserveIfNeeded(reserveFile, free) {
  if (free >= GiB && (!fs.existsSync(reserveFile) || fs.statSync(reserveFile).size === 0)) {
    ensureReserve(reserveFile);
  }
}

// --- Event log ---

export function writeEventLog(message, psExec = 'powershell.exe') {
  realEffect('writeEventLog');
  try {
    execFileSync(psExec, ['-NoProfile', '-NonInteractive', '-Command',
      '(New-Object -ComObject WScript.Shell).LogEvent(1, $env:ORGIAST_EVENT_MESSAGE)',
    ], { encoding: 'utf8', windowsHide: true, timeout: 15000,
      env: { ...process.env, ORGIAST_EVENT_MESSAGE: message } });
  } catch {
    // Best effort
  }
}

// --- History read/write ---

export function readHistory(file) {
  if (!fs.existsSync(file)) return [];
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const lines = raw.split(/\r?\n/);
  const result = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.includes('\0')) continue;
    try {
      result.push(JSON.parse(trimmed));
    } catch {
      // Skip corrupted line
    }
  }
  return result;
}

function trimHistory(file) {
  const MAX_LINES = 3000;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  if (lines.length <= MAX_LINES) return;
  const tmp = file + '.' + process.pid + '.trim.tmp';
  fs.writeFileSync(tmp, lines.slice(-MAX_LINES).join('\n'));
  fs.renameSync(tmp, file);
}

// --- Folder scan (サイズ算出のみ・guard 本体からは呼ばない) ---

export function folderSize(directory) {
  try {
    if (!safePath(directory)) return null;
    const pending = [directory];
    let total = 0;
    while (pending.length) {
      const dir = pending.pop();
      let names;
      try {
        names = fs.readdirSync(dir);
      } catch (error) {
        if (dir !== directory && ['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) continue;
        throw error;
      }
      for (const name of names) {
        const file = path.join(dir, name);
        try {
          const stat = fs.lstatSync(file);
          if (stat.isSymbolicLink()) continue;
          if (stat.isDirectory()) pending.push(file);
          else if (stat.isFile()) total += stat.size;
        } catch (error) {
          if (!['EACCES', 'EPERM', 'ENOENT'].includes(error.code)) throw error;
        }
      }
    }
    return total;
  } catch {
    return null;
  }
}

// sizes.jsonl の直近のサイズを返す（無ければ null）
export function readLatestSizes(file) {
  const rows = readHistory(file);
  const last = rows.filter(r => r.sizes).at(-1);
  return last ? last.sizes : null;
}

// sizes.jsonl の最後から2番目のサイズを返す（「前回測定比」の比較元。無ければ null）
export function readPreviousSizes(file) {
  const rows = readHistory(file).filter(r => r.sizes);
  const prev = rows.at(-2);
  return prev ? prev.sizes : null;
}

// --- Formatting ---

const gb = bytes => (bytes / GiB).toFixed(2) + ' GB';
const delta = (value, previous) => previous == null ? '比較データなし'
  : (value > previous ? '+' : '') + gb(value - previous);

function formatBody(row, history, previous, sizes) {
  const target = row.time - DAY;
  const yesterday = history.reduce((best, entry) =>
    Math.abs(entry.time - target) <= HOUR && (!best || Math.abs(entry.time - target) < Math.abs(best.time - target))
      ? entry : best, null);
  const lines = [
    `【Cドライブ・${{ critical: '緊急', low: '注意', ok: '正常' }[row.level]}】空き ${gb(row.free)}（24時間前比 ${delta(row.free, yesterday?.free)}）`,
  ];
  if (row.reliefInfo) lines.push('', row.reliefInfo);
  if (sizes) {
    lines.push('', 'フォルダ容量（前回測定比、リンク・読取不可の項目を除く）',
      ...Object.entries(sizes).map(([name, size]) =>
        `${name}　${size == null ? '測定不可' : gb(size) + '（' + delta(size, previous?.[name]) + '）'}`));
  }
  return lines.join('\n');
}

function formatDropBody(drops) {
  const lines = ['【Cドライブ・書き込み急増】直近60分で3GiB以上の消費を検出', ''];
  for (const d of drops) {
    lines.push(`PID ${d.pid}　${d.name}　+${gb(d.write)}${d.label ? '（' + d.label + '）' : ''}`);
    if (d.cmd) lines.push(`  ${redactCommandLine(d.cmd)}`);
  }
  return lines.join('\n');
}

export function register(body, directory) {
  realEffect('kim-inbox register');
  const file = path.join(directory, 'message.txt');
  if (!safePath(file)) throw new Error('unsafe message path');
  fs.writeFileSync(file, body, { mode: 0o600 });
  const output = execFileSync(process.execPath, [path.join(path.dirname(scriptFile), 'kim-inbox.mjs'),
    '--add', '--kind', 'info', '--body-file', file], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
  return Boolean(JSON.parse(output).id);
}

// --- 独立起動（relief / 集計）。guard が終わっても生き残り、窓も出さない ---

export function launchRelief(args = [], reliefScript = RELIEF_SCRIPT) {
  realEffect('launchRelief');
  launchDetachedWin(process.execPath, [reliefScript, ...args]);
}

// --- Main ---

export function runGuard({ home = os.homedir(), now = Date.now(), dryRun = false, deps = {} } = {}) {
  const dir = getDir(home);
  const file = path.join(dir, 'history.jsonl');
  const sentFile = path.join(dir, 'sent-state.json');
  const reserveFile = path.join(dir, 'reserve.bin');
  const processFile = path.join(dir, 'process-writes.json');
  const dropsFile = path.join(dir, 'drops.jsonl');
  const sizesFile = path.join(dir, 'sizes.jsonl');

  const readFree = deps.readFree || (() => freeBytes(process.platform === 'win32' ? 'C:\\' : home));
  const notify = deps.notify || register;
  const launch = deps.launchRelief || launchRelief;
  const doEventLog = deps.writeEventLog || writeEventLog;
  const getProcessWrites = deps.readProcessWrites || readProcessWrites;
  const psExec = deps.psExec || 'powershell.exe';

  if (!safePath(file)) throw new Error('unsafe history path');

  const free = readFree();

  if (dryRun) {
    const history = readHistory(file);
    const previous = readPreviousSizes(sizesFile);
    const sizes = readLatestSizes(sizesFile);
    const row = { time: now, free, level: level(free) };
    return formatBody(row, history, previous, sizes);
  }

  fs.mkdirSync(dir, { recursive: true });
  const row = { time: now, free, level: level(free) };

  // 1. 測る → 追記（何より先に履歴を落とす）
  const line = JSON.stringify(row) + '\n';
  try {
    reliableAppend(file, line, reserveFile);
  } catch (err) {
    try { doEventLog(`C-Drive-Guard: history append failed: ${err.message}`, psExec); } catch { /* ignore */ }
  }
  // reserve.bin を整える（失敗しても無視）
  ensureReserve(reserveFile);
  rebuildReserveIfNeeded(reserveFile, free);

  const history = readHistory(file);

  // 2. プロセス書き込み量の差分（失敗しても続ける）
  let processDiffs = [];
  try {
    const current = getProcessWrites(psExec);
    const previousWrites = {};
    if (fs.existsSync(processFile)) {
      try {
        const prev = JSON.parse(fs.readFileSync(processFile, 'utf8'));
        Object.assign(previousWrites, prev);
      } catch { /* ignore corrupt */ }
    }
    const map = {};
    const processes = Array.isArray(current) ? current : [current];
    for (const p of processes) {
      map[String(p.ProcessId)] = { writeTransferCount: Number(p.WriteTransferCount) || 0, creationDate: p.CreationDate };
    }
    fs.writeFileSync(processFile, JSON.stringify(map), { mode: 0o600 });
    processDiffs = computeDiffs(processes, previousWrites);
  } catch {
    // best effort
  }

  // 3. 急減検出（1時間で3GiB以上）
  const recent60 = history.filter(e => now - e.time <= 60 * MINUTE);
  const maxFreeRecent = recent60.reduce((max, e) => Math.max(max, e.free), recent60.length > 0 ? recent60[0].free : free);
  const dropGiB = (maxFreeRecent - free) / GiB;
  const drops = readHistory(dropsFile);
  const lastDropNotify = drops.filter(d => d.notifiedAt).reduce((max, d) => Math.max(max, d.notifiedAt), 0);

  if (dropGiB >= 3 && processDiffs.length > 0 && now - lastDropNotify >= HOUR) {
    const dropRow = { time: now, free, dropGiB, topDrops: processDiffs };
    let notified = false;
    try { notified = Boolean(notify(formatDropBody(processDiffs), dir)); } catch { notified = false; }
    if (notified) dropRow.notifiedAt = now;
    try { reliableAppend(dropsFile, JSON.stringify(dropRow) + '\n', reserveFile); } catch { /* best effort */ }
  }

  // 4. 空き不足なら relief を起動。集計（sizes.jsonl）が古い/無いなら --scan-only で起動。
  let reliefLaunched = false;
  if (free < RELIEF_DISK) {
    try { launch([]); reliefLaunched = true; } catch { /* best effort */ }
  }
  const sizesState = readLatestSizes(sizesFile);
  const lastScanTime = readHistory(sizesFile).filter(r => r.sizes).at(-1)?.time || 0;
  if (!sizesState || now - lastScanTime > DAY) {
    try { launch(['--scan-only']); } catch { /* best effort */ }
  }

  // 5. 通知（relief に任せるが、40分続いたら guard 自身が送る）
  const previous = readPreviousSizes(sizesFile);
  if (free < LOW_DISK) {
    initSentState(sentFile, history);
    const st = readSentState(sentFile);
    noteLevel(st, row.level);
    if (shouldNotify(st, row.level, now)) {
      if (!st.pendingSince) st.pendingSince = now;
      // critical は圧縮中で relief の通知が遅れるため、10分で自前通知する。
      const waitMs = row.level === 'critical' ? 10 * MINUTE : 40 * MINUTE;
      if (now - st.pendingSince >= waitMs) {
        const sizes = readLatestSizes(sizesFile);
        row.reliefInfo = reliefLaunched ? '対処を起動しました（c-drive-relief.mjs）' : null;
        try {
          if (notify(formatBody(row, history, previous, sizes), dir)) {
            markSent(st, row.level, now);
            delete st.pendingSince;
            row.sent = true;
          }
        } catch {
          // 通知失敗は致命的ではない
        }
      }
    }
    writeSentState(sentFile, st);
  } else {
    // 空きが 15GiB 以上に戻ったら pendingSince を消し、critical からの離脱を記録する
    const st = readSentState(sentFile);
    noteLevel(st, row.level);
    if (st.pendingSince) delete st.pendingSince;
    writeSentState(sentFile, st);
  }

  try { trimHistory(file); } catch { /* best effort */ }

  return row;
}

export function install(script = scriptFile, execute = execFileSync) {
  const wrapper = path.join(os.homedir(), '.claude', 'tools', 'run-hidden.vbs');
  const watchScript = path.join(path.dirname(script), 'c-drive-guard-watch.mjs');
  const guardAction = `wscript.exe //nologo "${wrapper}" "${process.execPath}" "${path.resolve(script)}"`;
  const watchAction = `wscript.exe //nologo "${wrapper}" "${process.execPath}" "${path.resolve(watchScript)}"`;

  execute('schtasks.exe', ['/Create', '/TN', 'OrgiastCDriveGuard', '/SC', 'MINUTE',
    '/MO', '10', '/RL', 'LIMITED', '/IT', '/TR', guardAction, '/F'], { windowsHide: true, stdio: 'inherit' });

  execute('schtasks.exe', ['/Create', '/TN', 'OrgiastCDriveGuardWatch', '/SC', 'MINUTE',
    '/MO', '10', '/RL', 'LIMITED', '/IT', '/TR', watchAction, '/F'], { windowsHide: true, stdio: 'inherit' });
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) console.log(runGuard({ dryRun: true }));
  else if (args.includes('--install')) {
    const index = args.indexOf('--script');
    if (index >= 0 && !args[index + 1]) throw new Error('--script requires a path');
    install(index >= 0 ? args[index + 1] : undefined);
  } else console.log(JSON.stringify(runGuard()));
}