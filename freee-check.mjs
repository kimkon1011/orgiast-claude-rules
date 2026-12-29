import { getAccessToken } from 'file:///C:/Users/uers/.claude/nightly-repo/tools/lib/freee-auth.mjs';
import { freeeGet } from 'file:///C:/Users/uers/.claude/nightly-repo/tools/freee-query.mjs';
const t=await getAccessToken(); const c=11975741;
const all=async(p)=>{let o=[];for(let f=0;;f+=100){const j=await freeeGet(t,'/api/1/deals',{company_id:c,limit:100,offset:f,...p});o.push(...j.deals);if(j.deals.length<100)break}return o};
const inc=await all({type:'income',start_issue_date:'2025-10-01',end_issue_date:'2026-09-30'});
console.log('income',inc.length);
const txt=d=>JSON.stringify(d.details.map(x=>[x.amount,x.description]));
for(const d of inc) if(/助成|補助|給付|支援金|アソシエイト|Amazon|アマゾン|レコメンド|スコア|アフィリ/i.test(txt(d))) console.log(d.issue_date,d.amount,txt(d));
for(const [a,b] of [['2026-03-28','2026-03-28'],['2026-07-28','2026-07-28']]){const e=await all({type:'expense',start_issue_date:a,end_issue_date:b});for(const d of e) if([87120,19118].includes(d.amount)) console.log('exp',d.issue_date,d.amount,txt(d));}
