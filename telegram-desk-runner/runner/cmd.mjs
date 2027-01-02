import { appendFileSync, mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createClient } from './client.mjs';
import { rulesRepo, runTool } from './cmds.mjs';
import { validCommand, redact, tail } from '../src/commands.js';
import { knownPc } from '../src/routing.js';

const usage = `使い方: node runner/cmd.mjs <pc> <ping|status|log-tail|sync-now|poke-runner|recover> [--name runner] [--lines 40] [--wait 秒] [--json] [--no-fallback]
  recover は診断・復旧を実行します。--diagnose-only で診断のみ。待ち時間は既定で recover が215秒、ほかは75秒です。
  node runner/cmd.mjs stalls [--login-soon] [--json] で停止中・未導入のPCを表示します。--login-soon でログイン期限が72時間以内のPCも含めます。`;

async function showStalls(json, loginSoon, env = process.env) {
  try {
    const call = createClient({ endpoint:env.WORKER_URL, secret:env.WORKER_SECRET || env.RUNNER_SECRET });
    const rows = await call('stalls',loginSoon ? {loginSoon:true} : {},AbortSignal.timeout(15000));
    if (!Array.isArray(rows)) throw Error();
    if (json) console.log(JSON.stringify(rows));
    else if (!rows.length) console.log('停止中・未導入のPCはありません');
    else for (const r of rows) {
      const last = r.lastSeenAt == null ? 'なし' : new Date(r.lastSeenAt).toLocaleString('ja-JP',{ timeZone:'Asia/Tokyo' })+'（'+r.sinceMinutes+'分前）';
      console.log(r.pc+'　'+r.reason+'　最終心拍 '+last+'　版 '+(r.version ?? '不明')+'　代替 '+(r.fallback ?? 'なし'));
    }
  } catch {
    console.error('停止中のPC一覧を取得できませんでした');
    process.exitCode = 2;
  }
}
const root = join(import.meta.dirname,'..','.desk-runner');
function record(entry) {
  mkdirSync(root,{ recursive:true, mode:0o700 });
  appendFileSync(join(root,'cmds.jsonl'),JSON.stringify(entry)+'\n',{ mode:0o600 });
}

export function diagnosis(target,now) {
  if (target?.receivedAt == null) return 'このPCの作業役はまだ一度も窓口へ届いていません';
  if (now-target.receivedAt > 600000) {
    const time = new Date(target.receivedAt+9*3600000).toISOString().slice(11,16);
    return '作業役が止まっています（最後の心拍 '+time+'）';
  }
  if (!target.version || target.version.localeCompare('2b','en',{numeric:true}) < 0)
    return '作業役が古い版で、命令受けに未対応です';
  return '受け取りが遅れています（窓口の印が届かなかった可能性）';
}

async function fallback(pc,env,exists,start) {
  const cwd = rulesRepo(env);
  const tool = 'tools/fleet-directive-send.mjs';
  if (!await exists(join(cwd,tool))) return { fallback:false, note:'代わりの指示ツールが見つかりません' };
  try {
    const { code,output } = await runTool(process.execPath,[tool,'--kind','run','--task','sync-now','--targets',pc,
      '--why','窓口の命令が届かないための代わり','--expires-hours','24','--push'],{ cwd,env,timeout:30000,start });
    const message = code === 0 ? '15分おきの指示ファイルの道へ回しました' : '指示ファイルの送信に失敗しました';
    return { fallback:true, note:message+'（終了コード '+(code ?? '中断')+'）', fallbackOutput:output.slice(-500) };
  } catch { return { fallback:true, note:'代わりの指示ツールを起動できませんでした' }; }
}

export async function runCmd({ pc, kind, args = {}, waitSec = kind === 'recover' ? 215 : 75, noFallback = false, env = process.env,
  call, now = Date.now, wait = sleep, save = record, start, exists = path => stat(path).then(s => s.isFile(),() => false) }) {
  if (kind === 'log-tail') args = { name:'runner', ...args };
  if (!knownPc(pc) || !validCommand(kind,args) || !Number.isSafeInteger(waitSec) || waitSec < 1 || waitSec > 2147483)
    return { exitCode:2, message:usage };
  const deadline = now()+waitSec*1000;
  let cmd, target, exitCode, message;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),waitSec*1000);
  const expired = new Promise((_,reject) => controller.signal.addEventListener('abort',() => reject(Error()),{ once:true }));
  const send = (op,body) => Promise.race([call(op,body,controller.signal),expired]);
  try {
    call ??= createClient({ endpoint:env.WORKER_URL, secret:env.WORKER_SECRET || env.RUNNER_SECRET });
    cmd = await send('cmdSend',{ pc, kind, args, from:env.RUNNER_PC || env.FOLLOWUP_PC || 'desk' });
    if (!cmd?.id) throw Error();
    while (['queued','running'].includes(cmd.state) && now() < deadline) {
      await wait(Math.min(2000,deadline-now()),undefined,{ signal:controller.signal });
      if (now() >= deadline) break;
      const result = await send('cmdGet',{ id:cmd.id });
      if (!result?.cmd?.state) throw Error();
      ({ cmd,target } = result);
    }
    switch (cmd.state) {
      case 'done': exitCode = cmd.ok ? 0 : 1; break;
      case 'failed': exitCode = 1; break;
      case 'noack': exitCode = 3; break;
      case 'timeout': exitCode = 4; break;
      case 'running': case 'queued': exitCode = 5; break;
      default: throw Error();
    }
  } catch (e) {
    exitCode = controller.signal.aborted && cmd?.id ? 5 : 2;
    if (exitCode === 2) message = '窓口に接続できないか、操作を拒否されました'+(Number.isInteger(e.status) ? '（'+e.status+'）' : '');
  } finally { clearTimeout(timer); }
  const seconds = at => at == null ? null : Math.round((at-cmd.requestedAt)/1000);
  const ackSec = seconds(cmd?.ackAt), resultSec = seconds(cmd?.doneAt);
  const entry = { id:cmd?.id ?? null, pc, kind, state:cmd?.state ?? 'error', ackSec, resultSec, fallback:false };
  const extra = {};
  if (exitCode === 3) {
    extra.diagnosis = diagnosis(target,now());
    if (!noFallback) {
      if (kind === 'sync-now') Object.assign(extra,await fallback(pc,env,exists,start));
      else if (kind === 'recover') extra.note = '復旧の受け取りを確認できません。PC側の作業役と通信状態を確認してください';
      else extra.note = '次はPC間メールで相手PCに確認を頼めます';
    }
  }
  entry.fallback = !!extra.fallback;
  try { save(entry); } catch { extra.warning = '実行記録を書けませんでした'; }
  message ??= ['完了','失敗','','受け取りなし','制限時間超過','待ち時間終了'][exitCode];
  if (ackSec != null && resultSec != null) message += '（受け取りまで '+ackSec+'秒・結果まで '+resultSec+'秒）';
  return { ...entry, exitCode, message:pc+' '+kind+': '+message, output:tail(redact(cmd?.output,env)),
    error:redact(cmd?.error,env), ...extra };
}

if (import.meta.main) {
  try {
    const { positionals, values:v } = parseArgs({ allowPositionals:true, options:{
      lines:{type:'string'}, name:{type:'string'}, wait:{type:'string'}, json:{type:'boolean'},
      'login-soon':{type:'boolean'}, 'diagnose-only':{type:'boolean'}, 'no-fallback':{type:'boolean'}, help:{type:'boolean',short:'h'},
    } });
    if (v.help) console.log(usage);
    else if (positionals.length === 1 && positionals[0] === 'stalls') {
      if (Object.keys(v).some(k => k !== 'json' && k !== 'login-soon')) throw Error();
      await showStalls(v.json,v['login-soon']);
    }
    else {
      if (positionals.length !== 2 || v['login-soon']) throw Error();
      const args = {};
      if (v['diagnose-only']) args.diagnoseOnly = true;
      if (v.name !== undefined) args.name = v.name;
      if (v.lines !== undefined) args.lines = Number(v.lines);
      const r = await runCmd({ pc:positionals[0], kind:positionals[1], args, waitSec:v.wait === undefined ? undefined : Number(v.wait), noFallback:v['no-fallback'] });
      console.log(v.json ? JSON.stringify(r) : [r.message,r.output,r.error,r.diagnosis,r.note,r.fallbackOutput,r.warning].filter(Boolean).join('\n'));
      process.exitCode = r.exitCode;
    }
  } catch { console.error(usage); process.exitCode = 2; }
}
