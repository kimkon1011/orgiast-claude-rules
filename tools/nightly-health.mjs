#!/usr/bin/env node
import { runStaleTaskHealth } from './stale-task-health.mjs';
import { resolveFleetLabel } from './lib/fleet-label.mjs';
import fs from 'node:fs';
import { runAudit } from './unattended-job-audit.mjs';
import { scan as scanStalls, asAnomalies } from './stall-scan.mjs';
import { expectationLog, logIsStale } from './lib/health-signals.mjs';
import { runConvergenceWatch } from './fleet-convergence-watch.mjs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { redactSecrets } from './webhook-health.mjs';
import { getScheduledTaskInfo, TASK_RESULTS } from './lib/scheduled-task.mjs';
import { checkGasMasterDrift } from './gas-master-drift.mjs';
import { runAutoSessionStreakWatch } from './auto-session-streak-watch.mjs';
import { isolationGuide, collectDiskErrors } from './lib/disk-errors.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_NOTIFICATION_ITEMS = 12;
const INITIAL_TAIL_LINES = 200;
const TASK_START_REFUSED = TASK_RESULTS.START_REFUSED;

export function formatDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// 夜間バッチ内の選別は専用ログに出ない。別工程やサマリの更新では復旧としない。
export function hasRecentTriageResult(logsDir, now, maxAgeHours, read = fs.readFileSync) {
  const day = new Date(now);
  for (let i = 0; i <= Math.ceil(maxAgeHours / 24); i++, day.setDate(day.getDate() - 1)) {
    const date = formatDate(day).slice(0, 10);
    let contents;
    try {
      contents = read(path.join(logsDir, `nightly-batch-${date}.log`), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      return false;
    }
    for (const line of contents.replace(/^\uFEFF/, '').split(/\r?\n/).reverse()) {
      const match = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) \/ ai-news-triage \/ (.*)$/.exec(line);
      if (!match) continue;
      const time = new Date(match[1].replace(' ', 'T'));
      return match[1].startsWith(date) && formatDate(time) === match[1] && time <= now
        && !logIsStale(time.getTime(), maxAgeHours, now.getTime())
        && /^(skip:対象なし|ok:検証\d+件 done\d+ rejected\d+ pending\d+)$/.test(match[2]);
    }
  }
  return false;
}

export function evaluateScheduledTaskHealth(expectation, info, { now = new Date(), logMtimeMs = null } = {}) {
  if (!Number.isFinite(expectation?.maxRunHours) || !info) return [];

  const lastRunTime = info.lastRunTime;
  // 一度も実行されていないタスクは lastRunTime が 1999 年になる。これを「起動したのにログが無い」
  // と誤検知しないため、neverRun は無条件で除外する（新規PCの初回ヘルスで鳴らないように）。
  if (info.neverRun) return [];
  const lastRunMs = Date.parse(lastRunTime);
  if (!Number.isFinite(lastRunMs)) return [];

  const elapsedMs = now - lastRunMs;
  const anomalies = [];
  const anomaly = (type, message) => ({ type, label: expectation.label, message, expectation });

  if (Number.isFinite(expectation.maxLastRunHours) && elapsedMs > expectation.maxLastRunHours * 3600000) {
    anomalies.push(anomaly('task_stale', `最終起動 ${lastRunTime} が期待 ${expectation.maxLastRunHours} 時間を超えています`));
  }

  if (info.state === 'Running' && elapsedMs / 3_600_000 > expectation.maxRunHours) {
    anomalies.push(anomaly('task_overrun', `実行が上限 ${expectation.maxRunHours} 時間を超えて継続中（開始: ${lastRunTime}）。前回インスタンスの長期生存は次回起動の拒否（0x800710E0）につながります`));
  }
  // 「起動したのにログが1行も動いていない」ときだけ鳴らす。0x800710E0 は
  // 前回インスタンスが生存していた証拠なので原因として併記するが、**ログが動いている回は黙る**
  // （実測 2026-09-13: 起動拒否の記録が残っていても当日のログは正常に伸びていた＝拒否だけでは異常と言えない）。
  // 多段アクションのタスクでは LastRunTime が最終アクションの開始時刻に更新される
  // （実測 2026-09-26: OrgiastNightlyBatch = nightly-batch.ps1→ai-news-triage→pricing-brief の3アクション。
  // 03:00:43 起動のインスタンスが全アクション正常終了したのに LastRunTime=03:37:57（=最終アクション開始、
  // ai-news-triage.log の最終書込 03:37:57 と一致）となり、先頭アクションのログ最終書込 03:36:34 より後ろと
  // 判定されて毎回誤報した）。lastTaskResult=0 は全アクション正常終了の積極証拠なので mtime 比較から除外する。
  // ログファイル自体が無い場合だけは result=0 でも鳴らす（成功したならログがあるはずだから）。
  const completedOk = Number(info.lastTaskResult) === 0;
  const lostRun = elapsedMs > 3_600_000 && (logMtimeMs === null || (logMtimeMs < lastRunMs && !completedOk));
  if (lostRun) {
    const where = logMtimeMs === null
      ? '対応するログファイルが 1 つも作られていません'
      : `ログはそれより前（${new Date(logMtimeMs).toISOString()}）から 1 行も更新されていません`;
    if (info.lastTaskResult === TASK_START_REFUSED && elapsedMs <= 36 * 3_600_000) {
      anomalies.push(anomaly('task_start_refused', `タスクは ${lastRunTime} に起動を試みましたが拒否され（0x800710E0 / 既に実行中のインスタンスがあった）、${where}（起動直後に死んだ）`));
    } else {
      anomalies.push(anomaly('task_started_no_log', `タスクは ${lastRunTime} に起動しましたが、${where}（起動直後に死んだ可能性）`));
    }
  }
  return anomalies;
}

export async function defaultRunTests(spawnImpl) {
  if (!spawnImpl) ({ spawnSync: spawnImpl } = await import('node:child_process'));
  const result = spawnImpl(process.execPath, ['--test', '--test-reporter=tap', 'tools/*.test.mjs', 'tools/lib/*.test.mjs'], {
    encoding: 'utf8',
    shell: false,
    timeout: 15 * 60 * 1000,
    killSignal: 'SIGKILL'
  });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error,
    allTestFiles: ['tools/*.test.mjs', 'tools/lib/*.test.mjs']
  };
}

export async function defaultGitImpl(args, { cwd, timeout = 20_000 } = {}) {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync('git', args, { windowsHide: true, cwd, timeout, encoding: 'utf8', shell: false });
  return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '', error: result.error };
}

export function extractHookToolPaths(settings) {
  const found = new Set();
  const visit = (value) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    if (typeof value.command === 'string') {
      const regex = /(?:^|\s)(?:node\s+|-File\s+)(?:"([^"]+\.(?:mjs|ps1))"|'([^']+\.(?:mjs|ps1))'|([^\s"']+\.(?:mjs|ps1)))(?=\s|$)/gi;
      for (const match of value.command.matchAll(regex)) found.add(match[1] || match[2] || match[3]);
    }
    Object.values(value).forEach(visit);
  };
  visit(settings?.hooks);
  return [...found];
}

let currentPlatform = process.platform;
export function getPlatform() {
  return currentPlatform;
}
export function setPlatform(platform) {
  currentPlatform = platform;
}

export function nativePath(filePath, platform = getPlatform()) {
  if (platform === 'win32') return filePath;
  const match = filePath.match(/^([A-Za-z]):[\\/](.*)$/);
  return match ? `/mnt/${match[1].toLowerCase()}/${match[2].replaceAll('\\', '/')}` : filePath;
}

function findCheckoutRoot(filePath, platform = getPlatform()) {
  let current = path.dirname(path.resolve(nativePath(filePath, platform)));
  while (true) {
    if (fs.existsSync(path.join(current, '.git'))) {
      try { return fs.realpathSync(current); } catch { return current; }
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

async function detectHookVersionDrift({ settingsPath, gitImpl, platform = getPlatform() }) {
  const settings = readJson(settingsPath, null);
  if (!settings) return { anomalies: [], notes: [] };
  const groups = new Map();
  for (const configuredPath of extractHookToolPaths(settings)) {
    const convertedPath = nativePath(configuredPath, platform);
    let filePath;
    try { filePath = fs.realpathSync(convertedPath); } catch { filePath = convertedPath; }
    const root = findCheckoutRoot(filePath, platform);
    if (!root) continue;
    const groupKey = platform === 'win32' ? root.toLowerCase() : root;
    if (!groups.has(groupKey)) groups.set(groupKey, { root, files: [] });
    const group = groups.get(groupKey);
    const hasFile = group.files.some((existing) => platform === 'win32'
      ? existing.toLowerCase() === filePath.toLowerCase()
      : existing === filePath);
    if (!hasFile) group.files.push(filePath);
  }

  const anomalies = [];
  const notes = [];
  for (const { root, files } of groups.values()) {
    // 同じリポを2箇所にチェックアウトしている場合 basename だけでは区別できない
    // （実測: ~/orgiast-claude-rules と ~/Downloads/orgiast-claude-rules の両方を hook が使っていた）。
    // 親ディレクトリ名を添えて、どちらを直すべきか分かるようにする。
    const checkout = `${path.basename(path.dirname(root))}/${path.basename(root)}`;
    const fetched = await gitImpl(['fetch', 'origin', 'main'], { cwd: root, timeout: 20_000 });
    if (fetched?.error || fetched?.status !== 0) {
      const reason = fetched?.error?.message || fetched?.stderr?.trim() || `終了コード ${fetched?.status ?? '不明'}`;
      notes.push(`フック版ずれ判定をスキップ: ${checkout}: ${reason.replace(/\r?\n/g, ' ').slice(0, 200)}`);
      continue;
    }
    const behindResult = await gitImpl(['rev-list', '--count', 'HEAD..origin/main'], { cwd: root, timeout: 20_000 });
    const behind = behindResult?.status === 0 ? Number.parseInt(behindResult.stdout.trim(), 10) || 0 : 0;
    const mismatched = [];
    for (const filePath of files) {
      const relative = path.relative(root, filePath).replaceAll('\\', '/');
      const mainFile = await gitImpl(['show', `origin/main:${relative}`], { cwd: root, timeout: 20_000 });
      if (mainFile?.status !== 0 || mainFile?.error) continue; // main に無い新規ツール
      let local;
      try { local = fs.readFileSync(filePath, 'utf8'); } catch { continue; }
      if (local !== mainFile.stdout) mismatched.push(path.basename(filePath));
    }
    if (mismatched.length) {
      anomalies.push({
        type: 'hook_version_drift',
        label: 'フック版ずれ',
        message: `${checkout} が origin/main より ${behind} コミット遅れ / フック実行ファイル ${mismatched.length}件が main と不一致: ${mismatched.slice(0, 5).join(', ')}`
      });
    }
  }
  return { anomalies, notes };
}

async function defaultNotify(text, { home }) {
  const { notifyKim } = await import('./notify-kim.mjs');
  const result = await notifyKim(text, { home });
  if (result.delivered === 'none') throw new Error(`通知送信が失敗しました: ${result.reason || '不明な理由'}`);
  return result;
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, filePath);
}

function tailLines(buffer, count = INITIAL_TAIL_LINES) {
  const lines = buffer.toString('utf8').split(/\r?\n/);
  return lines.slice(Math.max(0, lines.length - count - (lines.at(-1) === '' ? 1 : 0)));
}

function linesSinceOffset(logPath, previousSize) {
  const buffer = fs.readFileSync(logPath);
  if (Number.isInteger(previousSize) && previousSize >= 0 && previousSize <= buffer.length) {
    return { lines: buffer.subarray(previousSize).toString('utf8').split(/\r?\n/), size: buffer.length, incremental: true };
  }
  return { lines: tailLines(buffer), size: buffer.length, incremental: false };
}

export function isFailureLine(line) {
  const trimmed = line.trimStart();
  if (!trimmed.trim() || line.includes('/ サマリ /')) return false;

  // Strip optional leading timestamps (e.g. "[2026-09-05 12:00:00]") and optional bracket prefixes (e.g. "[booth-feedback-intake]")
  const cleanLine = trimmed
    .replace(/^(?:\[?\d{4}[-/]\d{2}[-/]\d{2}[ T]\d{2}:\d{2}:\d{2}\]?\s*[:\-]?\s*)/, '')
    .replace(/^\[[^\]]+\]\s*/, '')
    .trimStart();

  if (/^(?:HEAD is now at|From https:\/\/|From git@|\*\s+branch\b|Already up to date\b|Updating\s|Fast-forward\b)/i.test(cleanLine)) return false;

  // robocopy /MIR のファイル列挙行（New File / Newer / *EXTRA File / *EXTRA Dir 等）は
  // 「転送・削除する対象」の情報行であって失敗ではない。除外しないと、名前に error を
  // 含むファイル（実測 2026-10-13: repo-backups\...\nightly-batch-error-detail.test.mjs）を
  // 失敗と誤検知する（バックアップは complete で正常終了、robocopy exit=3＝コピー有+余剰有）。
  if (/^(?:\*?EXTRA(?:\s+(?:File|Dir))?|New\s+(?:File|Dir)|Newer|Older|Changed|Same)\b/i.test(cleanLine)) return false;

  let remainder = line
    .replace(/\berror\s*[:= ]*\s*(?:[0-9]*[0]|-(?!\w))/gi, '')
    .replace(/失敗\s*[:：= ]*\s*0(?!\w)/g, '')
    .replace(/\bfailed?\s*[:= ]*\s*(?:[0-9]*[0]|-(?!\w))/gi, '')
    .replace(/\bdead\s*[:= ]*\s*(?:[0-9]*[0]|-(?!\w))/gi, '')
    .replace(/\bNG\s*[:：= ]*\s*0(?!\w)/gi, '');
  return /error|\bNG\s*[:：]|Exception|MODULE_NOT_FOUND|Traceback|失敗|終了コード\s*[1-9]/i.test(remainder);
}

function recentLines(lines, now, useTimestampFilter) {
  if (!useTimestampFilter) return lines;
  const timestampRegex = /(?:^|\[)(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/;
  const hasTimestamps = lines.some((line) => timestampRegex.test(line));
  if (!hasTimestamps) return lines;
  let lastTimestamp = null;
  return lines.filter((line) => {
    const match = line.match(timestampRegex);
    if (match) {
      lastTimestamp = new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
        Number(match[6])
      );
    }
    if (!lastTimestamp) return false;
    const elapsed = now - lastTimestamp;
    return elapsed >= -5 * 60 * 1000 && elapsed <= DAY_MS;
  });
}

function latestRunLines(lines, logFile, incremental) {
  if (incremental) return lines;
  const stem = logFile.replace(/\.log$/i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundary = new RegExp(`^(?:\\[)?${stem}(?:\\]|:)`, 'i');
  let lastBoundary = -1;
  for (let index = 0; index < lines.length; index++) {
    if (boundary.test(lines[index])) lastBoundary = index;
  }
  return lastBoundary >= 0 ? lines.slice(lastBoundary) : lines;
}

export function extractFailCount(output) {
  const matches = [...output.matchAll(/^(?:#|ℹ|✖|\s)*fail\s*[=:]?\s*(\d+)/gim)];
  return matches.length ? Number(matches.at(-1)[1]) : null;
}

export function extractFailingTests(output) {
  const names = [];
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s*not ok\s+\d+\s+-\s+(.+?)\s*$/i) || line.match(/^\s*✖\s+(.+?)\s*$/u);
    if (!match) continue;
    const name = match[1].replace(/\s+\(.*?\)\s*$/, '').trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

export async function runNightlyHealth({
  home,
  now = new Date(),
  runTests = defaultRunTests,
  notify = defaultNotify,
  expectations = null,
  dryRun = false,
  prime = false,
  json = false,
  updateBaseline = false,
  gitImpl = defaultGitImpl,
  platform = getPlatform(),
  settingsPath = path.join(home, '.claude', 'settings.json'),
  baselinePath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'nightly-health-baseline.json'),
  scheduledTaskInfo = getScheduledTaskInfo,
  streakWatch = runAutoSessionStreakWatch,
  staleTaskHealth = runStaleTaskHealth,
  streakNotifyImpl,
  gasDrift = checkGasMasterDrift,
  convergenceWatch = runConvergenceWatch,
  unattendedAudit = runAudit,
  stallScan = scanStalls,
  diskErrors = collectDiskErrors
} = {}) {
  const dirname = path.dirname(fileURLToPath(import.meta.url));
  expectations ??= readJson(path.join(dirname, 'nightly-health-expectations.json'), []);
  const logsDir = path.join(home, '.claude', 'logs');
  const offsetsPath = path.join(home, '.claude', '.nightly-health-offsets.json');
  const oldOffsets = readJson(offsetsPath, {});
  const newOffsets = { ...oldOffsets };
  const anomalies = [];
  const dedicatedStreakAnomalies = new Set();
  try {
    const disk = await diskErrors({ platform });
    if (disk.status === 'fault') anomalies.push({ type: 'disk_hardware_error', label: 'ディスク故障の兆し', message: disk.detail + '。' + isolationGuide });
    else if (disk.status === 'unknown') anomalies.push({ type: 'disk_check_error', label: 'ディスク故障の兆し', message: 'イベントログを確認できず（未確認）' });
  } catch { anomalies.push({ type: 'disk_check_error', label: 'ディスク故障の兆し', message: 'イベントログを確認できず（未確認）' }); }
  try { anomalies.push(...(await staleTaskHealth({ home, now, platform, dryRun: dryRun || prime })).anomalies); }
  catch (error) { anomalies.push({ type: 'stale_task_error', label: '定期タスク参照先', message: error.message }); }
  try {
    const audit = await unattendedAudit({ home, now: now.getTime(), platform, dryRun: dryRun || prime });
    for (const finding of audit.unresolved || []) {
      const anomaly = { type: 'unattended_unresolved', label: '無人ジョブ監査', message: `未修復: ${finding.name}（${finding.reason}）` };
      anomalies.push(anomaly);
      dedicatedStreakAnomalies.add(anomaly);
    }
    if (audit.error) anomalies.push({ type: 'unattended_audit_error', label: '無人ジョブ監査', message: '計測不能' });
  } catch { anomalies.push({ type: 'unattended_audit_error', label: '無人ジョブ監査', message: '計測不能' }); }
  try { anomalies.push(...asAnomalies(await stallScan({ home, now: now.getTime(), platform, expectations, save: !dryRun }))); }
  catch (error) { anomalies.push({ type: 'stall_scan_error', label: '停滞診断', message: error.message }); }
  try {
    await gasDrift({ home, now, dryRun: dryRun || prime, notify });
  } catch (error) {
    anomalies.push({ type: 'gas_master_drift_error', label: 'GAS/master 週次監査', message: error.message });
  }
  try { await convergenceWatch({ home, now: now.getTime(), dryRun: dryRun || prime }); }
  catch { anomalies.push({ type: 'fleet_convergence', label: '配布収束監視', message: 'シート取得または送付に失敗（秘密情報省略）' }); }
  const registeredLogs = new Set();
  const scanTargets = [];
  const logFiles = fs.existsSync(logsDir)
    ? fs.readdirSync(logsDir).filter((file) => file.endsWith('.log'))
    : [];

  try {
    const streakResult = await streakWatch({ home, now, dryRun: dryRun || prime, notifyImpl: streakNotifyImpl });
    for (const item of streakResult.detected) {
      const anomaly = { type: 'auto_session_streak', label: item.jobKey, message: item.message };
      anomalies.push(anomaly);
      dedicatedStreakAnomalies.add(anomaly);
    }
    for (const error of streakResult.errors || []) {
      anomalies.push({ type: 'auto_session_streak', label: error.jobKey, message: `連続失敗の DM 通知に失敗: ${error.message}` });
    }
  } catch (error) {
    anomalies.push({ type: 'auto_session_streak', label: 'auto-session 連続失敗監視', message: `監視処理に失敗: ${error.message || error}` });
  }

  for (const exp of expectations) {
    if (exp.platform && exp.platform !== platform) continue;
    if (exp.fleetLabel && resolveFleetLabel(home) !== exp.fleetLabel) continue;
    let matches = [];
    if (exp.pattern) {
      const regex = new RegExp(exp.pattern);
      matches = logFiles.filter((file) => regex.test(file));
      for (const file of matches) registeredLogs.add(file);
      matches.sort((a, b) => fs.statSync(path.join(logsDir, b)).mtimeMs - fs.statSync(path.join(logsDir, a)).mtimeMs);
    } else if (exp.log) {
      registeredLogs.add(exp.log);
      if (logFiles.includes(exp.log)) matches = [exp.log];
    }
    const resolvedLogPath = expectationLog(home, exp)?.file;
    const triageCovered = () => exp.log === 'ai-news-triage.log'
      && hasRecentTriageResult(logsDir, now, exp.maxAgeHours);
    if (!resolvedLogPath) {
      if (triageCovered()) continue;
      const log = exp.homeFile || exp.log || exp.pattern;
      if (exp.ignore) continue;
      let taskInfo = null;
      if (exp.task) {
        taskInfo = await scheduledTaskInfo(exp.task).catch(() => null);
        anomalies.push(...evaluateScheduledTaskHealth(exp, taskInfo, { now, logMtimeMs: null }));
        if (taskInfo?.neverRun && taskInfo?.nextRunTime && new Date(taskInfo.nextRunTime) > now) continue;
      }
      anomalies.push({ type: 'missing', label: exp.label, log, message: exp.homeFile ? '台帳ファイルが存在しません' : 'ログファイルが存在しません', expectation: exp });
      continue;
    }
    const logPath = resolvedLogPath;
    const logFile = path.basename(resolvedLogPath);
    const stat = fs.statSync(logPath);
    if (logIsStale(stat.mtimeMs, exp.maxAgeHours, now.getTime()) && !triageCovered()) {
      anomalies.push({ type: 'stale', label: exp.label, log: logFile, message: `ログ更新が滞っています（最終更新: ${formatDate(stat.mtime)}、期待: ${exp.maxAgeHours}時間以内）`, expectation: exp });
    }
    if (exp.task) {
      const taskInfo = await scheduledTaskInfo(exp.task).catch(() => null);
      anomalies.push(...evaluateScheduledTaskHealth(exp, taskInfo, { now, logMtimeMs: stat.mtimeMs }));
    }
    if (exp.scan === 'keywords') scanTargets.push({ logFile, label: exp.label });
  }

  for (const { logFile, label } of scanTargets) {
      try {
        const logPath = path.join(logsDir, logFile);
        const previousSize = oldOffsets[logFile]?.size;
        const selection = linesSinceOffset(logPath, previousSize);
        newOffsets[logFile] = { size: selection.size, at: now.toISOString() };
        const latestLines = latestRunLines(selection.lines, logFile, selection.incremental);
        const lines = recentLines(latestLines, now, !selection.incremental);
        const matched = lines.filter(isFailureLine).map((line) => line.trim().slice(0, 200)).slice(0, 3);
        if (matched.length) {
          const expectation = expectations.find((item) => item.label === label);
          anomalies.push({ type: 'failure_traces', label, log: logFile, message: `ログに失敗を検知: ${matched.join(' / ')}`, expectation });
        }
      } catch (error) {
        anomalies.push({ type: 'log_scan_error', label: logFile, log: logFile, message: `ログ走査に失敗: ${error.message}` });
      }
  }
  const unregisteredLogs = logFiles.filter((file) => !registeredLogs.has(file) && now - fs.statSync(path.join(logsDir, file)).mtime <= 7 * DAY_MS);

  const hookDrift = await detectHookVersionDrift({ settingsPath, gitImpl, platform });
  anomalies.push(...hookDrift.anomalies);
  for (const note of hookDrift.notes) console.log(note);

  let suppressedCount = 0;
  try {
    const testResult = await runTests();
    if (testResult.error?.code === 'ETIMEDOUT') {
      anomalies.push({ type: 'test_failure', label: 'ローカルテスト', message: 'テスト実行が15分でタイムアウト' });
    } else if (testResult.error) throw testResult.error;
    const output = `${testResult.stdout || ''}\n${testResult.stderr || ''}`;
    const failCount = extractFailCount(output);
    const isRed = !testResult.error && (testResult.status !== 0 || (failCount !== null && failCount > 0));
    const failing = isRed ? extractFailingTests(output) : [];
    if (updateBaseline) writeJson(baselinePath, { failing, recordedAt: now.toISOString() });
    const baseline = updateBaseline ? failing : readJson(baselinePath, { failing: [] }).failing || [];
    const baselineSet = new Set(baseline);
    suppressedCount = failing.filter((name) => baselineSet.has(name)).length;
    const newFailures = failing.filter((name) => !baselineSet.has(name));
    for (const name of newFailures) {
      anomalies.push({ type: 'test_failure', label: 'ローカルテスト', testName: name, message: `テスト失敗: ${name}` });
    }
    if (isRed && failing.length === 0) {
      anomalies.push({ type: 'test_failure', label: 'ローカルテスト', message: `テスト失敗 (失敗 ${failCount ?? '件数不明'}件、テスト名不明)` });
    }
  } catch (error) {
    anomalies.push({ type: 'test_failure', label: 'ローカルテスト', message: `テスト実行中に例外が発生しました: ${error.message}` });
  }

  if (!dryRun) {
    try { writeJson(offsetsPath, newOffsets); } catch (error) { console.error('オフセットの書き込みに失敗しました:', error); }
  }

  for (const anomaly of anomalies) {
    if (!anomaly.expectation) anomaly.expectation = expectations.find((item) => item.label === anomaly.label) || null;
    if (anomaly.log && !anomaly.logTail) {
      try { anomaly.logTail = redactSecrets(tailLines(fs.readFileSync(path.join(logsDir, anomaly.log)), 80).join('\n')); } catch { anomaly.logTail = ''; }
    }
  }
  writeJson(path.join(home, '.claude', '.nightly-health-last.json'), {
    ranAt: now.toISOString(), anomalies, unregisteredLogs, suppressedCount
  });

  // 未登録ログ・baseline抑制は「異常」ではなく注記なので、それ単独では通知しない。
  // これらで通知が飛ぶと、平穏な夜も毎日DMが来て通知そのものが読まれなくなる。
  // Keep all detections in the report, but never send a second DM through the
  // general health notifier (or bypass the watcher's per-job daily suppression).
  const notificationAnomalies = dryRun || prime
    ? anomalies : anomalies.filter((item) => !dedicatedStreakAnomalies.has(item));
  if (notificationAnomalies.length === 0) {
    const message = anomalies.length ? 'auto-session:専用 DM 経路で通知・重複抑制済み' : 'ok:異常なし';
    if (json) console.log(JSON.stringify({ status: anomalies.length ? 'anomaly' : 'ok', anomaliesCount: anomalies.length, anomalies, message }, null, 2));
    else console.log(message);
    return { exitCode: 0, anomalies, message };
  }

  const visible = notificationAnomalies.slice(0, MAX_NOTIFICATION_ITEMS);
  let notificationText = `⚠️ 夜間ジョブ異常 ${notificationAnomalies.length}件\n`;
  for (const anomaly of visible) notificationText += `- ${anomaly.label}: ${anomaly.message}\n`;
  if (notificationAnomalies.length > visible.length) notificationText += `…ほか ${notificationAnomalies.length - visible.length}件（全件は Claude が点検ログで確認します）\n`;
  if (suppressedCount) notificationText += `（既知の赤 ${suppressedCount}件は baseline により抑制）\n`;
  if (unregisteredLogs.length) {
    notificationText += `（未登録のログ ${unregisteredLogs.length}件: ${unregisteredLogs.slice(0, 5).join(', ')}）\n`;
  }
  notificationText += '確認: Claude が夜間点検ログを確認します';

  const hash = crypto.createHash('sha256').update(notificationText).digest('hex');
  const statePath = path.join(home, '.claude', '.nightly-health-state.json');
  const state = readJson(statePath, {});
  const shouldSkip = state.hash === hash && now - new Date(state.sentAt) < DAY_MS;
  if (shouldSkip && !dryRun) {
    const message = 'skip:前回と同一';
    if (json) console.log(JSON.stringify({ status: 'anomaly', anomaliesCount: anomalies.length, anomalies, message, skip: true }, null, 2));
    else console.log(message);
    return { exitCode: 0, anomalies, message, skip: true, suppressedCount };
  }
  if (dryRun) {
    if (json) console.log(JSON.stringify({ status: anomalies.length ? 'anomaly' : 'ok', anomaliesCount: anomalies.length, anomalies, message: notificationText, dryRun: true, suppressedCount }, null, 2));
    else console.log(notificationText);
    return { exitCode: 0, anomalies, message: notificationText, dryRun: true, suppressedCount };
  }
  // --prime: オフセットと state だけ記録して通知しない。導入直後の初回は「末尾200行」を走査するため
  // 既に解決済みの過去の失敗まで拾ってしまい、最初のDMが古い話で埋まる。これを避けるための一度きりの用途。
  if (prime) {
    writeJson(statePath, { hash, sentAt: now.toISOString() });
    const message = `prime:通知せず基準を記録（検知 ${anomalies.length}件）`;
    if (json) console.log(JSON.stringify({ status: 'primed', anomaliesCount: anomalies.length, anomalies, message, suppressedCount }, null, 2));
    else console.log(message);
    return { exitCode: 0, anomalies, message, primed: true, suppressedCount };
  }
  try {
    await notify(notificationText, { home });
    writeJson(statePath, { hash, sentAt: now.toISOString() });
    if (json) console.log(JSON.stringify({ status: 'anomaly', anomaliesCount: anomalies.length, anomalies, message: notificationText, sent: true, suppressedCount }, null, 2));
    else console.log('sent:通知送信完了');
    return { exitCode: 0, anomalies, message: notificationText, sent: true, suppressedCount };
  } catch (error) {
    console.error('通知の送信に失敗しました:', error.message || error);
    return { exitCode: 1, error, anomalies, message: notificationText, suppressedCount };
  }
}

async function main() {
  const { default: os } = await import('node:os');
  try {
    const result = await runNightlyHealth({
      home: process.env.ORGIAST_HOME || os.homedir(),
      now: new Date(),
      dryRun: process.argv.includes('--dry-run'),
      prime: process.argv.includes('--prime'),
      json: process.argv.includes('--json'),
      updateBaseline: process.argv.includes('--update-baseline')
    });
    return result.exitCode ?? 0;
  } catch (error) {
    console.error('エラーが発生しました:', error);
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await main();
