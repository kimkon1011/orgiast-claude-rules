// `wsl -l -q` の代替。2026-12-05 実測: この PC では wsl.exe -l -q がハングし、spawnSync の timeout は
// 外側の wsl.exe だけを止めるため、内側の wsl.exe と conhost が毎時積み上がった（172個）。
// ディストリ名は HKCU\...\Lxss の各サブキー(DistributionName)に在るので、wsl.exe を起動せずに読む。
// 戻り値は spawnSync 互換の { status, stdout }。テストで spawnImpl が差し替えられた時は従来どおり spawnImpl を呼ぶ。
import { execFileSync, spawnSync } from 'node:child_process';

export function registryDistros({ platform = process.platform, regQuery = execFileSync } = {}) {
  if (platform !== 'win32') return [];
  let out;
  try {
    out = String(regQuery('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss', '/s', '/v', 'DistributionName'], {
      encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'],
    }));
  } catch (e) {
    // Lxss キーが無い（WSL 未導入）は 0 件。それ以外の失敗は null（呼び出し側は no-wsl 扱い）。
    return e?.status === 1 ? [] : null;
  }
  return out.split(/\r?\n/).map(l => l.match(/DistributionName\s+REG_SZ\s+(.+?)\s*$/)?.[1]).filter(Boolean);
}

export function wslListQuiet(spawnImpl = spawnSync, opts = {}) {
  if (spawnImpl !== spawnSync) return spawnImpl('wsl', ['-l', '-q'], { encoding: 'utf16le', windowsHide: true, timeout: opts.timeout ?? 15000 });
  const names = registryDistros(opts);
  if (names === null) return { status: 1, stdout: '', stderr: 'lxss-registry-unreadable' };
  return { status: 0, stdout: names.join('\n') };
}
