import { GOAL } from '../src/goal.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createEngine, cleanEnvironment, unavailable } from './engine.mjs';

const minute = 60_000;
export function canSwitch(reason, dueAt, now) {
  if (reason.pause === 'login' || reason.pause === 'launch') return true;
  if (reason.pause !== 'quota') return false;
  const delay = reason.retryAt - now;
  const remaining = Date.parse(dueAt) - now;
  if (!Number.isFinite(delay)) return true;
  return delay > 30 * minute && !(remaining >= 24 * 60 * minute && delay < remaining * 0.8);
}

export function configuredEngines(env = process.env) {
  const order = (env.RUNNER_ENGINES ?? 'claude').split(',').map(s => s.trim());
  if (!['claude','claude,codex','codex'].includes(order.join(','))) throw Error('作業役の順序が不正です');
  const command = env.RUNNER_EXECUTABLE || (process.platform === 'win32' ? 'claude.exe' : 'claude');
  const engines = {};
  if (order.includes('claude')) {
    engines.claude = createEngine({ command, env });
    engines.status = async signal => {
      const { stdout } = await promisify(execFile)(command, ['auth','status','--json'],
        { env:cleanEnvironment(env), windowsHide:true, timeout:10_000, signal, maxBuffer:64_000 })
        .catch(e => { if (e.code === 1 && e.stdout) return e; throw e; });
      const { loggedIn, loginExpiresAt } = JSON.parse(stdout);
      return { loggedIn, loginExpiresAt };
    };
  }
  if (order.includes('codex')) {
    const prefixArgs = JSON.parse(env.RUNNER_CODEX_PREFIX_ARGS ?? '[]');
    if (!Array.isArray(prefixArgs) || !prefixArgs.every(s => typeof s === 'string')) throw Error('前置き引数が不正です');
    engines.codex = createEngine({ command:env.RUNNER_CODEX_EXECUTABLE || (process.platform === 'win32' ? 'codex.exe' : 'codex'),
      engine:'codex', prefixArgs, env });
  }
  return engines;
}

export function createRouting({ claude, codex, status }, now, call, pc, claudeBlocked = () => false) {
  let login = { loggedIn:!status,expiresAt:null };
  let blocked, checkAt = 0, notified;
  async function check(signal, journal) {
    if (!status || now() < checkAt) return;
    checkAt = now() + 10 * minute;
    let auth;
    // 確認そのものに失敗したとき（起動直後の時間切れなど）は10分待たず、30秒後に確かめ直す。
    try { auth = await status(signal); } catch { checkAt = now() + minute / 2; return; }
    if (auth.loggedIn === false) blocked = { pause:'login', retryAt:blocked?.retryAt };
    if (auth.loggedIn === true) {
      if (blocked?.retryAt > now()) blocked = { pause:'quota', retryAt:blocked.retryAt };
      else blocked = undefined;
    }
    const day = new Date(now() + 9 * 3600_000).toISOString().slice(0,10);

    const value = auth.loginExpiresAt;
    const expiresAt = typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(value);
    login = { loggedIn:auth.loggedIn === true,expiresAt:Number.isSafeInteger(expiresAt) ? expiresAt : null };
    if (day === notified || journal.noticeDay() === day) return;
    if (!(expiresAt > now() && expiresAt - now() <= 72 * 60 * minute)) return;
    try {
      if (await call('loginNotice', { expiresAt,pc }, AbortSignal.any([signal, AbortSignal.timeout(10_000)]))) {
        notified = day;
        journal.notified(day);
      }
    } catch { /* 通知障害で依頼を止めず、次回に再試行する。 */ }
  }

  function forJob(row, send, hasOutput, launch = () => {}) {
    function invokeClaude(args) {
      launch('claude');
      return claude(args);
    }
    let switched = false;
    async function alternate(args) {
      if (!switched && !row?.incidentId) await send('alternate');
      switched = true;
      launch('codex', true);
      return codex(args);
    }
    return async args => {
      if (!args.prompt.startsWith(GOAL + '\n')) args = { ...args, prompt: GOAL + '\n' + args.prompt };
      if (!claude) { launch('codex'); return codex(args); }
      if (switched || codex && claudeBlocked()) return alternate(args);
      if (blocked?.pause === 'quota' && blocked.retryAt <= now()) blocked = undefined;
      if (blocked && codex) return canSwitch(blocked,row?.dueAt,now()) ? alternate(args) : blocked;
      let run;
      try { run = await invokeClaude(args); }
      catch (first) {
        if (!first.launchFailed || !codex) throw first;
        try { run = await invokeClaude(args); }
        catch (second) {
          if (!second.launchFailed) throw second;
          blocked = { pause:'launch' };
          return alternate(args);
        }
      }
      if (!codex || await hasOutput(args.cwd)) return run;
      const reason = run.pause ? run : unavailable(run.tail ?? '');
      if (!reason || !['quota','login'].includes(reason.pause)) return run;
      blocked = reason;
      return canSwitch(reason,row?.dueAt,now()) ? alternate(args) : reason;
    };
  }
  return { check, forJob, login:() => login };
}
