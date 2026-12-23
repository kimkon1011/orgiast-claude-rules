// 認証は WebApp.doPost。Drive の同期遅れを排他判定に使わない。
function deskWatch(p) {
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(5000)) return {ok:false,error:'busy'};
  try {
    const store=PropertiesService.getScriptProperties();
    const now=Date.now();
    const read=k=>JSON.parse(store.getProperty('watch.'+k)||'{}');
    const write=(k,v)=>store.setProperty('watch.'+k,JSON.stringify(v));
    const result={ok:true,watch:1};
    const pc=x=>typeof x==='string' && /^\d{3}$/.test(x);
    if (p.op==='apps' && pc(p.pc) && [p.grobo,p.muse,p.beeper].every(x=>['正常','起動し直した','切れている'].includes(x))) {
      write('app.'+p.pc,{at:now,grobo:p.grobo,muse:p.muse,beeper:p.beeper});
      return result;
    }
    if (p.op==='report' && Array.isArray(p.pcs) && p.pcs.length<=30 && p.pcs.every(pc)) {
      result.apps={};
      p.pcs.forEach(id=>{result.apps[id]=read('app.'+id);});
      return Object.assign(result,read('list'));
    }
    const lease=read('lease');
    if (p.op==='save' && p.id && lease.id===p.id && lease.until>now && p.state && p.state.pcs) {
      write('state',p.state);
      return result;
    }
    if (p.op!=='claim' || !pc(p.primary) || !pc(p.secondary) || ![p.primary,p.secondary].includes(p.pc)
        || !p.stalls || !Object.keys(p.stalls).every(k=>pc(k) && ['応答なし','ログイン切れ','使用量の調整中','準備中','未導入'].includes(p.stalls[k]))) return {ok:false};
    const primary=p.pc===p.primary;
    const heartbeat=read('heartbeat');
    if (!primary && !p.stalls[p.primary]) {
      if (!heartbeat.at) {
        write('heartbeat',{at:now,bootstrap:true});
        return result;
      }
      if (now-heartbeat.at<900000) return result;
    }
    if (primary && p.ready) write('heartbeat',{at:now});
    if (lease.until>now) return result;
    write('list',{at:now,stalls:p.stalls});
    if (!p.ready) return result;
    const id=Utilities.getUuid();
    write('lease',{id,until:now+150000});
    result.id=id;
    result.state=read('state');
    return result;
  } finally { lock.releaseLock(); }
}
