import fs from 'node:fs';
import { join } from 'node:path';
import { parseEnvText } from '../env-kv.mjs';

export function settings() {
  return JSON.parse(fs.readFileSync(new URL('../../config/grobo-watch.json',import.meta.url),'utf8'));
}

export function fleet(home) {
  return async (op,data={},signal) => {
    const env=parseEnvText(fs.readFileSync(join(home,'.claude/fleet-sheet.env'),'utf8'));
    if (!env.FLEET_SHEET_URL || !env.FLEET_SHEET_TOKEN) throw Error('fleet 未設定');
    const timeout=AbortSignal.timeout(12000);
    const response=await fetch(env.FLEET_SHEET_URL,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({...data,kind:'fleet-beacon-list',deskWatch:1,op,token:env.FLEET_SHEET_TOKEN}),
      signal:signal ? AbortSignal.any([signal,timeout]) : timeout});
    const result=await response.json();
    if (!response.ok || !result.ok || result.watch!==1) throw Error('共有状態を取得できません');
    return result;
  };
}

export function report(snapshot,pcs,now) {
  const fresh=t=>Number.isFinite(t) && now-t>=-60000 && now-t<900000;
  const rows=pcs.map(pc=>{
    const app=snapshot.apps?.[pc];
    const status=k=>fresh(app?.at) && ['正常','起動し直した','切れている'].includes(app[k]) ? app[k] : '未確認';
    const reason=snapshot.stalls?.[pc];
    const cc=!fresh(snapshot.at) ? '未確認' : reason ?? '一覧外';
    return pc+' '+[status('grobo'),status('muse'),cc].join('/');
  });
  return 'グロボ（サインイン）/ふわ（起動）/Claude Code（停止理由） '+rows.join('、');
}
