#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { expiryMs } from './claude-login-renew.mjs';
import { ensureApps, history, reboot } from './lib/recovery-windows.mjs';
import { pendingPath, reconnect } from './lib/rc-sessions.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { resolvePcNumber } from './lib/pc-number.mjs';
import { readPaceHold } from './lib/pace-gate.mjs';
import { queueDir } from './lib/usage-resume-queue.mjs';
import { redactAll } from './lib/redact.mjs';

export const codes = { healthy: 0, fixed: 0, 'needs-login': 10, 'usage-wait': 11, 'needs-human': 12, failed: 1, skipped: 0 };
const summaries = {
  healthy: '異常なし', fixed: '復旧処理に成功しました', 'needs-login': 'ログインが必要です',
  'usage-wait': '使用量の制限が解除されるまで待機', 'needs-human': '確認が必要です',
  failed: '診断または復旧に失敗しました', skipped: 'Windows 以外のため復旧を省略しました',
};
const iso = ms => new Date(ms).toISOString();
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

function usage(home, now) {
  const hold = readPaceHold({ home, now });
  const dates = hold.hold ? [Date.parse(hold.until)] : [];
  let pending = false;
  let stale = false, latestStale = -Infinity;
  // 使用率だけでは停止と判定しない。再開キューの Claude 上限記録だけを採用する。
  const dir = queueDir(home);
  let files = [];
  try { files = fs.readdirSync(dir); } catch { /* 未設置 */ }
  for (const file of files) {
    if (!/^[a-f0-9]{24}\.json$/.test(file)) continue;
    try {
      const job = read(path.join(dir, file));
      if (job.state !== 'pending' || job.kind !== 'auto-session' ||
          !/^claude(?:\.exe|\.cmd)?$/i.test(path.win32.basename(job.executable))) continue;
      if (job.lastReason && !['上限継続', '上限待ち'].includes(job.lastReason)) continue;
      if (!job.resetAt) { pending = true; continue; }
      const resetAt = Date.parse(job.resetAt);
      if (!(resetAt > now)) continue;
      // resetAt は見張りが更新する。再試行の開始時刻は上限を再確認した場合だけ使う。
      const observations = [job.stoppedAt];
      if (job.lastReason === '上限継続') observations.push(job.startedAt);
      const observedAt = Math.max(...observations.filter(v => typeof v === 'string')
        .map(Date.parse).filter(ms => ms <= now));
      if (now - observedAt <= 5 * 60 * 60 * 1000) dates.push(resetAt);
      else {
        stale = true;
        latestStale = Math.max(latestStale, observedAt);
      }
    } catch { /* 不明な記録は使わない */ }
  }
  const until = dates.length ? iso(Math.max(...dates)) : null;
  let detail = until ? '解除見込み ' + until
    : pending ? '再開待ちの記録あり（解除時刻なし）'
    : ['expired', 'not-held'].includes(hold.reason) ? 'hold なし' : 'unknown';
  if (stale) {
    const when = Number.isFinite(latestStale)
      ? new Date(latestStale).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + ' JST'
      : '時刻不明';
    detail += `。再開待ちの古い記録あり（上限の最終確認は${when}。いまの上限の根拠にしない）`;
  }
  return { waiting: !!until, until, detail };
}

// 固定スクリプト。対象の名前はデータとして渡し、起動直前にも状態と時刻を再取得する。
const scheduler = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$runner = $env:RECOVER_RUNNER
$order = $env:RECOVER_ORDER
function Worker {
  try {
    $nodes = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -Property ProcessId,ParentProcessId,CommandLine)
    $children = @($nodes | Where-Object { $_.CommandLine -match '(?:^|[\s"\\/])runner[\\/]run\.mjs(?:["\s]|$)' })
    if ($runner -eq 'OrgiastTelegramDeskRunner') {
      # 000 の runner.sqlite は終了後も残る。専用起動役と子の組で確認する。
      $parents = @($nodes | Where-Object { $_.CommandLine -match 'telegram-desk[\\/]start\.mjs(?:["\s]|$)' })
      if (@($children | Where-Object { $parents.ProcessId -contains $_.ParentProcessId }).Count) { return 'alive' }
      if ($children.Count) { return 'unknown' }
      return 'absent'
    }
    $file = Join-Path $env:USERPROFILE '.claude\telegram-desk-runner\runner.lock'
    if (!(Test-Path -LiteralPath $file)) {
      if ($children.Count) { return 'unknown' }
      return 'absent'
    }
    $owner = (Get-Content -LiteralPath $file -Raw | ConvertFrom-Json).pid
    if (!($owner -gt 0)) { return 'unknown' }
    if ($nodes.ProcessId -notcontains $owner) {
      if ($children.Count) { return 'unknown' }
      return 'absent'
    }
    if (((Get-Date) - (Get-Item -LiteralPath $file).LastWriteTime).TotalMinutes -gt 20) { return 'stale' }
    if ($children.ParentProcessId -contains $owner) { return 'alive' }
    return 'unknown'
  } catch { return 'unknown' }
}
$workerState = Worker
$requested = @()
if ($env:RECOVER_START) { $requested = @(ConvertFrom-Json -InputObject $env:RECOVER_START | ForEach-Object { $_ }) }
$rows = @(foreach ($task in (Get-ScheduledTask)) {
  $name = if ($task.TaskPath -eq '\') { $task.TaskName } else { $task.TaskPath + $task.TaskName }
  if ($name -notin @($runner,$order,'OrgiastFleetAgent')) { continue }
  if ($requested.Count -and $name -notin $requested) { continue }
  $state = if ($task.Settings.Enabled -eq $false) { 'Disabled' } else { [string]$task.State }
  $last = $null
  $interval = $null
  $started = $false
  $errorFlag = $false
  try {
    $info = Get-ScheduledTaskInfo -InputObject $task
    if ($info.LastRunTime.Year -gt 2000) { $last = $info.LastRunTime.ToUniversalTime().ToString('o') }
    $periods = @(foreach ($t in $task.Triggers) {
      if ($t.Enabled -eq $false) { continue }
      if ($t.Repetition.Interval) { [Xml.XmlConvert]::ToTimeSpan($t.Repetition.Interval).TotalSeconds }
      elseif ($t.DaysInterval) { 86400 * $t.DaysInterval }
      elseif ($t.WeeksInterval) { 604800 * $t.WeeksInterval }
    })
    $interval = ($periods | Measure-Object -Minimum).Minimum
    $old = $last -and $interval -gt 0 -and ((Get-Date) - $info.LastRunTime).TotalSeconds -gt (3 * $interval)
    if ($requested.Count -and $state -eq 'Ready' -and ($old -or ($name -eq $runner -and $workerState -eq 'absent')) -and
        [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt [long]$env:RECOVER_END) {
      Start-ScheduledTask -InputObject $task
      $started = $true
    }
  } catch { $errorFlag = $true }
  [pscustomobject]@{name=$name;state=$state;last=$last;interval=$interval;started=$started;error=$errorFlag}
})
$session = (Get-Process -Id $PID).SessionId
$running = @(Get-Process | Where-Object { $_.SessionId -eq $session } | ForEach-Object { $_.ProcessName })
[pscustomobject]@{tasks=$rows;worker=$workerState;running=$running} | ConvertTo-Json -Depth 4 -Compress
`;

// 制限時間後は結果の待機を打ち切る。診断対象や子プロセスを強制終了しない。
function command(file, args, { env, signal }) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const release = () => { child.stdout.destroy(); child.unref(); };
    signal.addEventListener('abort', release, { once: true });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', chunk => {
      if (stdout.length < 1024 * 1024) stdout += chunk;
    });
    child.on('error', reject);
    child.on('close', code => {
      signal.removeEventListener('abort', release);
      if (code === 0 || (file === process.execPath && args[0]?.endsWith('claude-login-renew.mjs') && code === 10 && stdout) || (file === 'claude' && code === 1 && stdout)) resolve(stdout);
      else reject(Error());
    });
  });
}

export function pcNumber(env = process.env) {
  const host = env.COMPUTERNAME || os.hostname();
  const value = host.match(/^\d{3}/)?.[0] || resolvePcNumber({ env, hostname: host }) || host;
  return /^kim-?pc$/i.test(value) ? '000' : /^\d{3}$/.test(value) ? value : '';
}

export async function recover({
  home = os.homedir(), env = process.env, platform = process.platform, pc = pcNumber(env),
  run = command, diagnoseOnly = false, now = Date.now(), budgetMs = 57_000,
  disk = fs.statfsSync, boot = false, allowReboot = false, stalledMinutes, extend = () => {},
  apps = ensureApps, remoteApi, remoteStart, remoteSessionFiles, remotePollMs, remoteWaitMs, remoteSleep, remoteProcesses,
} = {}) {
  const began=Date.now();
  let end = began + Math.min(budgetMs, 57_000);
  const safeEnv = Object.fromEntries(Object.entries(env).filter(([k]) =>
    /^(path|systemroot|windir|pathext|temp|tmp|home|userprofile|localappdata|appdata|programfiles|programfiles\(x86\)|programdata|computername|username|userdomain|comspec)$/i.test(k)));
  Object.assign(safeEnv, { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' });
  async function call(file, args, limit, extra = {}) {
    const timeout = Math.min(limit, end - Date.now());
    if (timeout <= 0) throw Error();
    if (extra.RECOVER_APPS) extra.APP_END = String(Date.now() + timeout);
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        new Promise((_, reject) => {
          timer = setTimeout(() => { controller.abort(); reject(Error()); }, timeout);
        }),
        run(file, args, { env: { ...safeEnv, ...extra }, timeout, signal: controller.signal }),
      ]);
    } finally { clearTimeout(timer); }
  }
  const ladder = ['diagnosis','login','tasks','remote','apps','reboot'].map(name =>
    ({ name, tried:false, result:'skipped', seconds:0 }));
  let started = Date.now();
  function finish(index, result, tried = true) {
    Object.assign(ladder[index], { tried, result, seconds:(Date.now() - started) / 1000 });
    started = Date.now();
  }
  let renewNeeded = false, workerState, running, repairTasks, appResults = [], rebootResult;
  const checks = [], issues = new Set();
  function add(name, detail, issue, action = null) {
    if (issue) issues.add(issue);
    checks.push({ name, ok: !issue, detail, action });
  }
  const { waiting, until, detail } = usage(home, now);
  add('使用量', detail, waiting && 'usage-wait');
  try {
    const auth = JSON.parse(await call('claude', ['auth', 'status', '--json'], 10_000));
    if (typeof auth.loggedIn !== 'boolean') throw Error();
    const expiry = expiryMs(auth);
    const known = Number.isFinite(new Date(expiry).getTime());
    const expired = known && expiry <= now;
    const warn = known && !expired && expiry - now < 72 * 3600_000;
    renewNeeded = !auth.loggedIn || expired || warn;
    add('ログイン', (auth.loggedIn ? 'ログイン済み' : '未ログイン') + ' 期限 ' +
      (known ? iso(expiry) : 'unknown') + (warn ? ' warn（72時間未満）' : ''),
      !auth.loggedIn || expired ? 'needs-login' : warn && 'needs-human');
  } catch { add('ログイン', '確認失敗', 'failed'); }
  try {
    const repo = env.ORGIAST_NIGHTLY_REPO || path.join(home, '.claude/nightly-repo');
    const counts = await call('git', ['-C', repo, 'rev-list', '--left-right', '--count', 'HEAD...origin/main'], 8000);
    const [, ahead, behind] = counts.trim().match(/^(\d+)\s+(\d+)$/);
    add('ルール同期', 'ローカルの origin/main に対し先行 ' + ahead + '、遅れ ' + behind, (+ahead || +behind) && 'needs-human');
  } catch { add('ルール同期', '比較失敗', 'failed'); }
  try {
    const { bavail, bsize } = disk(home);
    const free = bavail * bsize / 2 ** 30;
    add('空き容量', free.toFixed(2) + ' GiB' + (free < 2 ? ' warn' : ''), free < 2 && 'needs-human');
  } catch { add('空き容量', '確認失敗', 'failed'); }

  let diskQuery;
  if (platform === 'win32') {
    const script = String.raw`
$ErrorActionPreference='Stop'
try {
  $events=Get-WinEvent -FilterHashtable @{LogName='System'; Id=7,51,153; StartTime=(Get-Date).AddHours(-24)} -MaxEvents 200
} catch {
  if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { throw }
  $events=@()
}
$rows=@($events | Group-Object Id,ProviderName | ForEach-Object {
  $last=$_.Group[0]
  $device=if ($last.Message -match '\\Device\\[\w.-]+(?:\\[\w-]+)*') { $Matches[0] }
  [pscustomobject]@{Id=$last.Id; ProviderName=$last.ProviderName; Count=$_.Count; Latest=$last.TimeCreated.ToUniversalTime().ToString('o'); Device=$device}
})
ConvertTo-Json -InputObject $rows -Compress`;
    const check = { name:'ディスクの警告', ok:true, detail:'確認失敗', action:null };
    checks.push(check);
    diskQuery = call('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 8000, {})
      .then(raw => {
        const rows = JSON.parse(raw);
        const parts = rows.map(e => 'Id' + e.Id + ' ×' + e.Count + '（' +
          [e.Latest, e.Device, e.ProviderName].filter(Boolean).join('・') + '）');
        check.ok = !parts.length;
        check.detail = check.ok ? '直近24時間 0件' : '直近24時間 ' + parts.join(' ') +
          ' R-1686: 交換を待たず、この部品を使う物（ページファイル・キャッシュ・検索の索引・ウイルス対策のスキャン・同期・自動タスク・AIの作業フォルダ）を洗い出し、元に戻せる方法で切り離して、前後の応答時間を測る';
      }).catch(() => {});
  }

  if (platform !== 'win32') add('タスク・作業役', 'skipped');
  else if (!/^\d{3}$/.test(pc)) add('PC番号', 'unknown', 'needs-human');
  else {
    const runner = 'OrgiastTelegramDeskRunner' + (pc === '000' ? '' : pc);
    const order = 'OrgiastOrderPoll' + pc;
    const required = [runner, order, 'OrgiastFleetAgent'];
    const query = async names => JSON.parse(await call('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', scheduler], 18_000,
      { RECOVER_RUNNER: runner, RECOVER_ORDER: order, RECOVER_START: names ? JSON.stringify(names) : '',
        RECOVER_END: String(Math.min(end, Date.now() + 17_000)) }));
    try {
      const diagnosis = await query();
      const { tasks, worker } = diagnosis;
      running = diagnosis.running;
      workerState = worker;
      const missing = worker === 'absent';
      const plans = new Map();
      for (const name of required) {
        if (!tasks.some(t => t.name === name)) add(name, '未登録', 'needs-human');
      }
      for (const t of tasks) {
        if (!required.includes(t.name)) continue;
        const last = Date.parse(t.last);
        const known = Number.isFinite(last) && t.interval > 0;
        const stale = known && now - last > 3000 * t.interval;
        const state = ['Ready', 'Running', 'Disabled', 'Queued'].includes(t.state) ? t.state : 'unknown';
        const name = t.name;
        const info = state + ' 最終 ' + (Number.isFinite(last) ? iso(last) : 'unknown') +
          ' 間隔 ' + (t.interval > 0 ? Number(t.interval) + '秒' : 'unknown') +
          ' 3倍超 ' + (known ? stale ? 'あり' : 'なし' : 'unknown');
        if (state === 'Disabled' || state === 'unknown') add(name, info, 'needs-human');
        else if (t.error) add(name, info + ' 取得失敗', 'failed');
        else if (state === 'Ready' && (stale || (t.name === runner && missing))) {
          if (diagnoseOnly) add(name, info + ' 起動が必要', 'needs-human');
          else plans.set(t.name, { name, info });
        } else add(name, info);
      }
      const starting = plans.has(runner);
      add('作業役', ({ alive: '稼働中', absent: '不在', stale: 'ロック更新が20分超停止' })[worker] ?? 'unknown',
        worker !== 'alive' && !starting && 'needs-human');
      if (plans.size) repairTasks = async () => {
        const result = await query([...plans.keys()]).catch(() => ({ tasks: [] }));
        for (const [key, { name, info }] of plans) {
          const row = result.tasks.find(t => t.name === key);
          if (row?.started) {
            issues.add('fixed');
            add(name, info, null, 'Start-ScheduledTask で1回起動');
          } else add(name, info + ' 起動できず', row?.state === 'Disabled' ? 'needs-human' : 'failed');
        }
      };
    } catch { add('タスク', '取得または起動に失敗', 'failed'); }
  }
  finish(0, issues.size || repairTasks ? 'issues' : 'healthy');
  const active = !diagnoseOnly && platform === 'win32';
  const snapshot = { at: iso(now), pc, ladder, checks, until };
  if (active && renewNeeded) {
    end = Math.min(began+145000,end+90000);
    extend();
    let renewed;
    try {
      const script = fileURLToPath(new URL('./claude-login-renew.mjs', import.meta.url));
      renewed = JSON.parse(await call(process.execPath, [script], 92000));
    } catch { renewed = { screen:'unknown' }; }
    const fixed = renewed?.state === 'fixed' && Date.parse(renewed.loginExpiresAt) > now;
    snapshot.login = { screen: renewed?.screen || 'unknown', ...(fixed ? { loginExpiresAt:renewed.loginExpiresAt } : {}) };
    const attempted = renewed?.state === 'needs-login' && renewed.screen !== 'config';
    finish(1, fixed ? 'fixed' : attempted ? 'failed' : 'unavailable', fixed || attempted);
    if (fixed) {
      issues.delete('needs-login');
      issues.add('fixed');
      add('ログイン更新', '期限 ' + renewed.loginExpiresAt, null, '更新');
      if (!boot) {
        await diskQuery;
        return { ...snapshot, state:'fixed', summary:summaries.fixed };
      }
      if (!checks.some(c => !c.ok && c.name !== 'ログイン' && c.name !== '使用量' && c.name !== 'ディスクの警告')) issues.delete('needs-human');
    } else if (renewed?.state === 'needs-login') add('ログイン更新', '本人かグロボの操作が要る', 'needs-login');
  }
  if (active && repairTasks) {
    const count = checks.length;
    try { await repairTasks(); } catch { add('タスク', '起動失敗', 'failed'); }
    finish(2, checks.slice(count).every(c => c.action) ? 'fixed' : 'failed');
  }
  let remoteFixed=false;
  if (pc==='000' && platform==='win32') {
    try {
      const remoteEnd=Math.min(began+145000,Date.now()+80000);
      if (active && remoteEnd>end && fs.existsSync(pendingPath(home))) {
        end=remoteEnd;
        if (!renewNeeded) extend();
      }
      // 再接続する会話は Remote Control の通信が要るため、診断用の通信抑止を外して起動する。
      const { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: _quiet, ...remoteEnv } = safeEnv;
      const {count,fixed,launched,busy,running,unknown} = await reconnect({home,now,end,env:remoteEnv,diagnoseOnly,
        clock:()=>now+(Date.now()-began),
        api:remoteApi,start:remoteStart,files:remoteSessionFiles,
        pollMs:remotePollMs,waitMs:remoteWaitMs,sleep:remoteSleep,processes:remoteProcesses});
      const failed = fixed!=null && fixed+launched+running<count;
      const result = !count ? 'no-action' : failed ? 'failed' : diagnoseOnly || running || unknown ? 'needs-human'
        : fixed===count ? 'fixed' : 'started';
      const note = running ? '（うち作業中のプロセスあり '+running+'件のため起動せず）' :
        unknown ? '（うちプロセスの有無が不明 '+unknown+'件のため起動せず）' :
        launched ? '（うち再接続を起動して接続確認待ち '+launched+'件。見張りが5分ごとに確認）' : '';
      remoteFixed=Boolean(fixed);
      if (result==='fixed') issues.add('fixed');
      add('Remote Control', busy ? '再接続を実行中' : 'Remote Control 切断 '+count+'件'+note,
        ['failed','needs-human'].includes(result) ? result : null,
        launched ? '再接続を起動 '+launched+'件' : fixed==null ? null : '再接続確認 '+fixed+'件');
      finish(3,result,!diagnoseOnly);
    } catch { add('Remote Control','確認失敗','failed'); finish(3,'failed'); }
  } else add('Remote Control','skipped');
  const taskFixed = ladder[2].result === 'fixed';
  if (active && (boot || (workerState && !taskFixed)) && Date.now() < end) {
    try { appResults = await apps(call, boot, running); }
    catch { add('アプリ', '確認失敗', 'failed'); }
    snapshot.apps = appResults;
    const unknown = !appResults.length || appResults.some(a => a.status === '未確認');
    if (boot && unknown) add('アプリ', '未確認', 'needs-human');
    const failed = appResults.some(a => a.status === '起動失敗');
    const launched = appResults.some(a => a.status === '起動');
    if (failed) add('アプリ', '起動失敗', 'failed');
    if (launched) issues.add('fixed');
    finish(4, unknown ? 'unavailable' : failed ? 'failed' : launched ? 'fixed' : 'no-action', failed || launched);
  }
  const stalled = workerState === 'absent' && ladder[2].result === 'failed';
  let validHistory = true, previous;
  try {
    previous = history(home, 'last');
    if (previous && (!Object.hasOwn(codes, previous.state) || !Array.isArray(previous.checks))) throw Error();
  } catch { validHistory = false; }
  const first = Date.parse(previous?.stalledSince);
  if (stalled) snapshot.stalledSince = iso(previous?.pc === pc && first <= now ? first : now);
  // 再起動の判断は従来どおりログイン・タスク・アプリの3段に限定する（旧履歴も互換）。
  const rebootSteps = steps => steps.filter(step=>step?.name!=='remote');
  const rebootLadder = rebootSteps(ladder);
  const historyRow = previous?.failedAttempt ?? previous;
  const prior = Array.isArray(historyRow?.ladder) ? {...historyRow,ladder:rebootSteps(historyRow.ladder)} : historyRow;
  const age = now - Date.parse(prior?.at);
  const recent = previous?.pc === pc && age >= 0 && age <= 3600000 && first <= Date.parse(prior?.at) &&
    Array.isArray(prior.ladder) && ['login','tasks','apps'].every((name,i) => {
      const step = prior.ladder[i+1];
      return step?.name === name && step.tried === true && step.result === 'failed';
    });
  // 一部でも復旧した場合の再起動抑止は、確認待ちの報告分類と切り離して維持する。
  const anyFixed=remoteFixed || issues.has('fixed');
  if (stalled && recent && !anyFixed && !rebootLadder.slice(1,4).every(s => s.result === 'failed')) {
    snapshot.failedAttempt = { at:prior.at, ladder:prior.ladder.slice(0,4) };
  }
  if (active && !boot && allowReboot && !anyFixed) {
    const minutes = stalledMinutes ?? (now - Date.parse(snapshot.stalledSince)) / 60000;
    rebootResult = await reboot({ call, home, pc, now, minutes, ladder:rebootLadder, stalled, worker:workerState,
      validHistory, recent: recent ? prior : null });
    snapshot.reboot = rebootResult;
    finish(5, rebootResult.result);
  }
  if (rebootResult?.result === 'failed') issues.add('failed');
  const state = platform !== 'win32' ? 'skipped' :
    ['needs-login', 'needs-human', 'failed', 'usage-wait', 'fixed'].find(s => issues.has(s)) || 'healthy';
  await diskQuery;
  return { ...snapshot, state, summary: summaries[state] };
}

export function output(result, json) {
  const line = json ? JSON.stringify(result) : [result.summary, ...result.checks.map(c =>
    [c.name, c.detail, c.action].filter(Boolean).join(' ')), ...(result.reboot?.missing || []), result.reboot?.cancel].filter(Boolean).join('\n');
  return redactAll(line).replace(/[\w.+%-]+@[\w.-]+/g, '[REDACTED]');
}

export function record(result, home, date = new Date()) {
  const day = date.toLocaleDateString('sv-SE');
  const state = path.join(home, '.claude/state/claude-code-recover');
  const logs = path.join(home, '.claude/logs');
  const line = output(result, true) + '\n';
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(logs, { recursive: true });
  fs.writeFileSync(path.join(state, 'last.json'), line);
  fs.appendFileSync(path.join(logs, 'claude-code-recover-' + day + '.log'), line);
}

if (isEntry(import.meta.url)) {
  const json = process.argv.includes('--json');
  const fail = () => ({ state: 'failed', summary: summaries.failed, until: null, checks: [] });
  const finish = result => {
    try { record(result, os.homedir()); } catch { result.state = 'failed'; result.summary = '記録に失敗しました'; }
    process.stdout.write(output(result, json) + '\n', () => process.exit(codes[result.state]));
  };
  const start = Date.now();
  let watchdog = setTimeout(() => finish(fail()), 59_000);
  const index = process.argv.indexOf('--stalled-minutes');
  const result = await recover({ diagnoseOnly: process.argv.includes('--diagnose-only'),
    allowReboot: process.argv.includes('--allow-reboot'), stalledMinutes: index < 0 ? undefined : Number(process.argv[index+1]),
    extend: () => { clearTimeout(watchdog); watchdog = setTimeout(() => finish(fail()), 149000 - (Date.now() - start)); },
  }).catch(fail);
  clearTimeout(watchdog);
  finish(result);
}
