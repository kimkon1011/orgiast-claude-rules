import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { settings } from '../claude-login-renew.mjs';

const appScript = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$session = (Get-Process -Id $PID).SessionId
function Running($app) {
  return @(Get-Process | Where-Object { $_.SessionId -eq $session -and $app.processes -contains $_.ProcessName }).Count -gt 0
}
function EnsureApp($app) {
  if (Running $app) { return 'running' }
  $exe = $null
  if ($app.package) {
    $pkg = Get-AppxPackage -Name $app.package | Select-Object -First 1
    if (!$pkg) { return 'unavailable' }
    $entry = (Get-AppxPackageManifest -Package $pkg).Package.Applications.Application | Where-Object { $_.Executable -match 'Muse\.Root\.exe$' } | Select-Object -First 1
    if (!$entry.Id) { return 'failed' }
    $target = 'shell:AppsFolder\' + $pkg.PackageFamilyName + '!' + $entry.Id
  } else {
    $paths = @()
    if ($app.run) {
      $run = Get-ItemPropertyValue -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name $app.run -ErrorAction SilentlyContinue
      if ($run -match '^\s*"?([^"]+?\.exe)"?(?:\s|$)') { $paths += $Matches[1] }
    }
    foreach ($p in ($paths + @($app.paths))) {
      if (!$p) { continue }
      $candidate = [Environment]::ExpandEnvironmentVariables($p)
      if ((Test-Path -LiteralPath $candidate -PathType Leaf) -and $app.processes -contains [IO.Path]::GetFileNameWithoutExtension($candidate)) { $exe = $candidate; break }
    }
    if (!$exe) { return 'unavailable' }
  }
  if (Running $app) { return 'running' }
  if ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$env:APP_END) { return 'unknown' }
  if ($exe) { Start-Process -FilePath $exe }
  else { Start-Process -FilePath (Join-Path $env:windir 'explorer.exe') -ArgumentList $target }
  for ($i=0; $i -lt 8; $i++) {
    Start-Sleep -Milliseconds 250
    if (Running $app) { return 'started' }
  }
  return 'failed'
}
$rows = @(foreach ($app in (ConvertFrom-Json -InputObject $env:RECOVER_APPS)) {
  try { $status = EnsureApp $app } catch { $status = 'failed' }
  [pscustomobject]@{name=$app.name;status=$status}
})
ConvertTo-Json -InputObject $rows -Compress
`;

export async function ensureApps(call, boot, running = []) {
  const apps = settings()?.apps?.filter(a => boot || !a.bootOnly);
  if (!apps?.length || apps.some(a => !a.name || !Array.isArray(a.processes) || !a.processes.length)) return [];
  const live = new Set(running.map(name => name.toLowerCase()));
  const missing = apps.filter(a => !a.processes.some(name => live.has(name.toLowerCase())));
  const rows = missing.length ? JSON.parse(await call('powershell.exe', ['-NoProfile','-NonInteractive','-Command',appScript],
    16000, { RECOVER_APPS: JSON.stringify(missing) })) : [];
  if (!Array.isArray(rows)) return [];
  return apps.map(app => {
    const { name } = app;
    const status = missing.includes(app) ? rows.find(row => row.name === name)?.status : 'running';
    return { name, status: ({ running:'稼働中', started:'起動', unavailable:'対象外', failed:'起動失敗' })[status] || '未確認',
      ...(name === 'Grok Bot' || name === 'Muse' ? { signIn: '未確認' } : {}) };
  });
}

const safety = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Idle {
  [StructLayout(LayoutKind.Sequential)] struct Info { public uint size, time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Info info);
  public static double Minutes() {
    Info i = new Info { size = 8 };
    if (!GetLastInputInfo(ref i)) throw new InvalidOperationException();
    return unchecked((uint)Environment.TickCount - i.time) / 60000.0;
  }
}
'@
$boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
$win = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$auto = (Get-ItemProperty -LiteralPath $win).AutoAdminLogon -eq '1'
$policy = (Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System').DisableAutomaticRestartSignOn
$user = "$win\UserARSO\$sid"
$opt = if (Test-Path -LiteralPath $user) { (Get-ItemProperty -LiteralPath $user).OptOut }
$procs = @(Get-CimInstance Win32_Process -Property Name,CommandLine)
$codex = @($procs | Where-Object { $_.Name -match '^codex(?:-.*)?\.exe$' -or ($_.Name -eq 'node.exe' -and $_.CommandLine -match '[\\/]codex(?:\.js|\.mjs|\.cmd)?(?:["\s]|$)') })
$workers = @($procs | Where-Object { $_.Name -eq 'node.exe' -and (!$_.CommandLine -or $_.CommandLine -match 'runner[\\/]run\.mjs') })
[pscustomobject]@{idle=[Idle]::Minutes();uptime=((Get-Date)-$boot).TotalMinutes;workerBusy=($workers.Count -gt 0);codexBusy=($codex.Count -gt 0);signIn=($auto -or ($policy -ne 1 -and $opt -ne 1))} | ConvertTo-Json -Compress
`;

export const stateDir = home => path.join(home, '.claude/state/claude-code-recover');
export function history(home, name) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(stateDir(home), name + '.json'), 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
    return data;
  } catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
}

export async function inbox(call, home, source, key, text) {
  const body = path.join(stateDir(home), source + '.txt');
  fs.writeFileSync(body, text);
  await call(process.execPath, [fileURLToPath(new URL('../kim-inbox.mjs', import.meta.url)),
    '--add','info','--source',source,'--dedupe-key',key,'--body-file',body], 12000);
}

export async function reboot({ call, home, pc, now, minutes, ladder, stalled, worker, validHistory, recent }) {
  const missing = [];
  let facts = {};
  try { facts = JSON.parse(await call('powershell.exe', ['-NoProfile','-NonInteractive','-Command',safety], 8000)) || {}; }
  catch { missing.push('安全確認失敗'); }
  if (!validHistory) missing.push('記録破損');
  try {
    for (const time of [now, now - 86400000]) {
      const day = new Date(time).toISOString().slice(0,10);
      const reservation = history(home, 'reboot-' + day);
      if (!reservation) continue;
      if (!Number.isFinite(Date.parse(reservation.at)) || reservation.status !== 'pending') throw Error();
      if (now - Date.parse(reservation.at) < 86400000) missing.push('24時間以内の予約記録');
    }
    const previous = history(home, 'reboot-pending');
    if (previous) {
      const time = Date.parse(previous.at);
      if (!Number.isFinite(time) || !['pending','done','failed'].includes(previous.status)) throw Error();
      if (now - time < 86400000) missing.push('再起動記録24時間以内');
      if (previous.status === 'pending') missing.push('前回の点検未完了');
    }
  } catch { missing.push('再起動記録破損'); }
  if (ladder.some(s => s.result === 'unavailable')) missing.push('復旧手段の確認失敗');
  if (!recent && !ladder.slice(1,4).every(s => s.tried && s.result === 'failed')) missing.push('段2〜4の失敗未確認');
  if (!stalled) missing.push('ログイン・使用量以外の停止未確認');
  if (!Number.isFinite(minutes) || minutes < 30) missing.push('停止30分未満または不明');
  if (!Number.isFinite(facts.idle) || facts.idle < 30) missing.push('無操作30分未確認');
  if (!Number.isFinite(facts.uptime) || facts.uptime < 1440) missing.push('OS起動後24時間未満または不明');
  if (worker !== 'absent' || facts.workerBusy !== false) missing.push('作業役の停止未確認');
  if (facts.codexBusy !== false) missing.push('Codex実行中または不明');
  if (facts.signIn !== true) missing.push('自動サインイン見込みなし');
  if (missing.length) return { result: 'blocked', missing };
  const reason = '作業役の停止が継続';
  const at = new Date(now).toISOString();
  const pending = { at, pc, reason, ladder: ladder.slice(0,4), status: 'pending',
    ...(recent ? { previousAttempt: { at:recent.at, steps:recent.ladder.slice(1,4).map(s=>s.name) } } : {}) };
  const file = path.join(stateDir(home), 'reboot-pending.json');
  let reserved = false;
  try {
    fs.mkdirSync(stateDir(home), { recursive: true });
    // Retain the exclusive daily reservation, even if scheduling fails.
    fs.writeFileSync(path.join(stateDir(home), 'reboot-' + at.slice(0,10) + '.json'), JSON.stringify(pending), { flag:'wx', flush:true });
    reserved = true;
    fs.writeFileSync(file, JSON.stringify(pending), { flush:true });
    await inbox(call, home, 'claude-code-recover', 'reboot-' + pc + at, pc + ' ' + reason + '。120秒後に再起動予定。shutdown /a で取り消せます。');
    await call('shutdown.exe', ['/g','/t','120','/c',reason], 4000);
    return { result:'scheduled', cancel:'120秒以内に shutdown /a' };
  } catch {
    if (reserved) {
      try { fs.writeFileSync(file, JSON.stringify({ ...pending, status:'failed' })); } catch {}
    }
    return { result:'failed', missing:['記録・予告・再起動予約のいずれかに失敗'] };
  }
}
