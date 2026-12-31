import { spawnSync } from 'node:child_process';

// Windows: Win32_Process.Create でジョブオブジェクトの外に起動する。ShowWindow=0 で可視コンソールを出さない。
export function launchDetachedWin(file, args, spawnSyncImpl = spawnSync) {
  const quote = s => (/[\s"]/.test(s) ? `"${String(s).replace(/"/g, '\\"')}"` : String(s));
  const commandLine = [file, ...args].map(quote).join(' ').replace(/'/g, "''");
  const ps = `$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ShowWindow=[uint16]0}; $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine='${commandLine}'; ProcessStartupInformation=$s}; exit [int]$r.ReturnValue`;
  const result = spawnSyncImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, stdio: 'ignore', timeout: 60_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Win32_Process.Create failed: ${result.status}`);
}
