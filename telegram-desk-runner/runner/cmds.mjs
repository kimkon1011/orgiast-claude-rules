import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import { homedir, hostname, release, type } from 'node:os';
import { readPace } from './pace.mjs';
import { limits, runnerVersion, validCommand, redact, tail } from '../src/commands.js';

export const rulesRepo = (env, home = homedir()) => resolve(env.RUNNER_RULES_REPO || join(home,'.claude','nightly-repo'));

// 大きな出力でも子を止めず、末尾と同期診断用の最初の警告を残す。
export function runTool(file, args, { cwd, env, timeout, signal, captureWarnings = false, stdoutOnly = false, start = spawn }) {
  const safe = Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|WORKER_SECRET|RUNNER_SECRET)$/i.test(key)));
  return new Promise((accept,reject) => {
    const child = start(file,args,{ cwd, env:safe, windowsHide:true, shell:false, timeout, signal,
      killSignal:'SIGKILL', stdio:['ignore','pipe','pipe'] });
    let output = '', lines = 0, warnings = '';
    function remember(line) {
      if (line.includes('⚠') && warnings.length < 1000) warnings += line.trimEnd()+'\n';
    }
    const flush = [];
    for (const stream of [child.stdout,child.stderr]) {
      stream.setEncoding('utf8');
      // stdout と stderr を混ぜず、分割された警告も行単位で伏せ字にする。
      let partial = '';
      if (captureWarnings) flush.push(() => remember(partial));
      stream.on('data',chunk => {
        if (stream === child.stdout) lines += chunk.split('\n').length-1;
        if (!stdoutOnly || stream === child.stdout) output = (output+chunk).slice(-65536);
        if (captureWarnings && warnings.length < 1000) {
          const rows = (partial+chunk).split('\n');
          partial = rows.pop().slice(-65536);
          for (const row of rows) remember(row);
        }
      });
    }
    // 孫プロセスが出力先を開いたままでも待ち続けない。
    const timer = setTimeout(() => {
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      reject(Error('制限時間超過'));
    },timeout);
    child.once('error',error => { clearTimeout(timer); reject(error); });
    child.once('close',code => {
      clearTimeout(timer);
      for (const finish of flush) finish();
      accept({ code, lines, output:redact(output,env).trimEnd(), warnings:redact(warnings,env) });
    });
  });
}

async function status({ base, currentCommand, env, repo, files, root, login, paceDir, now, signal, start }) {
  const parts = ['Node '+process.version, '作業役 '+runnerVersion, 'OS '+type()+' '+release(),
    'PC '+(hostname().match(/^\d{3}/)?.[0] ?? '取れず（番号なし）'), '稼働 '+Math.floor(process.uptime())+'秒'];
  parts.push('実行中の用件 '+(currentCommand ? currentCommand.kind+'（開始時刻 '+currentCommand.startedAt+'）' : 'なし'));
  async function item(label,read) {
    try { parts.push(label+' '+await read()); }
    catch (e) { parts.push(label+' 取れず（'+(e.code ?? '取得失敗')+'）'); }
  }
  const git = async (...args) => {
    const result = await runTool('git',args,{ cwd:repo, env, timeout:5000, signal, start });
    if (result.code !== 0) throw Error();
    return result;
  };
  let watchLine='未確認';
  try {
    const record=JSON.parse(await files.readFile(join(base,'state','grobo-watch.json'),'utf8'));
    const age=now()-record.checkedAt;
    if (age>=0 && age<900000) {
      const app=record.apps.grobo;
      if (app.status==='正常') watchLine='正常（サインイン確認、受信未確認）';
      if (app.status==='起動し直した') watchLine=app.status;
      if (app.status==='切れている') {
        const reasons=['ログイン切れ','サインイン未確認','起動回数上限','起動失敗','プロセス確認失敗','起動要求中'];
        watchLine='切れている〔'+(reasons.includes(app.reason)?app.reason:'詳細未確認')+'〕';
      }
    } else watchLine='未確認（記録が古い）';
  } catch {}
  parts.push('グロボ: '+watchLine);
  await item('ブランチ',async () => (await git('rev-parse','--abbrev-ref','HEAD')).output);
  await item('HEAD',async () => (await git('rev-parse','--short','HEAD')).output);
  await item('未コミット',async () => (await git('--no-optional-locks','status','--porcelain')).lines+'件');
  await item('最終コミット',async () => (await git('log','-1','--format=%cI')).output);
  await item('使用量',async () => {
    const p = await readPace(paceDir,now());
    return p.status === 'unknown' ? 'unknown 取れず（有効な記録なし）'
      : p.status+' 5時間 '+p.fiveHourPct+'% 7日 '+p.sevenDayPct+'%';
  });
  await item('ログイン',() => JSON.stringify(login()));
  await item('claude',async () => {
    const exe = env.RUNNER_EXECUTABLE || (process.platform === 'win32' ? 'claude.exe' : 'claude');
    const paths = /[\\/]/.test(exe) ? [exe] : (env.PATH || '').split(delimiter).map(dir => join(dir,exe));
    for (const path of paths) {
      try { if ((await files.stat(path)).isFile()) return 'あり'; }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    return 'なし';
  });
  await item('空き容量',async () => {
    const { bsize,bavail } = await files.statfs(root);
    return (bsize*bavail/2**30).toFixed(1)+' GiB';
  });
  return { ok:true, output:parts.join('\n') };
}

async function logTail({ name, lines = 40 }, { base, repo, files }) {
  const log = 'onboarding-sync.log';
  const paths = {
    runner:[join(base,'telegram-desk-runner','run.log'),join(base,'telegram-desk','run.log')],
    sync:[join(base,log),join(repo,log),join(base,'logs',log)],
    'fleet-agent':[join(base,'fleet-agent.log'),join(base,'logs','fleet-agent.log')],
  }[name];
  for (const path of paths) {
    let fd;
    try {
      fd = await files.open(path,'r');
      const { size } = await fd.stat();
      const buf = Buffer.alloc(Math.min(size,65536));
      const { bytesRead } = await fd.read(buf,0,buf.length,size-buf.length);
      const text = buf.toString('utf8',0,bytesRead).replace(/\r?\n$/,'');
      return { ok:true, output:text.split(/\r?\n/).slice(-lines).join('\n') };
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    finally { await fd?.close(); }
  }
  const locations = { runner:'telegram-desk-runner、telegram-desk', sync:'.claude、ルール置き場、logs', 'fleet-agent':'.claude、logs' };
  return { ok:true, output:'ログが見つかりません（'+locations[name]+'）' };
}

async function poke({ base, files, now, signal }) {
  let fd;
  try {
    fd = await files.open(join(base,'telegram-desk-runner','runner.poke'),'r+');
    signal.throwIfAborted();
    await fd.truncate(0);
    await fd.writeFile(String(now()));
    return { ok:true, output:'合図を書き込みました' };
  } catch (e) {
    if (e.code === 'ENOENT') return { ok:false, error:'このPCは起動役の合図に未対応' };
    throw e;
  } finally { await fd?.close(); }
}

async function recover({ diagnoseOnly }, { repo, base, files, env, signal, start }) {
  const tool = 'tools/claude-code-recover.mjs';
  const candidates = [
    [repo, ''],
    [resolve(import.meta.dirname,'../..'), '作業役と同じ写し'],
    [resolve(base,'../orgiast-claude-rules'), '予備の写し'],
  ];
  let cwd, prefix;
  for (const [dir,label] of candidates) {
    if (!await files.stat(join(dir,tool)).then(s => s.isFile(),() => false)) continue;
    cwd = dir;
    prefix = label ? '復旧ツール: '+label+'\n' : '';
    break;
  }
  if (!cwd) return { ok:false, error:'復旧ツールが見つかりません（ルール置き場が古い可能性）' };
  signal.throwIfAborted();
  const args = [tool,'--json'];
  if (diagnoseOnly === true) args.push('--diagnose-only');
  const { code,output:raw } = await runTool(process.execPath,args,
    { cwd, env, timeout:limits.recover, signal, start, stdoutOnly:true });
  const output = prefix + tail(raw,4000-prefix.length);
  if ([0,10,11,12].includes(code)) return { ok:true, output };
  return { ok:false, output, error:'復旧に失敗しました（終了コード '+(code ?? '中断')+'）' };
}

async function sync(options) {
  const { repo, files, env, signal, start } = options;
  const tool = 'tools/onboarding-sync.mjs';
  if (!await files.stat(join(repo,tool)).then(s => s.isFile(),() => false))
    return { ok:false, error:'同期ツールが見つかりません' };
  signal.throwIfAborted();
  const { code,output,warnings } = await runTool(process.execPath,[tool,'--force'],
    { cwd:repo, env, timeout:limits['sync-now'], signal, start, captureWarnings:true });
  await poke(options);
  let prefix = '終了コード '+(code ?? '中断')+'\n';
  if (code === 1 && warnings) {
    const end = tail(output,4000-prefix.length);
    if (!warnings.trimEnd().split('\n').every(line => end.includes(line))) prefix += Array.from(warnings.trimEnd()).slice(0,1000).join('')+'\n';
  }
  return { ok:code === 0, output:prefix+tail(output,4000-prefix.length),
    error:code === 0 ? undefined : '同期に失敗しました' };
}

export async function execute(kind,args,{ env = process.env, home = homedir(), files = fs, now = Date.now,
  root = process.cwd(), signal, ...rest } = {}) {
  if (!validCommand(kind,args)) return { ok:false, error:typeof kind === 'string' && Object.hasOwn(limits,kind)
    ? '引数が不正です' : '未対応の用件' };
  const deadline = AbortSignal.timeout(limits[kind]);
  const active = signal ? AbortSignal.any([deadline,signal]) : deadline;
  const options = { ...rest, root, env, files, now, repo:rulesRepo(env,home), base:join(home,'.claude'), signal:active };
  async function dispatch() {
    switch (kind) {
      case 'ping': return { ok:true, output:new Date(now()).toISOString()+' 作業役 '+runnerVersion+' Node '+process.version };
      case 'status': return status(options);
      case 'log-tail': return logTail(args,options);
      case 'recover': return recover(args ?? {},options);
      case 'sync-now': return sync(options);
      case 'poke-runner': return poke(options);
    }
  }
  let abort;
  try {
    active.throwIfAborted();
    const cancelled = new Promise((_,reject) => {
      abort = () => reject(active.reason);
      active.addEventListener('abort',abort,{once:true});
    });
    const result = await Promise.race([dispatch(),cancelled]);
    return { ...result, output:tail(redact(result.output,env)) };
  } catch {
    return { ok:false, error:active.aborted ? '制限時間を超えました' : '用件を実行できませんでした' };
  } finally { if (abort) active.removeEventListener('abort',abort); }
}
