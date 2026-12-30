import { GOAL } from '../src/goal.js';
import { spawn, execFile } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { digest } from '../src/text.js';
import { wantsMax } from './effort.mjs';

// 承認済みの一覧を順不同で固定する。変更時は仕様と試験を照合してから更新する。
const toolDigest = 'd7ab812f5785b8786cc3da67adb4adbacfa8fae8c339a96601c6c5de266bea20';
export function claudeArgs(tools = JSON.parse(readFileSync(new URL('./disallowed-tools.json', import.meta.url), 'utf8'))) {
  if (!Array.isArray(tools) || digest(JSON.stringify(tools.toSorted())) !== toolDigest) {
    throw new Error('禁止する道具の設定が不正です');
  }
  return ['-p', '--permission-mode', 'bypassPermissions', '--no-session-persistence', '--disallowedTools', ...tools];
}

export function withoutDeskKeys(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/^(WORKER_SECRET|RUNNER_SECRET)$/i.test(key)));
}

export function cleanEnvironment(env) {
  const allowed = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'HOME', 'USERPROFILE',
    'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)',
    'PROGRAMDATA', 'PUBLIC', 'SYSTEMDRIVE', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE',
    'USERNAME', 'COMPUTERNAME', 'OS', 'TMP', 'TEMP', 'TMPDIR', 'LANG', 'LC_ALL', 'TZ', 'CLAUDE_CODE_GIT_BASH_PATH']);
  return Object.fromEntries(Object.entries(env).filter(([key]) => allowed.has(key.toUpperCase())));
}

function killTree(child) {
  if (!child.pid || child.exitCode != null || child.signalCode) return;
  if (process.platform === 'win32') {
    const program = join(process.env.SystemRoot, 'System32', 'taskkill.exe');
    execFile(program, ['/PID', String(child.pid), '/T', '/F'], { env: withoutDeskKeys(), windowsHide: true, timeout: 5000 },
      error => { if (error) child.kill('SIGKILL'); });
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
  }
}

export function unavailable(output) {
  if (/not (?:logged|signed) in|please (?:run )?\/?login|authentication (?:failed|required)|authentication_error|oauth token has expired|invalid api key|未ログイン|ログインが必要/i.test(output)) return { pause: 'login' };
  if (!/usage limit|rate[_ -]?limit|(?:hit|reached|exceeded).{0,45}limit|limit reached|out of extra usage|quota exceeded|利用上限|使用上限/i.test(output)) return;
  const iso = output.match(/(?:resets?|retry)(?: at)?\s+(\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d))/i);
  const clock = output.match(/resets?\s+(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\s*\((?:Asia\/Tokyo|JST)\)/i);
  let retryAt = Date.parse(iso?.[1]);
  if (clock && +clock[1] >= 1 && +clock[1] <= 12) {
    const hour = +clock[1] % 12 + (clock[3].toLowerCase() === 'pm' ? 12 : 0);
    const jst = new Date(Date.now() + 9 * 3_600_000);
    retryAt = jst.setUTCHours(hour, Number(clock[2] ?? 0), 0, 0) - 9 * 3_600_000;
    if (retryAt <= Date.now()) retryAt += 86_400_000;
  }
  return { pause: 'quota', retryAt };
}

export function createEngine({ command = process.platform === 'win32' ? 'claude.exe' : 'claude',
  engine = 'claude', disallowedTools, prefixArgs = [], env = process.env } = {}) {
  const baseArgs = [...prefixArgs, ...(engine === 'codex'
    ? ['exec','--skip-git-repo-check','--ephemeral','--ignore-user-config','--sandbox','workspace-write','-']
    : claudeArgs(disallowedTools))];
  const childEnv = cleanEnvironment(env);
  return function execute({ cwd, prompt, signal, effort, timeoutMs = 45 * 60_000 }) {
    signal.throwIfAborted();
    const prefix = GOAL + '\n';
    if (prompt.startsWith(prefix)) prompt = prompt.slice(prefix.length);
    if (engine === 'claude') {
      const marker = '\n## 依頼票\n';
      const index = prompt.lastIndexOf(marker);
      if (effort == null && index >= 0 && wantsMax({ task: prompt.slice(index + marker.length) })) {
        effort = 'max';
      }
      if (effort === 'max') prompt = 'この依頼は最大出力（MAX）指定で起動した。調査と検証を省かない。result.json の note の先頭に「最大出力（MAX）で作業しました」と書く。他のPC・AIへ指示を配る場合は effort: max を明記する。\n' + prompt;
    }
    const args = engine === 'claude' && effort
      ? baseArgs.toSpliced(baseArgs.indexOf('--disallowedTools', prefixArgs.length), 0, '--effort', effort)
      : baseArgs;
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        cwd, env: childEnv, windowsHide: true, shell: false, detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let tail = '', timedOut = false, failed = false;
      for (const pipe of [child.stdout, child.stderr]) {
        pipe.setEncoding('utf8');
        pipe.on('data', data => { tail = (tail + data).slice(-16_384); });
      }
      const stop = () => killTree(child);
      const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
      signal.addEventListener('abort', stop, { once: true });
      child.on('error', () => { failed = true; });
      child.once('close', code => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        if (signal.aborted) return reject(signal.reason);
        if (failed && !child.pid) return reject(Object.assign(new Error('起動失敗'), { launchFailed:true }));
        if (timedOut) return reject(Object.assign(new Error('起動失敗または時間切れ'), { code: 'TIMEOUT', tail }));
        if (failed) return reject(new Error('起動失敗または時間切れ'));
        resolve({ code, tail });
      });
      child.stdin.on('error', () => {}); // 起動直後の終了で発生する EPIPE は close で処理する。
      child.stdin.end(prefix + prompt, 'utf8');
    });
  };
}
