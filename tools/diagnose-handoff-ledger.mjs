#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runAudit } from './rule-compliance-loop.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),root=path.dirname(here);
const home=process.env.ORGIAST_HOME||process.env.USERPROFILE||os.homedir(),claude=path.join(home,'.claude'),since=Date.now()-7*864e5;
function readJsonl(file){try{return fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).flatMap(line=>{try{return[JSON.parse(line)];}catch{return[];}});}catch{return[];}}
function summary(name){const file=path.join(claude,name);try{const stat=fs.statSync(file);return{name,exists:true,count:readJsonl(file).length,mtime:stat.mtime.toISOString()};}catch{return{name,exists:false,count:0,mtime:null};}}
function hookCommands(value){const out=[];const visit=item=>{if(Array.isArray(item))item.forEach(visit);else if(item&&typeof item==='object'){if(typeof item.command==='string')out.push(item.command);if(item.hooks)visit(item.hooks);}};visit(value);return out;}

const summaries=['stop-gate-runner-ledger.jsonl','handoff-ledger.jsonl','handoff-gate-skips.jsonl'].map(summary);
const runner=readJsonl(path.join(claude,'stop-gate-runner-ledger.jsonl')),recent=runner.filter(x=>Date.parse(x.ts)>=since),verdicts={};
for(const record of recent)verdicts[record.verdict||'その他']=(verdicts[record.verdict||'その他']||0)+1;
const quality=recent.filter(x=>x.blockedBy?.includes('handoff-quality-gate'));
let stopHooks=[],settingsError=null;try{stopHooks=JSON.parse(fs.readFileSync(path.join(claude,'settings.json'),'utf8')).hooks?.Stop||[];}catch(error){settingsError=error.message;}
const commands=hookCommands(stopHooks),audit=runAudit({home,days:7}),result=audit.results['handoff-quality-only'];
const examples=result.examples.filter(x=>x.gatePassed!==true).slice(0,10),runnerSessions=new Set(runner.map(x=>x.sessionId).filter(Boolean));
const noSession=examples.filter(x=>!runnerSessions.has(x.sessionId)),sessionRecorded=examples.filter(x=>runnerSessions.has(x.sessionId));
const lines=['# Handoff ledger 診断','',`採取日時: ${new Date().toISOString()}`,`home: \`${home}\``,'','## 1. Ledger ファイル','',...summaries.map(x=>`- \`${x.name}\`: 存在=${x.exists} / 件数=${x.count} / 最終更新=${x.mtime||'—'}`),'','## 2. stop-gate-runner-ledger（直近7日）','',`- 件数: ${recent.length}`,`- verdict: ${Object.entries(verdicts).map(([k,v])=>`${k}=${v}`).join(' / ')||'なし'}`,`- blockedBy に handoff-quality-gate を含む: ${quality.length}`,`- excerpt あり: ${recent.filter(x=>typeof x.excerpt==='string'&&x.excerpt.length>0).length}`,`- excerpt なし: ${recent.filter(x=>!(typeof x.excerpt==='string'&&x.excerpt.length>0)).length}`,'','直近3件:','',...recent.slice(-3).map(x=>`- \`${JSON.stringify({ts:x.ts,sessionId:x.sessionId,verdict:x.verdict,blockedBy:x.blockedBy})}\``),'','## 3. settings.json hooks.Stop','',`- 読み取りエラー: ${settingsError||'なし'}`,`- 配列件数: ${stopHooks.length}`,`- handoff-quality-gate を含む: ${commands.some(x=>x.includes('handoff-quality-gate'))}`,`- stop-gate-runner を含む: ${commands.some(x=>x.includes('stop-gate-runner'))}`,'- 登録コマンド:',...commands.map(x=>`  - \`${x}\``),'','注: 現設定は `hook-dispatch.mjs Stop` への間接登録であり、runner ledger の生成実績があるため、文字列を直接含まないことだけでは未実行を意味しない。','','## 4. runAudit({days: 7}) の切り分け','',`- handoff-quality-only: 該当 ${result.applicable} / 違反 ${result.violation} / unmeasured ${result.unmeasured} / unrecordedSession ${result.unrecordedSession}`,`- gatePassed !== true の例（最大10件）: ${examples.length}`,`- セッションごと runner ledger 記録なし: ${noSession.length}`,`- セッション記録あり・当該応答の一致記録なし（または blocked 記録）: ${sessionRecorded.length}`,'',...examples.map(x=>`- \`${JSON.stringify({sessionId:x.sessionId,ts:x.ts,gatePassed:x.gatePassed})}\``),'','## 5. 真因判定','','**C: 記録はあるが excerpt の前方一致だけでは応答との突き合わせが外れる。**','',`根拠: runner ledger は直近7日で ${recent.length} 件あり、Stop 経路は実際に動作している。一方、handoff-quality-only の未計測 ${result.unmeasured} 件に対し、抽出例ではセッション自体の runner 記録が ${sessionRecorded.length}/${examples.length} 件存在した。現行の \`matchingLedgerVerdict()\` は sessionId と excerpt 前方一致だけを使い timestamp を使っていない。したがって A や B ではなく C と判定する。`,'','未確認: 最大10例を超える各応答と runner レコードの全文対応関係。修正後は sessionId と近接 timestamp も使い、セッション自体の記録欠落を別集計する。'];
fs.writeFileSync(path.join(root,'DIAGNOSE.md'),lines.join('\n')+'\n');console.log(path.join(root,'DIAGNOSE.md'));
