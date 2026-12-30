import fs from 'node:fs';
import path from 'node:path';

// Windows ネイティブの `codex` は npm が置く .cmd/.ps1 のシムで、shell を挟まない子プロセス
// 起動では解決できず ENOENT になる(2026-10-12 実測: シム名をそのまま渡すと起動に失敗し、
// WSL 不在時は常にフォールバックへ落ちていた)。シムが最終的に呼ぶ JS 実体を直接 node で
// 起動すれば shell を1層も挟まずに済む(§1.17 の「シェルを通さない」方針とも一致)。
export function resolveNativeCodex({ platform = process.platform, env = process.env, existsImpl = fs.existsSync } = {}) {
  if (platform !== 'win32') return { command: 'codex', prefixArgs: [] };
  const candidates = [
    env.APPDATA ? path.join(env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js') : '',
    env.ProgramFiles ? path.join(env.ProgramFiles, 'nodejs', 'node_modules', '@openai', 'codex', 'bin', 'codex.js') : '',
  ];
  for (const candidate of candidates) {
    try { if (candidate && existsImpl(candidate)) return { command: process.execPath, prefixArgs: [candidate] }; } catch { /* 次候補へ */ }
  }
  // 実体が見つからないときはシム名で起動を試す(非 win32 と同じ形)。失敗すれば available=false で弾かれる。
  return { command: 'codex', prefixArgs: [] };
}
