#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const COMMERCIAL=/(制作|施工|依頼|会社|業者|見積|費用|料金|価格|比較|選び方|発注|外注|サービス)/u;
const words=v=>String(v??'').trim().split(/[\s　]+/u).filter(Boolean);
const host=v=>{try{return new URL(v).hostname.replace(/^www\./,'')}catch{return''}};
const num=v=>Number.isFinite(Number(v))?Number(v):null;
const missing=(name,reason)=>({name,status:'missing-data',reason,count:0});
export function selectPilot(input={}){
 const c={ownedDomains:input.config?.ownedDomains??['rebooth.co.jp','orgiast.jp'],brandTerms:input.config?.brandTerms??['orgiast','オージャスト','re:ブース','reブース','リブース'],highImpressions:num(input.config?.highImpressions)??100,lowCtr:num(input.config?.lowCtr)??.02,geoWeeklyShare:.10};
 const stages=[];
 if(!Array.isArray(input.gsc)||!input.gsc.length)stages.push(missing('gsc-opportunities','gsc input is absent; positions, impressions and clicks were not inferred'));
 const gsc=(input.gsc??[]).filter(r=>{const q=String(r.query??'').toLowerCase(),p=num(r.position),i=num(r.impressions),k=num(r.clicks);return !c.brandTerms.some(t=>q.includes(t.toLowerCase()))&&p!==null&&i!==null&&k!==null&&p>=6&&p<=15&&i>=c.highImpressions&&i>0&&k/i<=c.lowCtr}).map(r=>({...r,ctr:Number((Number(r.clicks)/Number(r.impressions)).toFixed(6))}));
 if(input.gsc?.length)stages.push({name:'gsc-opportunities',status:'ok',count:gsc.length});
 const dr=num(input.siteAuthority?.domainRating); if(dr===null)stages.push(missing('domain-rating','siteAuthority.domainRating is absent; DR<20 long-tail gate was not assumed'));else stages.push({name:'domain-rating',status:'ok',value:dr,count:1});
 const serp=Array.isArray(input.serp)?input.serp:[];if(!serp.length)stages.push(missing('serp','serp input is absent; top-3 service-page and external rank 5-20 filters cannot be evaluated'));
 const by=serp.reduce((m,r)=>m.set(r.query,[...(m.get(r.query)??[]),r]),new Map());
 const gscCandidates=gsc.map(r=>{const rs=(by.get(r.query)??[]).filter(x=>num(x.rank)!==null), top3=rs.filter(x=>Number(x.rank)<=3);const ext=rs.filter(x=>{const rank=Number(x.rank),external=x.isExternal??!c.ownedDomains.includes(host(x.url));return rank>=5&&rank<=20&&external&&(x.commercial===true||COMMERCIAL.test(`${x.title??''} ${x.url??''}`))});return{query:r.query,page:r.page,position:Number(r.position),impressions:Number(r.impressions),clicks:Number(r.clicks),ctr:r.ctr,longTailPass:dr===null?null:dr>=20||(words(r.query).length>=4&&words(r.query).length<=5&&COMMERCIAL.test(r.query)),serviceTop3Pass:rs.length?top3.some(x=>x.pageType==='service'):null,externalCommercialPages:ext.map(x=>({rank:Number(x.rank),url:x.url}))}});
 const selected=gscCandidates.filter(r=>r.longTailPass===true&&r.serviceTop3Pass===true&&r.externalCommercialPages.length);
 const geo=Array.isArray(input.geoCandidates)?input.geoCandidates:[];if(!geo.length)stages.push(missing('weekly-geo','geoCandidates input is absent; no GEO item was invented'));
 const weeklyCapacity=Math.max(0,Math.floor(num(input.weeklyCapacity)??0)),slots=weeklyCapacity?Math.ceil(weeklyCapacity*c.geoWeeklyShare):0;if(input.weeklyCapacity===undefined)stages.push(missing('weekly-capacity','weeklyCapacity is absent; 10% GEO allocation cannot be calculated'));
 return{status:stages.some(s=>s.status==='missing-data')?'missing-data':'complete',policy:{brandExclusion:c.brandTerms,positionRange:[6,15],highImpressionsAtLeast:c.highImpressions,lowCtrAtMost:c.lowCtr,drUnder20:'require a 4-5 word commercial query',servicePageInTop3:true,externalCommercialRankRange:[5,20],weeklyGeoShare:.10},stages,gscCandidates,selected,weeklyGeo:{weeklyCapacity,slots,selected:geo.slice(0,slots)}};
}
export function renderReport(r){const a=['# X-0142 B2B SEO pilot selection report','',`Status: **${r.status}**`,'','## Input status',''];for(const s of r.stages)a.push(`- ${s.name}: ${s.status}${s.reason?` — ${s.reason}`:` (${s.count})`}`);a.push('','## Selected opportunities','');if(!r.selected.length)a.push('No opportunity passed every auditable gate. Missing input is not treated as zero or as a pass.');for(const x of r.selected)a.push(`- ${x.query} — ${x.page} (position ${x.position}, impressions ${x.impressions}, clicks ${x.clicks})`);a.push('','## Weekly GEO allocation','',`- Capacity: ${r.weeklyGeo.weeklyCapacity}`,`- GEO slots (10%): ${r.weeklyGeo.slots}`);return`${a.join('\n')}\n`}
function args(v){const o={};for(let i=0;i<v.length;i++)if(v[i].startsWith('--'))o[v[i].slice(2)]=v[i+1]&&!v[i+1].startsWith('--')?v[++i]:true;return o}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const a=args(process.argv.slice(2));if(!a.input){console.error('Usage: node seo/x0142-selector.mjs --input <input.json> [--json <result.json>] [--report <report.md>]');process.exitCode=2}else{const r=selectPilot(JSON.parse(fs.readFileSync(a.input,'utf8'))),j=`${JSON.stringify(r,null,2)}\n`;if(a.json)fs.writeFileSync(a.json,j);else process.stdout.write(j);if(a.report)fs.writeFileSync(a.report,renderReport(r))}}
