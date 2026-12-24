import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs';
import { join } from 'node:path';
import { parseEnvText } from '../env-kv.mjs';

export function settings() {
  return JSON.parse(fs.readFileSync(new URL('../../config/grobo-watch.json',import.meta.url),'utf8'));
}

export function fleet(home) {
  return async (op,data={},signal) => {
    signal?.throwIfAborted();
    const env=parseEnvText(fs.readFileSync(join(home,'.claude/fleet-sheet.env'),'utf8'));
    if (!env.FLEET_SHEET_URL || !env.FLEET_SHEET_TOKEN) throw Error('fleet 未設定');
    const body=JSON.stringify({...data,kind:'fleet-beacon-list',deskWatch:1,op,token:env.FLEET_SHEET_TOKEN});
    const deadline=AbortSignal.timeout(17000);
    const overall=signal ? AbortSignal.any([signal,deadline]) : deadline;
    for (let attempt=0; ; attempt++) {
      overall.throwIfAborted();
      try {
        const response=await fetch(env.FLEET_SHEET_URL,{method:'POST',headers:{'content-type':'application/json'},
          body,signal:AbortSignal.any([overall,AbortSignal.timeout(8000)])});
        const result=await response.json();
        if (!response.ok || result?.ok!==true || result.watch!==1) throw Error('共有状態を取得できません');
        return result;
      } catch (error) {
        overall.throwIfAborted();
        if (attempt) throw error;
        await delay(300,undefined,{signal:overall});
      }
    }
  };
}

// 失敗の連続回数は各PCにだけ残す。記録や通知の障害で巡回結果を変えない。
export async function recordWatchFailure(file,failed,notify) {
  try {
    if (!failed) {
      fs.rmSync(file,{force:true});
      return;
    }
    const series=fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {count:0,start:Date.now()};
    const save=()=>{
      fs.writeFileSync(file+'.tmp',JSON.stringify(series),{mode:0o600});
      fs.renameSync(file+'.tmp',file);
    };
    series.count++;
    save();
    if (series.count>=3 && !series.notified) {
      await notify(series.count,series.start);
      series.notified=true;
      save();
    }
  } catch { /* 通知できなければ次回も同じ識別子で試す */ }
}

export function report(snapshot,pcs,now) {
  const fresh=t=>Number.isFinite(t) && now-t>=-60000 && now-t<900000;
  const rows=pcs.map(pc=>{
    const app=snapshot.apps?.[pc];
    const status=k=>fresh(app?.at) && ['正常','起動し直した','切れている','未導入'].includes(app[k]) ? app[k] : '未確認';
    const reason=snapshot.stalls?.[pc];
    const cc=!fresh(snapshot.at) ? '未確認' : reason ?? '一覧外';
    return pc+' '+[status('grobo'),status('muse'),cc].join('/');
  });
  return 'グロボ（サインイン）/ふわ（起動）/Claude Code（停止理由） '+rows.join('、');
}
