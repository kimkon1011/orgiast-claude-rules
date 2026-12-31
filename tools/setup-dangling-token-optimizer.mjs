import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function inspectDanglingTokenOptimizer({ home = os.homedir(), npmRoot, readFile = fs.readFileSync, exists = fs.existsSync, env = process.env, platform = process.platform, execPath = process.execPath } = {}) {
  if (npmRoot === undefined && env.npm_config_prefix) {
    npmRoot = platform === 'win32'
      ? path.join(env.npm_config_prefix, 'node_modules')
      : path.join(env.npm_config_prefix, 'lib', 'node_modules');
  }
  if (npmRoot === undefined && platform === 'win32' && env.APPDATA) {
    const appDataRoot = path.join(env.APPDATA, 'npm', 'node_modules');
    if (exists(appDataRoot)) npmRoot = appDataRoot;
  }
  if (npmRoot === undefined) {
    try {
      let command = 'npm';
      let args = ['root', '-g'];
      if (platform === 'win32') {
        const cli = path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
        if (!exists(cli)) return { status: 'notice', reason: 'npm-root-unavailable' };
        command = execPath;
        args = [cli, ...args];
      }
      npmRoot = execFileSync(command, args, {
        encoding: 'utf8', shell: false, windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'], env,
      }).trim();
      if (!npmRoot) throw new Error('empty npm root');
    } catch { return { status: 'notice', reason: 'npm-root-unavailable' }; }
  }
  if (exists(path.join(npmRoot, '@ooples', 'token-optimizer-mcp', 'package.json'))) {
    return { status: 'ok', reason: 'package-present' };
  }

  const findings = [];
  let unreadable = false;
  for (const relative of ['.codex/config.toml', '.codex/hooks.json', '.claude/settings.json', '.claude.json']) {
    const file = path.join(home, relative);
    if (!exists(file)) continue;
    try {
      const lines = String(readFile(file, 'utf8')).split(/\r?\n/);
      for (const [index, line] of lines.entries()) {
        if (!line.includes('token-optimizer')) continue;
        findings.push({ path: file, line: index + 1, text: line.replace(/(key|token|secret)=\S+/gi, '$1=[REDACTED]').slice(0, 200) });
      }
    } catch { unreadable = true; }
  }
  if (findings.length) return { status: 'ng', findings };
  if (unreadable) return { status: 'notice', reason: 'config-read-failed' };
  return { status: 'ok', reason: 'no-references' };
}
