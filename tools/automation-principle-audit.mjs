#!/usr/bin/env node
// 自動処理の2原則チェック：全タスクの台本を読み、ファイル操作・利用者パス・記録・除外を
// 照らし合わせて赤／黄／緑に分類する。--disable/--restore 以外でタスクを変更しない。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// ── ファイル操作のop規則（大小文字区別しない） ──
const FILE_OPS = [
  /\bMove-Item\b/i,
  /\bRemove-Item\b/i,
  /\bRename-Item\b/i,
  /\brobocopy\b/i,
  /\bdel\b/i,
  /\brd\b/i,
  /\brmdir\b/i,
  /\bmove\b/i,
  /\bfs\.rename\b/,
  /\brenameSync\b/,
  /\bfs\.rm\b/,
  /\brmSync\b/,
  /\bfs\.unlink\b/,
  /\bunlinkSync\b/,
  /\brimraf\b/,
  /\bshutil\.move\b/,
  /\bos\.remove\b/,
];

const ROBCOPY_FLAGS = /\/(MOV|MOVE|PURGE|MIR)\b/i;

const USER_PATH_PATTERNS = [
  /\bDownloads\b/,
  /\bDesktop\b/,
  /\bDocuments\b/,
  /\bOneDrive\b/,
  /\bgb-reports\b/,
  /\brepos\b/,
  /\bworktree\b/,
];

const LEDGER_WRITERS = [
  /\bAdd-Content\b/,
  /\bOut-File\b/,
  /\bappendFile\b/,
  />>/,
  /\bExport-Csv\b/,
  /\bwriteFile\b/,
];

const LEDGER_KEYWORDS = /\bledger\b|\blog\b|\bmoved\b|一覧|記録/i;

const EXCLUSION_KEYWORDS = /\bexclude\b|除外|\bskip\b|-notmatch\b|-notlike\b|\bWhere-Object\b/i;

// ── 秘密情報の伏せ ──
export function redactArgs(args) {
  return String(args ?? '').replace(/(token|key|password|secret|api_key|apikey)=[^\s"']+/gi, '$1=***');
}

// ── scanScript ──
export function scanScript(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const fileOps = [];
  const userPathLineIndices = new Set();
  let hasLedgerWriter = false;
  let ledgerKeywordNearby = false;
  let hasExclusionKeyword = false;
  let hasGitCheck = false;

  const TEMP_INDICATORS = /\b(tmp|temp)\b|\.partial|\$of\b|\$ef\b|\bbodyFile\b|\block\b/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // ファイル操作の検出（一時ファイル除外）
    for (const re of FILE_OPS) {
      const m = line.match(re);
      if (m) {
        // 一時ファイルの操作は無視
        if (TEMP_INDICATORS.test(line)) break;
        // robocopy はフラグまで見る
        if (m[0].toLowerCase() === 'robocopy') {
          const rest = lines.slice(i, i + 5).join('\n');
          if (!ROBCOPY_FLAGS.test(rest)) continue;
        }
        fileOps.push({ line: i + 1, op: m[0], text: line.trim() });
        break;
      }
    }

    // 利用者パスの検出（行番号を記録）
    for (const re of USER_PATH_PATTERNS) {
      if (re.test(line)) {
        userPathLineIndices.add(i);
        break;
      }
    }

    // 記録書き込み命令の検出
    if (!hasLedgerWriter) {
      for (const re of LEDGER_WRITERS) {
        if (re.test(line)) {
          hasLedgerWriter = true;
          break;
        }
      }
    }

    // 除外キーワードの検出
    if (!hasExclusionKeyword && EXCLUSION_KEYWORDS.test(line)) {
      hasExclusionKeyword = true;
    }

    // .git チェック
    if (!hasGitCheck && /\.git\b/.test(line)) {
      hasGitCheck = true;
    }
  }

  // 記録キーワードは ledger writer の前後10行以内
  if (hasLedgerWriter) {
    const writerLines = [];
    for (let i = 0; i < lines.length; i++) {
      for (const re of LEDGER_WRITERS) {
        if (re.test(lines[i])) {
          writerLines.push(i);
          break;
        }
      }
    }
    for (const wl of writerLines) {
      const start = Math.max(0, wl - 10);
      const end = Math.min(lines.length, wl + 11);
      for (let j = start; j < end; j++) {
        if (LEDGER_KEYWORDS.test(lines[j])) {
          ledgerKeywordNearby = true;
          break;
        }
      }
      if (ledgerKeywordNearby) break;
    }
  }

  // 除外キーワードは fileOps の前後10行以内
  let exclusionNearby = false;
  if (hasExclusionKeyword || hasGitCheck) {
    for (const fo of fileOps) {
      const foIdx = fo.line - 1;
      const start = Math.max(0, foIdx - 10);
      const end = Math.min(lines.length, foIdx + 11);
      for (let j = start; j < end; j++) {
        if (EXCLUSION_KEYWORDS.test(lines[j]) || /\.git\b/.test(lines[j])) {
          exclusionNearby = true;
          break;
        }
      }
      if (exclusionNearby) break;
    }
  }

  // ファイル操作の前後3行以内に利用者パスがあるものだけ userPaths に残す
  const userPaths = [];
  const seenUserPathLines = new Set();
  for (const fo of fileOps) {
    const foIdx = fo.line - 1;
    const start = Math.max(0, foIdx - 3);
    const end = Math.min(lines.length - 1, foIdx + 3);
    for (let j = start; j <= end; j++) {
      if (userPathLineIndices.has(j) && !seenUserPathLines.has(j)) {
        seenUserPathLines.add(j);
        userPaths.push(lines[j].trim());
      }
    }
  }

  return {
    fileOps,
    userPaths,
    hasLedger: hasLedgerWriter && ledgerKeywordNearby,
    hasExclusion: exclusionNearby,
  };
}

// ── resolveScripts ──
export function resolveScripts(action, readFile = fs.readFile) {
  const scripts = [];
  const execute = String(action.execute ?? '');
  const args = String(action.arguments ?? '');
  const exeName = path.basename(execute).toLowerCase();

  // トークン化（引用符を考慮）
  const tokens = tokenizeArgs(args);

  // 第1段：直接のスクリプト拡張子
  const scriptExts = ['.ps1', '.mjs', '.js', '.py', '.bat', '.cmd', '.vbs'];
  const isScript = scriptExts.some(ext => exeName.endsWith(ext));
  if (isScript) {
    const fullPath = resolvePath(execute);
    tryRead(fullPath, scripts, readFile);
    return scripts;
  }

  // 第1段：powershell -File / pwsh -File
  if (exeName === 'powershell.exe' || exeName === 'pwsh' || exeName === 'pwsh.exe') {
    const fileIdx = tokens.findIndex((t, i) => t.toLowerCase() === '-file');
    if (fileIdx >= 0 && fileIdx + 1 < tokens.length) {
      const scriptPath = resolvePath(tokens[fileIdx + 1]);
      tryRead(scriptPath, scripts, readFile);
      // 第2段：script 内で呼ばれる node/wscript 等
      if (scripts.length > 0 && !scripts[scripts.length - 1].unreadable) {
        const innerScripts = resolveInnerScripts(scripts[scripts.length - 1].text);
        scripts.push(...innerScripts);
      }
    }
    return scripts;
  }

  // 第1段：node / node.exe
  if (exeName === 'node' || exeName === 'node.exe') {
    for (const tok of tokens) {
      const clean = stripQuotes(tok);
      if (scriptExts.some(ext => clean.toLowerCase().endsWith(ext))) {
        const fullPath = resolvePath(clean);
        tryRead(fullPath, scripts, readFile);
        break;
      }
    }
    return scripts;
  }

  // 第1段：python / python.exe
  if (exeName === 'python' || exeName === 'python.exe') {
    for (const tok of tokens) {
      const clean = stripQuotes(tok);
      if (clean.toLowerCase().endsWith('.py')) {
        const fullPath = resolvePath(clean);
        tryRead(fullPath, scripts, readFile);
        break;
      }
    }
    return scripts;
  }

  // 第1段：wscript / cscript
  if (exeName === 'wscript.exe' || exeName === 'cscript.exe') {
    // 第1引数が .vbs なら読む
    for (const tok of tokens) {
      const clean = stripQuotes(tok);
      if (clean.toLowerCase().endsWith('.vbs')) {
        const vbsPath = resolvePath(clean);
        tryRead(vbsPath, scripts, readFile);
        // 第2段：vbs から呼ばれる実行可能ファイルの引数
        if (scripts.length > 0 && !scripts[scripts.length - 1].unreadable) {
          const innerScripts = resolveInnerScripts(scripts[scripts.length - 1].text);
          scripts.push(...innerScripts);
        }
        break;
      }
    }
    // run-hidden.vbs の場合、内側の実行可能ファイルの引数から台本を探す
    const vbsIdx = tokens.findIndex(t => {
      const c = stripQuotes(t).toLowerCase();
      return c.endsWith('run-hidden.vbs');
    });
    if (vbsIdx >= 0 && vbsIdx + 1 < tokens.length) {
      const innerExe = stripQuotes(tokens[vbsIdx + 1]).toLowerCase();
      const innerExeName = path.basename(innerExe);
      // exe より後ろのトークンからスクリプトパスを探す
      for (let i = vbsIdx + 2; i < tokens.length; i++) {
        const tok = stripQuotes(tokens[i]);
        if (innerExeName === 'powershell' || innerExeName === 'powershell.exe') {
          // -File（大小文字を区別しない）の次のトークン
          if (tok.toLowerCase() === '-file' && i + 1 < tokens.length) {
            const scriptTok = stripQuotes(tokens[i + 1]);
            if (scriptExts.some(ext => scriptTok.toLowerCase().endsWith(ext))) {
              const fullPath = resolvePath(scriptTok);
              if (!scripts.some(s => s.path === fullPath)) {
                tryRead(fullPath, scripts, readFile);
              }
            }
            break;
          }
        } else if (innerExeName === 'node' || innerExeName === 'node.exe') {
          // - で始まらない最初のトークン
          if (!tok.startsWith('-')) {
            if (scriptExts.some(ext => tok.toLowerCase().endsWith(ext))) {
              const fullPath = resolvePath(tok);
              if (!scripts.some(s => s.path === fullPath)) {
                tryRead(fullPath, scripts, readFile);
              }
            }
            break;
          }
        }
      }
    }
    return scripts;
  }

  // その他：arguments からスクリプト拡張子のパスを探す
  for (const tok of tokens) {
    const clean = stripQuotes(tok);
    if (scriptExts.some(ext => clean.toLowerCase().endsWith(ext)) &&
        (clean.includes(':') || clean.startsWith('\\') || clean.startsWith('/') || clean.startsWith('.'))) {
      const fullPath = resolvePath(clean);
      tryRead(fullPath, scripts, readFile);
      break;
    }
  }

  return scripts;
}

function tokenizeArgs(args) {
  const tokens = [];
  let current = '';
  let inQuote = false;
  let quoteChar = '';
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (inQuote) {
      if (ch === quoteChar) {
        if (i + 1 < args.length && args[i + 1] === quoteChar) {
          current += ch;
          i++;
        } else {
          inQuote = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      inQuote = true;
      quoteChar = ch;
    } else if (ch === ' ') {
      if (current) { tokens.push(current); current = ''; }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

function stripQuotes(s) {
  return s.replace(/^["']|["']$/g, '');
}

function resolvePath(p) {
  // 環境変数展開（簡易）
  let result = p.replace(/%([^%]+)%/g, (_, name) => process.env[name] || '');
  result = result.replace(/\$env:([A-Z_]+)/gi, (_, name) => process.env[name] || '');
  // ~ → USERPROFILE
  if (result.startsWith('~')) {
    result = path.join(os.homedir(), result.slice(1));
  }
  return path.resolve(result);
}

function tryRead(filePath, scripts, readFile) {
  try {
    const text = readFile(filePath, 'utf8');
    scripts.push({ path: filePath, text: String(text) });
  } catch (e) {
    scripts.push({ path: filePath, unreadable: true });
  }
}

function resolveInnerScripts(text) {
  const results = [];
  const lines = String(text ?? '').split(/\r?\n/);
  for (const line of lines) {
    // powershell -File "script.ps1"
    const psMatch = line.match(/(?:powershell|pwsh)(?:\.exe)?\s+.*?(?:-File|-Command)\s+"([^"]+\.ps1)"/i);
    if (psMatch) {
      const p = resolvePath(psMatch[1]);
      try {
        results.push({ path: p, text: fs.readFileSync(p, 'utf8') });
      } catch { results.push({ path: p, unreadable: true }); }
      continue;
    }
    // node "script.mjs"
    const nodeMatch = line.match(/\bnode(?:\.exe)?\s+"([^"]+\.(?:mjs|js))"/i);
    if (nodeMatch) {
      const p = resolvePath(nodeMatch[1]);
      try {
        results.push({ path: p, text: fs.readFileSync(p, 'utf8') });
      } catch { results.push({ path: p, unreadable: true }); }
    }
  }
  return results;
}

// ── classifyTask ──
export function classifyTask(task, scans, { now = Date.now(), recentDays = 7, kyuuProbe = null } = {}) {
  const reasons = [];
  const scan = scans?.[task.taskName];
  const hasFileOps = scan && scan.fileOps.length > 0;
  const hasUserPaths = scan && scan.userPaths.length > 0;
  const state = String(task.state ?? '');
  const lastRun = task.lastRunTime ? new Date(task.lastRunTime) : null;
  const lastRunRecent = lastRun && (now - lastRun.getTime()) < recentDays * 86400000;

  // 赤：ファイル操作＋利用者パス、かつ（記録なし OR 除外なし）
  if (hasFileOps && hasUserPaths) {
    if (!scan.hasLedger || !scan.hasExclusion) {
      const parts = [];
      if (!scan.hasLedger) parts.push('記録なし');
      if (!scan.hasExclusion) parts.push('除外なし');
      reasons.push(`ファイル操作＋利用者パス（${parts.join('・')}）`);
    }
  }

  // 赤（食い違い）：Disabled なのに最終実行が直近
  if (state === 'Disabled' && lastRunRecent) {
    reasons.push(`Disabled だが最終実行が${recentDays}日以内（${task.lastRunTime}）`);
  }

  // 赤（食い違い）：Disabled なのに kyuuProbe が直近
  if (state === 'Disabled' && kyuuProbe) {
    const probeTime = kyuuProbe.latestTimestamp || kyuuProbe.latestMtime;
    if (probeTime) {
      const probeDate = new Date(probeTime);
      if ((now - probeDate.getTime()) < recentDays * 86400000) {
        reasons.push(`Disabled だが移動先が${recentDays}日以内に更新（${probeTime}）`);
      }
    }
  }

  // 既に赤の理由があれば red
  if (reasons.length > 0) return { level: 'red', reasons };

  // 黄：ファイル操作＋利用者パスあるが記録も除外もある
  if (hasFileOps && hasUserPaths && scan.hasLedger && scan.hasExclusion) {
    reasons.push('ファイル操作＋利用者パス（記録・除外あり・要確認）');
    return { level: 'yellow', reasons };
  }

  // 黄：期限切れ単発で有効
  const isTimeTrigger = task.triggers?.some(t => t.type === 'MSFT_TaskTimeTrigger' || t.type?.includes('TimeTrigger'));
  const hasNextRun = task.nextRunTime && new Date(task.nextRunTime).getTime() > now;
  const isEnabled = state === 'Ready';
  if (isTimeTrigger && !hasNextRun && isEnabled) {
    reasons.push('期限切れ単発タスクが有効');
  }

  // 黄：説明・名前に「移管済み」「旧」「old」「deprecated」があるのに Ready
  const taskName = String(task.taskName ?? '');
  const description = String(task.description ?? '');
  const staleText = /移管済み|(^|[^A-Za-z])old([^A-Za-z]|$)|deprecated|(^|[\/ _-])旧/i;
  if (staleText.test(taskName) || staleText.test(description)) {
    if (isEnabled) {
      reasons.push(`説明・名前に「${taskName.match(staleText)?.[0] || description.match(staleText)?.[0]}」があるが Ready`);
    }
  }

  // 黄：台本が読めない
  if (scan && scan.unreadableScripts && scan.unreadableScripts.length > 0) {
    reasons.push(`台本が読めない: ${scan.unreadableScripts.map(s => s.path).join(', ')}`);
  }

  if (reasons.length > 0) return { level: 'yellow', reasons };

  return { level: 'green', reasons: [] };
}

// ── kyuuProbe ──
export function kyuuProbe(dir, fsImpl = fs) {
  try {
    const items = fsImpl.readdirSync(dir, { withFileTypes: true });
    let latestMtime = null;
    let latestTimestamp = null;
    let count = 0;
    const namePattern = /_(\d{8})-(\d{6})$/;

    for (const item of items) {
      count++;
      try {
        const stat = fsImpl.statSync(path.join(dir, item.name));
        const mtime = stat.mtime.toISOString();
        if (!latestMtime || mtime > latestMtime) latestMtime = mtime;
      } catch { /* skip */ }

      const nameMatch = item.name.match(namePattern);
      if (nameMatch) {
        const y = nameMatch[1].slice(0, 4), m = nameMatch[1].slice(4, 6), d = nameMatch[1].slice(6, 8);
        const hh = nameMatch[2].slice(0, 2), mm = nameMatch[2].slice(2, 4), ss = nameMatch[2].slice(4, 6);
        const ts = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+09:00`).toISOString();
        if (!latestTimestamp || ts > latestTimestamp) latestTimestamp = ts;
      }
    }

    return { latestMtime, latestTimestamp, count };
  } catch (e) {
    if (e.code === 'ENOENT') return { latestMtime: null, latestTimestamp: null, count: 0 };
    throw e;
  }
}

// ── renderMarkdown ──
export function renderMarkdown(result) {
  const { tasks, scans, classifications, counts } = result;
  const lines = [];

  lines.push(`赤 ${counts.red}／黄 ${counts.yellow}／緑 ${counts.green}／取得タスク数 ${counts.total}`);

  const redTasks = tasks.filter(t => classifications[t.taskName]?.level === 'red');
  const yellowTasks = tasks.filter(t => classifications[t.taskName]?.level === 'yellow');

  if (redTasks.length > 0) {
    lines.push('', '## 赤（2原則違反の疑い）');
    lines.push('| タスク名 | 状態 | 最終実行 | 理由 | 該当行 |');
    lines.push('|---|---|---|---|---|');
    for (const task of redTasks) {
      const cls = classifications[task.taskName];
      const scan = scans[task.taskName];
      const opLines = scan?.fileOps.map(fo => `${fo.line}`).join(', ') || '-';
      const lastRun = task.lastRunTime ? new Date(task.lastRunTime).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) : '-';
      lines.push(`| ${task.taskName} | ${task.state} | ${lastRun} | ${cls.reasons.join('; ')} | ${opLines} |`);
    }
  }

  if (yellowTasks.length > 0) {
    lines.push('', '## 黄（要確認）');
    lines.push('| タスク名 | 状態 | 最終実行 | 理由 | 該当行 |');
    lines.push('|---|---|---|---|---|');
    for (const task of yellowTasks) {
      const cls = classifications[task.taskName];
      const scan = scans[task.taskName];
      const opLines = scan?.fileOps.map(fo => `${fo.line}`).join(', ') || '-';
      const lastRun = task.lastRunTime ? new Date(task.lastRunTime).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) : '-';
      lines.push(`| ${task.taskName} | ${task.state} | ${lastRun} | ${cls.reasons.join('; ')} | ${opLines} |`);
    }
  }

  if (counts.green > 0) {
    lines.push('', `## 緑（${counts.green}件）`);
    lines.push('問題なし');
  }

  return lines.join('\n');
}

// ── 補助 ──
function resolvePcLabel(home) {
  const labelFile = path.join(home, 'gb-offload', 'pc-label.txt');
  try {
    return fs.readFileSync(labelFile, 'utf8').trim();
  } catch {
    return os.hostname();
  }
}

function loadDisabledState(home) {
  const stateFile = path.join(home, '.claude', 'state', 'automation-audit-disabled.json');
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return {};
  }
}

function saveDisabledState(home, state) {
  const stateFile = path.join(home, '.claude', 'state', 'automation-audit-disabled.json');
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8');
}

function runPowerShell(script, { spawnImpl = spawnSync } = {}) {
  const result = spawnImpl('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ErrorActionPreference='Stop';${script}`,
  ], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || `powershell exit ${result.status}`);
  const text = String(result.stdout || '').trim();
  if (!text) return null;
  if (text.startsWith('﻿')) return JSON.parse(text.substring(1));
  return JSON.parse(text);
}

// ── main ──
export async function main(argv = process.argv.slice(2), { execImpl, readFile = fs.readFileSync, stdout = console.log, stderr = console.error } = {}) {
  const home = process.env.ORGIAST_HOME || os.homedir();
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--out-dir') args.outDir = argv[++i];
    else if (a === '--pc') args.pc = argv[++i];
    else if (a === '--no-inbox') args.noInbox = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--disable') args.disable = argv[++i];
    else if (a === '--restore') args.restore = argv[++i];
    else if (!a.startsWith('-')) args._.push(a);
  }

  // --disable / --restore は即座に処理
  if (args.disable) {
    const state = loadDisabledState(home);
    const psScript = `$t=Get-ScheduledTask -TaskName '${args.disable.replaceAll("'", "''")}' -ErrorAction Stop;[string]$t.State`;
    try {
      const currentState = runPowerShell(psScript, { spawnImpl: execImpl });
      state[args.disable] = { previousState: currentState, disabledAt: new Date().toISOString() };
      if (!args.dryRun) {
        runPowerShell(`Disable-ScheduledTask -TaskName '${args.disable.replaceAll("'", "''")}' -ErrorAction Stop | Out-Null`, { spawnImpl: execImpl });
        saveDisabledState(home, state);
        stdout(`Disabled: ${args.disable}（前の状態: ${currentState}）`);
      } else {
        stdout(`[DRY] Disable-ScheduledTask -TaskName '${args.disable}'（前の状態: ${currentState}）`);
      }
    } catch (e) {
      stderr(`--disable 失敗: ${e.message}`);
      return 1;
    }
    return 0;
  }

  if (args.restore) {
    const state = loadDisabledState(home);
    const record = state[args.restore];
    if (!record) {
      stderr(`--restore: ${args.restore} の記録がありません`);
      return 1;
    }
    if (record.previousState === 'Ready') {
      if (!args.dryRun) {
        runPowerShell(`Enable-ScheduledTask -TaskName '${args.restore.replaceAll("'", "''")}' -ErrorAction Stop | Out-Null`, { spawnImpl: execImpl });
        delete state[args.restore];
        saveDisabledState(home, state);
        stdout(`Restored: ${args.restore} → Ready`);
      } else {
        stdout(`[DRY] Enable-ScheduledTask -TaskName '${args.restore}'`);
      }
    } else {
      stdout(`${args.restore} の前の状態は ${record.previousState} なので復元しません`);
    }
    return 0;
  }

  // メイン監査
  const pc = args.pc || resolvePcLabel(home);
  const outDir = args.outDir || path.join(home, 'gb-reports');

  // タスクの取得（1回のPowerShell）
  const psScript = `@(Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\\Microsoft\\*' } | ForEach-Object {
    $t=$_;$i=Get-ScheduledTaskInfo -TaskName $t.TaskName -TaskPath $t.TaskPath;
    $last=if($i.LastRunTime){$i.LastRunTime.ToUniversalTime().ToString('o')}else{$null};
    $next=if($i.NextRunTime){$i.NextRunTime.ToUniversalTime().ToString('o')}else{$null};
    $triggers=@($t.Triggers|ForEach-Object{[pscustomobject]@{type=$_.CimClass.CimClassName;enabled=$_.Enabled}});
    $actions=@($t.Actions|ForEach-Object{[pscustomobject]@{execute=$_.Execute;arguments=$_.Arguments}});
    [pscustomobject]@{
      taskName=$t.TaskName;taskPath=$t.TaskPath;state=[string]$t.State;
      lastRunTime=$last;nextRunTime=$next;lastTaskResult=$i.LastTaskResult;
      triggers=$triggers;actions=$actions;description=$t.Description
    }
  }) | ConvertTo-Json -Depth 4 -Compress`;

  let tasks;
  try {
    tasks = runPowerShell(psScript, { spawnImpl: execImpl });
    if (!tasks) tasks = [];
    if (!Array.isArray(tasks)) tasks = [tasks];
  } catch (e) {
    stderr(`タスク取得失敗: ${e.message}`);
    return 1;
  }

  // 各タスクの台本を読む
  const scans = {};
  const now = Date.now();

  for (const task of tasks) {
    const scan = { fileOps: [], userPaths: [], hasLedger: false, hasExclusion: false, unreadableScripts: [] };
    const allScripts = [];

    for (const action of (task.actions || [])) {
      const resolved = resolveScripts(action, readFile);
      for (const s of resolved) {
        if (s.unreadable) {
          scan.unreadableScripts.push(s);
        } else {
          allScripts.push(s);
        }
      }
    }

    // 全台本を統合して scan
    for (const s of allScripts) {
      const sscan = scanScript(s.text);
      scan.fileOps.push(...sscan.fileOps);
      scan.userPaths.push(...sscan.userPaths);
      if (sscan.hasLedger) scan.hasLedger = true;
      if (sscan.hasExclusion) scan.hasExclusion = true;
    }

    // 重複除去
    scan.fileOps = scan.fileOps.filter((fo, i, a) => a.findIndex(x => x.line === fo.line && x.op === fo.op) === i);
    scan.userPaths = [...new Set(scan.userPaths)];

    scans[task.taskName] = scan;
  }

  // kyuuProbe：既定の場所 + 台本中の移動先パス
  const probeDirs = [
    path.join(os.homedir(), 'Downloads', '旧'),
    path.join(os.homedir(), 'Downloads', 'old'),
  ];
  // 台本中の移動先パスを収集
  for (const scan of Object.values(scans)) {
    for (const fo of scan.fileOps) {
      const destMatch = fo.text.match(/-Destination\s+"([^"]+)"/i);
      if (destMatch) {
        const dest = resolvePath(destMatch[1]);
        if (!probeDirs.includes(dest)) probeDirs.push(dest);
      }
    }
  }
  // 最初に見つかった有効な probe を使う
  let probeResult = null;
  for (const dir of probeDirs) {
    const pr = kyuuProbe(dir);
    if (pr.count > 0) { probeResult = pr; break; }
  }

  // 分類
  const classifications = {};
  const counts = { red: 0, yellow: 0, green: 0, total: tasks.length };

  for (const task of tasks) {
    const cls = classifyTask(task, scans, { now, recentDays: 7, kyuuProbe: probeResult });
    classifications[task.taskName] = cls;
    counts[cls.level]++;
  }

  // 結果オブジェクト
  const result = { generatedAt: new Date(now).toISOString(), pc, counts, tasks: tasks.map(t => ({
    taskName: t.taskName, taskPath: t.taskPath, state: t.state,
    lastRunTime: t.lastRunTime, nextRunTime: t.nextRunTime,
    lastTaskResult: t.lastTaskResult,
    triggers: t.triggers,
    actions: (t.actions || []).map(a => ({ execute: a.execute, arguments: redactArgs(a.arguments) })),
    description: t.description,
  })), scans: Object.fromEntries(Object.entries(scans).map(([name, s]) => [name, {
    fileOps: s.fileOps, userPaths: s.userPaths,
    hasLedger: s.hasLedger, hasExclusion: s.hasExclusion,
    unreadableScripts: s.unreadableScripts,
  }])), classifications: Object.fromEntries(Object.entries(classifications)) };

  // 出力
  fs.mkdirSync(outDir, { recursive: true });

  if (!args.dryRun) {
    const md = renderMarkdown({ tasks, scans, classifications, counts });
    fs.writeFileSync(path.join(outDir, `automation-audit-${pc}.md`), md, 'utf8');
    fs.writeFileSync(path.join(outDir, `automation-audit-${pc}.json`), JSON.stringify(result, null, 2), 'utf8');

    // 心拍
    const heartbeat = { at: result.generatedAt, pc, counts };
    fs.writeFileSync(path.join(outDir, `automation-audit-heartbeat-${pc}.json`), JSON.stringify(heartbeat, null, 2), 'utf8');

    // 赤が1件以上で --no-inbox でなければ kim-inbox へ
    if (counts.red > 0 && !args.noInbox) {
      const redList = tasks.filter(t => classifications[t.taskName]?.level === 'red')
        .map(t => `- ${t.taskName}: ${classifications[t.taskName].reasons.join('; ')}`);
      const dedupeKey = `automation-principle-audit:${pc}:${redList.map(r => r.replace(/\s+/g, '')).sort().join(',')}`;
      const body = [`赤 ${counts.red}件（${pc}）`, '', ...redList].join('\n');
      const bodyFile = path.join(outDir, `.automation-audit-inbox-${process.pid}.md`);
      fs.writeFileSync(bodyFile, body, 'utf8');
      const inboxResult = spawnSync(process.execPath, [
        path.join(HERE, 'kim-inbox.mjs'),
        '--add', '--kind', 'info', '--force-kind',
        '--source', 'automation-principle-audit',
        '--dedupe-key', dedupeKey,
        '--body-file', bodyFile,
      ], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
      fs.rmSync(bodyFile, { force: true });
      if (inboxResult.error || inboxResult.status !== 0) {
        stderr(`kim-inbox への送信に失敗: ${inboxResult.stderr?.trim() || inboxResult.error?.message}`);
      }
    }

    if (args.json) {
      stdout(JSON.stringify(result));
    } else {
      stdout(md);
    }
  } else {
    // dry-run
    const md = renderMarkdown({ tasks, scans, classifications, counts });
    stdout(`[DRY] 出力先: ${outDir}\\automation-audit-${pc}.md`);
    stdout(md);
    if (args.json) stdout(JSON.stringify(result));
  }

  return 0;
}

if (isEntry(import.meta.url)) {
  main().then(c => { process.exitCode = c; }).catch(e => { console.error(e?.message || e); process.exitCode = 1; });
}