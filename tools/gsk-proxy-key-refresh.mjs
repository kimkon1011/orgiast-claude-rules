import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { upsertEnvValue } from './env-kv.mjs';
import { isEntry } from './is-entry.mjs';

export function extractProxyKey(obj) {
  if (!obj || typeof obj !== 'object') return '';
  for (const [key, value] of Object.entries(obj)) {
    if ((key === 'apiKey' || key === 'api_key') && typeof value === 'string' && value.startsWith('gsk-')) return value;
    const found = extractProxyKey(value);
    if (found) return found;
  }
  return '';
}

function resolveCli(home) {
  const bundled = path.join(home, 'AppData', 'Roaming', 'npm', 'node_modules', '@genspark', 'cli', 'dist', 'index.js');
  if (fs.existsSync(bundled)) return { command: process.execPath, args: [bundled] };
  if (process.platform === 'win32') return { command: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', 'gsk'] };
  return { command: 'gsk', args: [] };
}

function runCliInitOpencode(home, outputFile) {
  const cli = resolveCli(home);
  return new Promise((resolve, reject) => {
    const child = spawn(cli.command, [...cli.args, 'init-opencode', '--out', outputFile], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => reject(new Error(`gsk を起動できませんでした: ${error.message}`)));
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`gsk init-opencode が失敗しました (exit ${code})${stderr.trim() ? ': 詳細は安全のため省略しました' : ''}`));
    });
  });
}

export async function refreshProxyKey({
  home = process.env.ORGIAST_HOME || os.homedir(),
  runInitOpencode = (outputFile) => runCliInitOpencode(home, outputFile),
  envFile = path.join(home, '.claude', 'genspark-proxy.env'),
} = {}) {
  const temporaryFile = path.join(os.tmpdir(), `gsk-opencode-${process.pid}-${randomUUID()}.json`);
  try {
    await runInitOpencode(temporaryFile);
    const config = JSON.parse(await fsp.readFile(temporaryFile, 'utf8'));
    const proxyKey = extractProxyKey(config);
    if (!proxyKey) throw new Error('生成された設定に gsk- で始まる proxy 鍵が見つかりません');
    await fsp.mkdir(path.dirname(envFile), { recursive: true });
    let current = '';
    try { current = await fsp.readFile(envFile, 'utf8'); } catch {}
    const updated = upsertEnvValue(current, 'GSK_PROXY_KEY', proxyKey);
    await fsp.writeFile(envFile, updated.endsWith('\n') ? updated : `${updated}\n`, { encoding: 'utf8', mode: 0o600 });
    return proxyKey.slice(-4);
  } finally {
    await fsp.rm(temporaryFile, { force: true }).catch(() => {});
  }
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

if (isEntry(import.meta.url)) {
  refreshProxyKey().then((suffix) => {
    console.log(`GSK_PROXY_KEY を更新しました（末尾4文字: ${suffix}）`);
  }).catch((error) => {
    console.error(`[ERROR] GSK_PROXY_KEY を更新できませんでした: ${messageOf(error)}`);
    process.exitCode = 1;
  });
}
