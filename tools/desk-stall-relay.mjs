#!/usr/bin/env node
import { track } from './lib/send-hold.mjs';
import { deskPc } from './telegram-desk-runner-start.mjs';
import { fleet,settings,recordWatchFailure } from './lib/watch-fleet.mjs';
import { createHash } from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { parseArgs } from 'node:util';
import { parseEnvText } from './env-kv.mjs';
import { redactAll } from './lib/redact.mjs';
import { loadRoutes, validateAsk } from './lib/human-ask.mjs';
import { checkBeeperReply, assertReplyCheck } from './lib/pre-send-reply-check.mjs';
import { writePreSendPass } from './lib/pre-send-marker.mjs';
import { judge as verifyClaims } from './unverified-claim-check.mjs';
import { judge as verifyDelegation } from './delegation-prompt-check.mjs';
import { assertSendConsistency, afterSendCleanup } from './send-consistency-check.mjs';
import { runPremiseGate } from './lib/premise-check.mjs';
import { isKimDelivered } from './lib/kim-delivery.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { listChats, listMessages, sendMessage, resolveBeeperTarget } from './beeper-api.mjs';

// 設定は実行時に読む（human-ask.mjs と同じ）。tools だけの写しでは設定が無いので、送り先は未設定として扱い送らない。
export const config = (() => {
  try { return JSON.parse(fs.readFileSync(join(import.meta.dirname, '..', 'config', 'desk-stall-relay.json'), 'utf8')); }
  catch { return { relayChat: null }; }
})();

const minute = 60000;
const local = t => new Date(t + 9*3600000).toISOString().slice(0,19).replace('T',' ');
const soon = 'ログイン期限間近';
const eligible = r => r.reason === soon || r.reason === 'ログイン切れ' || r.reason === '応答なし' && r.sinceMinutes >= 15;
const safeId = id => typeof id === 'string' && /^[\w.:~-]{1,128}$/.test(id) && redactAll(id) === id ? id : null;

export function body(rows) {
  const blocks = rows.map(({pc,reason,sinceMinutes,lastSeenAt,loginExpiresAt}) => {
    if (reason === soon) return `更新が必要なPC: ${pc}（理由: ${reason}、期限 ${local(loginExpiresAt)} 日本時間。今は動いています）\nお願い: 期限が切れる前のログインのし直しです。まず①を実行し、結果が needs-login なら②で承認してください。再起動は不要です。`;
    const last = lastSeenAt == null ? '不明' : local(new Date(lastSeenAt).getTime())+' 日本時間';
    const request = reason === 'ログイン切れ' ? 'ログイン切れです。まず①で状態を確認してください。' : pc + ' で①から進めてください。';
    return `止まっているPC: ${pc}（理由: ${reason}、${sinceMinutes ?? '不明'}分前から。最後の応答 ${last}）\nお願い: ${request}`;
  });
  return requestBody(blocks);
}

export function requestBody(blocks, watcher = '主副の見張り') {
  return ['【依頼】AI連絡（Claude Code）へ。' + watcher + '（AI を使わない定期プログラム）からの自動の知らせです。',
    ...blocks,
    '① 専用ボット「AI連絡（Claude Code）」だけが、対象PCごとに nightly-repo 直下で次の1行をまず1回だけ直接実行してください。ほかのコマンドや引数は追加しないでください。\nnode tools/claude-code-recover.mjs --json',
    '② 結果がログイン切れ（needs-login）の場合だけ、再起動せず、グロボ自身のブラウザで表示名「金功勇」・組織「オージャスト」を確認し、Claude のログインの承認ボタンまで押して構いません。パスワード・認証コードなどは入力しません。入力欄やアカウント選択が出た場合、または表示名・組織が不明または異なる場合は何も押さず、金さんへ知らせてください。',
    '③ 再起動はほかの方法で復旧できず、復旧プログラムが条件を満たしたと判断したときだけの最終手段です。グロボの判断で再起動しないでください。結果と確認方法をこのチャットへ返し、上のお願い以外の操作はしないでください。',
    '■ 調べものが必要になったとき（人に聞く前に）\n探す→広げて再捜索→それでも無ければ聞く、の順で進めてください。聞くのは探し終えた後だけにしてください。推測で絞らない・決めつけないでください。\n広げ方：場所名、用途の言葉、主要事業者名（複数）、表記ゆれ・略称・英字、別アカウント（各Gmail）。\n探す場所：Beeper全チャット（LINE・Messenger・Discord・WhatsAppなど全サービス、個人・グループすべて）／全メールアカウント／Google Drive／freee／過去の会話／gb-reports／案件フォルダ／追いかけ台帳。'].join('\n\n');
}

export function desk(home, env = process.env) {
  const base = join(home,'.claude');
  const dirs = [env.DESK_RUNNER_DIR,join(base,'nightly-repo/telegram-desk-runner'),resolve(import.meta.dirname,'../telegram-desk-runner')];
  const dir = dirs.find(d => d && fs.existsSync(join(d,'runner/cmd.mjs')));
  const values = {};
  for (const name of ['telegram-desk-runner.env','telegram-desk.env']) {
    const file = join(base,name);
    if (fs.existsSync(file)) Object.assign(values,parseEnvText(fs.readFileSync(file,'utf8')));
  }
  const child = { ...env };
  for (const key of ['WORKER_URL','RUNNER_PC','WORKER_SECRET','RUNNER_SECRET'])
    if (!child[key] && values[key]) child[key] = values[key];
  if (env.RUNNER_SECRET && !env.WORKER_SECRET) delete child.WORKER_SECRET;
  function cmd(args,signal) {
    return new Promise((accept,reject) => {
      execFile(process.execPath,[join(dir,'runner/cmd.mjs'),...args],{env:child,signal,windowsHide:true,timeout:26000},
        (error,stdout) => {
          try {
            if (error && !Number.isInteger(error.code)) throw Error();
            if (error && args[0]==='stalls') return accept({code:error.code});
            accept({code:error?.code ?? 0,data:JSON.parse(stdout)});
          } catch { reject(Error('窓口の応答が不正')); }
        });
    });
  }
  return {
    async stalls(signal) {
      const result = await cmd(['stalls','--login-soon','--json'],signal);
      if (result.code === 0) return result.data;
      const {code,data} = await cmd(['stalls','--json'],signal);
      if (code !== 0) throw Error();
      return data;
    },
    async recover(pc,id,signal) {
      if (id) {
        const {createClient} = await import(pathToFileURL(join(dir,'runner/client.mjs')));
        const call = createClient({endpoint:child.WORKER_URL,secret:child.WORKER_SECRET || child.RUNNER_SECRET});
        const result = await call('cmdGet',{id},signal);
        if (result.cmd?.pc !== pc || result.cmd.kind !== 'recover' || result.cmd.id !== id) throw Error();
        return result.cmd;
      }
      // 窓口の noack 確定は60秒後。短く待ち、未完了ならIDで次の巡回に引き継ぐ。
      const {code,data} = await cmd([pc,'recover','--json','--wait','20'],signal);
      return {...data,exitCode:code};
    },
  };
}

async function notify(home,text,dedupeKey) {
  const {addItem,spoolItem} = await import('./kim-inbox.mjs');
  const item = {kind:'info',priority:'high',forceKind:true,source:'desk-stall-relay',text,dedupeKey};
  try { if ((await addItem(home,item,{lockWaitMs:3000}))?.id) return; }
  catch { if (isKimDelivered(await spoolItem(home,item))) return; }
  throw Error('通知失敗');
}

// 固定の依頼文が大半を占めるため、類似度では別のPCや次の催促も同じ送信になる。
const sendInput = (chatID,text,draftId) => ({channel:'beeper',to:chatID,text,draftId,dedupeKey:draftId});

export async function preflight({chatID,text,home,routesConfig,signal,draftId}, reply = checkBeeperReply, consistencyDeps = {}) {
  let stage = '依頼先の検査';
  try {
    if (validateAsk({text,chatID,tickets:[],routesConfig,now:new Date(),env:process.env}).decision === 'block') throw Error();
    stage = '送信前照合';
    assertReplyCheck(await reply({chatID,draft:text,now:new Date(),routesConfig}));
    stage = '根拠の検査';
    const reasons = [];
    if (verifyClaims(text).verdict !== 'pass') reasons.push('根拠の検査で未確認の断定を検出');
    stage = '委任文の検査';
    const verdict = verifyDelegation(text);
    if (verdict.verdict !== 'pass') reasons.push(stage+'：'+verdict.reasons.join('、'));
    if (reasons.length) return reasons.join('。');
    stage = '送信内容の整合性';
    await assertSendConsistency({...sendInput(chatID,text,draftId),draftReadAt:new Date().toISOString()},{...consistencyDeps,home});
    stage = '前提の検査';
    // 登録済みの AI 宛てだけ。共通入口自身が AI 判定を不要とする。
    if (!routesConfig.aiChats.includes(chatID)) throw Error();
    const premise = await runPremiseGate({action:text,chatID,routesConfig,home,entry:'desk-stall-relay'});
    if (premise.decision !== 'pass') throw Error();
    signal.throwIfAborted();
    stage = '合格記録';
    writePreSendPass({chatID,text,home});
    return null;
  } catch { return stage+'で停止'; }
}

function recovered(r) {
  if (r.state === 'healthy' || r.state === 'fixed') return true;
  if (r.state !== 'done' || r.ok === false || r.exitCode > 0) return false;
  try { return ['healthy','fixed'].includes(JSON.parse(r.output.replace(/^復旧ツール: [^\n]*\n/,'')).state); }
  catch { return false; }
}

export async function available() {
  const {via,baseUrl,token} = resolveBeeperTarget();
  if (!token || via === 'gateway' || !['localhost','127.0.0.1','[::1]'].includes(new URL(baseUrl).hostname)) return false;
  try { await listChats({limit:1},{timeoutMs:4000}); return true; }
  catch (error) { if (error.code === 'BEEPER_DOWN') return false; throw error; }
}

function validate(rows) {
  if (!Array.isArray(rows) || new Set(rows.map(r=>r.pc)).size !== rows.length) throw Error();
  for (const r of rows) {
    if (typeof r.pc !== 'string' || !/^\d{3}$/.test(r.pc) ||
        !['応答なし','ログイン切れ',soon,'使用量の調整中','準備中','未導入'].includes(r.reason) ||
        r.reason === soon && (!Number.isSafeInteger(r.loginExpiresAt) || r.loginExpiresAt <= 0 ||
          !Number.isFinite(new Date(r.loginExpiresAt + 9*3600000).getTime())) ||
        !(r.sinceMinutes == null || Number.isSafeInteger(r.sinceMinutes) && r.sinceMinutes >= 0) ||
        r.lastSeenAt != null && !Number.isFinite(new Date(r.lastSeenAt).getTime())) throw Error();
  }
}

function normalizedBody(text) {
  const entities={amp:'&',lt:'<',gt:'>',quot:'"',nbsp:' '};
  return text.replace(/<br\s*\/?>|<\/p\s*>/gi,'\n')
    .replace(/<\/?[a-z][^>]*>/gi,'')
    .replace(/&(amp|lt|gt|quot|nbsp|#\d+|#x[\da-f]+);/gi,(raw,key)=>{
      if (key[0]!=='#') return entities[key.toLowerCase()];
      const code=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
      return code<=0x10ffff ? String.fromCodePoint(code) : raw;
    })
    .replace(/\s+/g,' ').trim();
}

async function readBack({read,chatID,text,pendingId,at,signal,readWait=delay}) {
  const expected=normalizedBody(text);
  if (!expected) return;
  const limit=new AbortController();
  const timer=setTimeout(()=>limit.abort(),10000);
  const stop=AbortSignal.any([signal,limit.signal]);
  const aborted=new Promise(resolve=>stop.addEventListener('abort',()=>resolve(),{once:true}));
  const end=Date.now()+10000;
  try {
    for (let i=0;i<4 && !stop.aborted;i++) {
      if (i) await Promise.race([readWait(1500,undefined,{signal:stop}),aborted]);
      const timeoutMs=end-Date.now();
      if (stop.aborted || timeoutMs<=0) break;
      try {
        const result=await Promise.race([read(chatID,{limit:30},{timeoutMs}),aborted]);
        if (stop.aborted) break;
        const match=result.items.find(m=>m.isSender===true && !m.isDeleted &&
          (m.id===pendingId && m.id || new Date(m.timestamp).getTime() >= at-2000) &&
          typeof m.text==='string' && normalizedBody(m.text)===expected);
        if (match) return match;
      } catch { /* 一時的な取得失敗も読み戻しだけ再試行する */ }
    }
  } catch (error) {
    if (!stop.aborted) throw error;
  } finally {
    clearTimeout(timer);
    limit.abort();
  }
}

export async function deliver({source,chatID,text,attempts,check,home,routesConfig,signal,ids,pcs,now,save,checkpoint,send,read,readWait,cleanup,event,state,failure}) {
  const draftId=source+'-'+createHash('sha256').update(JSON.stringify([chatID,attempts])).digest('hex').slice(0,32);
  let why;
  try { why=await check({chatID,text,home,routesConfig,signal,draftId}); }
  catch { why='送信前検査に失敗しました'; }
  const hold = reason => {
    track({ channel:'beeper', to:chatID, text, home, routesConfig, check:source, caseId:draftId,
      manualOnly:true, reasons:[reason] }, false);
  };
  const stopped = reason => {
    hold(reason);
    return failure('checkError',reason,4);
  };
  if (why !== null) return stopped(why || '送信前検査に失敗しました');
  const previous=ids.map(pc=>({...pcs[pc]}));
  // POST中に終了しても再送しない。明示的な拒否だけ予約を取り消す。
  const at=now();
  for (const pc of ids) {
    const p=pcs[pc];
    p.firstRelayAt ??= at;
    p.relayedAt=at;
    p.relayCount++;
    p.uncertain=true;
    p.lastMessageId=null;
  }
  save();
  await checkpoint();
  signal.throwIfAborted();
  try {
    const receipt=await send(chatID,text);
    for (const pc of ids) pcs[pc].lastMessageId=safeId(receipt?.pendingMessageID);
  } catch (e) {
    if (e.status >= 400 && e.status < 500 || e.code === 'PRE_SEND_REQUIRED') {
      ids.forEach((pc,i)=>{ pcs[pc]=previous[i]; });
      return stopped('送信が拒否されました');
    }
    if (source !== 'desk-stall-relay') hold('送信結果が未確認');
    event('未確認',ids); return 1;
  }
  delete state.checkError;
  save();
  signal.throwIfAborted();
  const match=await readBack({read,chatID,text,pendingId:pcs[ids[0]].lastMessageId,at,signal,readWait});
  signal.throwIfAborted();
  if (match) for (const pc of ids) {
    pcs[pc].uncertain=false;
    pcs[pc].lastMessageId=safeId(match.id) ?? pcs[pc].lastMessageId;
  }
  if (!match && source !== 'desk-stall-relay') hold('配信が未確認');
  event(match ? '配信確認' : '未確認',ids);
  save();
  if (match) {
    const sentMessageId=pcs[ids[0]].lastMessageId;
    try {
      const result=await cleanup({...sendInput(chatID,text,draftId),sentMessageId,sentAt:new Date(at).toISOString()},
        {home,stdout:()=>{}});
      if (!result.ok) throw Error();
    } catch {
      if (source !== 'desk-stall-relay') hold('送信後の記録に失敗');
      event('送信後の記録に失敗',ids);
      return 1;
    }
  }
  return 0;
}

export async function run(opts = {}) {
  const {home=homedir(),now=Date.now,dryRun=false,chatID=config.relayChat,routesConfig=loadRoutes(),
    io=desk(home),online=available,check=preflight,send=sendMessage,read=listMessages,kim=notify,
    cleanup=afterSendCleanup,print=console.log} = opts;
  const controller=new AbortController();
  const signal=controller.signal;
  // 通常58秒。送信時のみ開始から110秒まで延長し、ロックの失効より先に終了する。
  const started=now();
  let timer=setTimeout(()=>controller.abort(),58000);
  const base = join(home,'.claude');
  const file = join(base,'state/desk-stall-relay/state.json');
  const lock = file+'.lock';
  const log = {at:new Date(now()).toISOString(),events:[]};
  const event = (status,pcs=[]) => log.events.push({status,pcs});
  let state,locked=false,lease;
  const coordinator=opts.coordinator;
  let writes=Promise.resolve(),queued;
  function checkpoint() {
    if (!lease) return Promise.resolve();
    // 同じ巡回で複数PCが止まっていれば予約を一括保存する。
    if (!queued) queued=writes=writes.then(()=>{
      queued=null;
      signal.throwIfAborted();
      const snapshot=structuredClone(state);
      delete snapshot.solo;
      return coordinator.call('save',{id:lease,state:snapshot},signal);
    });
    return queued;
  }
  function save() {
    signal.throwIfAborted();
    if (dryRun) return;
    fs.writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  }
  async function failure(key,why,code) {
    event(why);
    if (dryRun) return code;
    const series = state[key] ??= {count:0,start:now()};
    series.count++;
    save();
    if (series.count >= 3 && !series.notified) {
      await kim(home,`停止監視で${series.count}回続けて${why}。`,`desk-stall:${key}:${series.start}`);
      series.notified = true;
      save();
    }
    return code;
  }
  async function tick() {
    if (coordinator && ![coordinator.primary,coordinator.secondary].includes(coordinator.pc)) return 0;
    if (!dryRun) {
      fs.mkdirSync(dirname(file),{recursive:true});
      if (fs.existsSync(lock) && now()-fs.statSync(lock).mtimeMs > 120000) fs.unlinkSync(lock);
      try { fs.writeFileSync(lock,'',{flag:'wx'}); locked=true; }
      catch (e) { if (e.code !== 'EEXIST') throw e; event('実行中'); return 0; }
    }
    state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {pcs:{}};
    let rows;
    try { rows=await io.stalls(signal); validate(rows); }
    catch {
      if (coordinator && coordinator.pc!==coordinator.primary) return 1;
      return failure('listError','停止一覧の取得に失敗しました',1); }
    signal.throwIfAborted();
    let ready;
    if (coordinator && !dryRun) {
      const {pc,primary,secondary,call}=coordinator;
      const dir=join(home,'gb-reports');
      try {
        fs.mkdirSync(dir,{recursive:true});
        fs.writeFileSync(join(dir,'latest-desk-stalls.md'),[new Date(now()).toISOString(),
          ...rows.map(r=>r.pc+' '+r.reason+' '+(r.reason===soon ? '期限 '+local(r.loginExpiresAt)+' 日本時間' : (r.sinceMinutes??'?')+'分')),rows.length+'件'].join('\n'));
      } catch { event('見回り用ファイルの保存失敗'); }
      try { ready=await online(); }
      catch { ready=false; event('Beeper の確認に失敗'); }
      signal.throwIfAborted();
      let claim;
      try {
        // 共有側の順番取りは知らない理由を全体ごと拒否する。期限間近のPCは動いているので停止として渡さない。
        const reply=await call('claim',{pc,primary,secondary,ready,stalls:Object.fromEntries(rows.filter(r=>r.reason!==soon).map(r=>[r.pc,r.reason]))},signal);
        const record=x=>x && typeof x==='object' && !Array.isArray(x);
        if (reply?.ok!==true || reply.watch!==1 || ('id' in reply &&
            (typeof reply.id!=='string' || !reply.id.trim() || !record(reply.state) ||
             ('pcs' in reply.state && !record(reply.state.pcs))))) throw Error('順番取りの応答が不正');
        claim=reply;
      } catch { signal.throwIfAborted(); }
      signal.throwIfAborted();
      const isPrimary=pc===primary;
      const health=join(dirname(file),'claim.json');
      if (!claim) {
        event(isPrimary?'順番取りに届かない（主は単独で続行）':'順番取りに届かない（副は送らない）');
        const action=isPrimary ? '主（'+pc+'）は単独で見張りを続けています' : '副（'+pc+'）は送信を控えています';
        await recordWatchFailure(health,true,(count,start)=>
          kim(home,`停止監視の順番取りに${count}回続けて届きません。${action}。`,`desk-stall:claim:${pc}:${start}`));
        if (!isPrimary) return 1;
        state.solo=true;
      } else {
        await recordWatchFailure(health,false);
        if (!claim.id) { event(ready?'待機':'このPCは送信役ではない'); return 0; }
        lease=claim.id;
        if (isPrimary && state.solo) {
          // 単独運転中の送信予約を共有できるまで、手元の記録を優先する。
          await checkpoint();
          delete state.solo;
          save();
        } else if (claim.state.pcs) state=claim.state;
        else if (!isPrimary) state={pcs:{}};
      }
    }
    delete state.listError;
    const {pcs} = state;
    for (const pc of Object.keys(pcs)) {
      const row=rows.find(r=>r.pc===pc);
      if (!row) { delete pcs[pc]; event('復旧',[pc]); }
      else if ((pcs[pc].reason===soon && ['ログイン切れ','応答なし'].includes(row.reason)) ||
               (row.reason===soon && ['ログイン切れ','応答なし'].includes(pcs[pc].reason))) delete pcs[pc];
    }
    const targets = rows.filter(eligible);
    // 更新成功後も窓口には最大10分ほど古い期限が残る。
    const due = r => !(r.reason===soon && pcs[r.pc]?.recoveredAt != null && now()-pcs[r.pc].recoveredAt < 15*minute) &&
      !pcs[r.pc]?.uncertain && (!pcs[r.pc]?.relayCount ||
      pcs[r.pc].relayCount < 3 && now()-pcs[r.pc].relayedAt >= 60*minute);
    if (dryRun) {
      const preview = targets.filter(due);
      if (preview.length) log.body=body(preview);
      return 0;
    }
    save();
    if (!targets.length) { delete state.checkError; save(); return 0; }
    const allowed = typeof chatID === 'string' && !!chatID && Array.isArray(routesConfig.aiChats)
      && routesConfig.aiChats.includes(chatID);
    if (!(ready ?? await online())) {
      event(allowed ? 'このPCは送信役ではない' : '未登録の送り先');
      return allowed ? 0 : 2;
    }
    signal.throwIfAborted();
    const settled = await Promise.allSettled(targets.map(async r => {
      const {pc,reason,sinceMinutes} = r;
      const p = pcs[pc] ??= {reason,firstSeenAt:now(),relayedAt:null,relayCount:0,lastMessageId:null,notifiedKimAt:null};
      p.reason=reason;
      if (reason !== soon && p.firstRelayAt != null && p.notifiedKimAt == null && now()-p.firstRelayAt >= 30*minute) {
        const duration = sinceMinutes ?? Math.floor((now()-p.firstSeenAt)/minute);
        const count = p.uncertain ? `グロボへの依頼は${p.relayCount}回で、最後の送信は未確認です。` :
          `グロボへ ${p.relayCount} 回依頼しましたが、まだ戻っていません。`;
        p.notifiedKimAt=now();
        await checkpoint();
        try { await kim(home,`PC ${pc} の Claude Code が ${reason} で ${duration} 分止まっています。${count}`,`desk-stall:${pc}:${p.firstSeenAt}`);
        } catch (error) { p.notifiedKimAt=null; throw error; }
        save();
      }
      if (!due(r)) return false;
      if (reason !== '応答なし' && reason !== soon || p.relayCount || p.attempted && !p.pending) return true;
      p.attempted=true;
      save();
      await checkpoint();
      signal.throwIfAborted();
      let result;
      try { result=await io.recover(pc,p.pending,signal); }
      catch {
        event('復旧結果の取得失敗',[pc]);
        if (p.pending && now()-p.firstSeenAt < 10*minute) return false;
        delete p.pending;
        return true;
      }
      signal.throwIfAborted();
      if (['queued','running'].includes(result.state) && safeId(result.id)) {
        p.pending=result.id;
        save();
        event('復旧結果待ち',[pc]);
        return false;
      }
      delete p.pending;
      if (recovered(result)) {
        if (reason === soon) p.recoveredAt=now();
        event('復旧処理成功',[pc]);
        return false;
      }
      event(result.exitCode===3 || result.state==='noack' ? '受け取りなし' : '復旧未完了',[pc]);
      return true;
    }));
    save();
    if (settled.some(result=>result.status==='rejected')) throw Error();
    const batch=targets.filter((_,i)=>settled[i].value);
    if (!batch.length) return 0;
    if (!allowed) { event('未登録の送り先'); return 2; }
    const ids=batch.map(r=>r.pc);
    signal.throwIfAborted();
    clearTimeout(timer);
    timer=setTimeout(()=>controller.abort(),Math.max(0,110000-(now()-started)));
    const text=body(batch);
    const attempts=ids.slice().sort().map(pc=>[pc,pcs[pc].firstSeenAt,pcs[pc].relayCount+1]);
    return deliver({source:'desk-stall-relay',chatID,text,attempts,check,home,routesConfig,signal,ids,pcs,now,save,checkpoint,send,read,readWait:opts.readWait,cleanup,event,state,failure});
  }
  const expired = new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error()),{once:true}));
  try { signal.throwIfAborted(); log.exitCode=await Promise.race([tick().finally(()=>checkpoint()),expired]); }
  catch (error) {
    log.exitCode=1;
    const why=signal.aborted ? '制限時間超過' : '処理失敗';
    event(why);
    // 原因を追えるよう、例外の1行目だけを記録に残す（伏せ字は下の redactAll が行う）。
    const detail=String(error?.message ?? '').split(/\r?\n/)[0].slice(0,120);
    if (detail) log.error=detail;
    if (!dryRun) await recordWatchFailure(join(dirname(file),'health.json'),true,(count,start)=>
      kim(home,`停止監視が${count}回続けて失敗しました（${coordinator?.pc??'このPC'}、今回は${why}）。`,
        `desk-stall:health:${coordinator?.pc??'local'}:${start}`));
  } finally {
    clearTimeout(timer);
    if (locked) {
      if (log.exitCode===0) await recordWatchFailure(join(dirname(file),'health.json'),false);
      fs.rmSync(lock,{force:true});
    }
  }
  const line=redactAll(JSON.stringify(log)).replace(/[\w.+%-]+@[\w.-]+\.[a-z]+/gi,'[REDACTED]');
  if (!dryRun) {
    fs.mkdirSync(join(base,'logs'),{recursive:true});
    fs.appendFileSync(join(base,'logs',`desk-stall-relay-${local(now()).slice(0,10)}.log`),line+'\n',{mode:0o600});
  }
  print(line);
  return log.exitCode;
}

if (isEntry(import.meta.url)) {
  const {values}=parseArgs({options:{'dry-run':{type:'boolean'},json:{type:'boolean'}}});
  try {
    const home=homedir();
    const {primary,secondary}=settings();
    process.exitCode=await run({home,dryRun:values['dry-run'],coordinator:{primary,secondary,pc:deskPc(process.env,home),call:fleet(home)}});
  }
  catch { console.log(JSON.stringify({exitCode:1,error:'監視の設定または記録に失敗しました'})); process.exitCode=1; }
  if (process.exitCode === 1) process.stdout.write('',()=>process.exit(1));
}
