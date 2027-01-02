import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import { goalHome, readOptionalJson } from './lib/case-goals.mjs';
import { evaluateStopReport } from './lib/goal-check.mjs';
import { readSummaries, groupLatest, classify, rawSections } from './lib/work-goal.mjs';
import { readOrders, placedAtFromId } from './lib/order-parse.mjs';
import { appendOrder } from './order-append.mjs';
import { appendDriveOrder } from './lib/drive-order-append.mjs';

const atomic = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); };
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT' || e.code === 'EACCES') return ''; throw e; } };
const jst = ms => new Date(ms + 9 * 3600000).toISOString().slice(0,16);
function references(text, ids) { return ids.some(id => id && text.includes(id)); }
export function scan({ summaryDir, orderDir = summaryDir, pcs = [], now = new Date(), policy, ledger = {} } = {}) {
  const time = +now, min = time - (policy.lookbackHours ?? 72) * 3600000;
  const records = readSummaries(summaryDir, pcs).filter(r => Date.parse(r.at) <= time && Date.parse(r.at) >= min);
  const all = new Map();
  for (const pc of new Set(records.map(r => r.pc))) {
    const file = path.join(summaryDir, `summary-${pc}.md`);
    all.set(pc, rawSections(read(file), pc, fs.statSync(file).mtime).filter(s => Date.parse(s.at) <= time));
  }
  return groupLatest(records).map(record => {
    const row = { ...record, ...classify(record, time, policy) };
    const ids = [...new Set([record.orderId, record.check?.sourceOrderId].filter(Boolean))];
    const later = all.get(record.pc).filter(s => Date.parse(s.at) > Date.parse(record.at) && references(s.body, ids)).sort((a,b) => Date.parse(a.at)-Date.parse(b.at))[0];
    const orders = readOrders(read(path.join(orderDir, `order-${record.pc}.md`)));
    const subsequent = orders.find(o => !o.id.includes('-goal-continue-') && placedAtFromId(o.id) > Date.parse(record.at) && placedAtFromId(o.id) <= time && references(o.body, ids));
    if (later) row.resumed = { type: 'summary', title: later.title, line: later.line, at: later.at };
    else if (subsequent) row.resumed = { type: 'order', id: subsequent.id };
    const history = ledger[record.key]?.history ?? [];
    const issued = history.filter(h => h.type === 'continue-issued' && Date.parse(h.at) >= Date.parse(record.at) && Date.parse(h.at) <= time);
    row.issueCount = issued.length;
    if (issued.length >= policy.maxAutoContinue) row.escalate = true;
    if (issued.some(h => time - Date.parse(h.at) < policy.reissueMinutes * 60000)) row.cooldown = true;
    row.eligible = Boolean(row.kind && row.kind !== 'WAITING' && !row.resumed && !row.cooldown && !row.escalate);
    return row;
  });
}
function orderBody(rows, time) {
  const row = [...rows].sort((a,b) => Date.parse(b.at)-Date.parse(a.at))[0];
  const id = `${jst(time).replace(/[-:]/g,'').replace('T','-')}-${row.pc}-goal-continue-${createHash('sha256').update(row.key).digest('hex').slice(0,8)}`;
  const parent = row.check?.sourceOrderId || row.orderId || row.source || row.key;
  const clean = value => String(value).replace(/指示ID\s*[:：]/g, '元ID ');
  const facts = rows.map(r => `- 節ID: ${clean(r.orderId || r.key)} / 節 ${clean(r.title)} / ${r.kind} / 経過 ${Math.floor(r.elapsed)}分 / 目標 ${clean(r.goal)} / 残り ${clean(r.check?.remaining || r.remaining || '実物を確認')}`).join('\n');
  return { id, body: `## ${id}\n指示ID: ${id}\n着手前に summary-${row.pc}.md・order-${row.pc}.md の後続と実物を確かめ、既に再開・完了・承認待ちなら作業せず、summary-${row.pc}.md に「${id} は対応済み（根拠）」と1行書いて終わること。\n宛先: ${row.pc}\n案件: 目標の続行\n目標：${clean(row.goal)}（親 ${parent}）\n事実:\n${facts}\nやること: 残り工程を、止めてよい7つの理由（R-1688 の3）に当たるところまで続ける。④に当たる所はその直前まで進めて1件で承認を求め、ほかの工程は止めない。報告には【目標照合】を書く。社外送信・支払い・契約の確定・削除・権限変更は従来どおり承認ゲート。\n内部締切: ${jst(time+6*3600000).replace('T',' ')} JST\n着手したらまず summary-${row.pc}.md に本指示IDつきの着手記録を1行書く。\n` };
}
function alert(rows, now) {
  const line = r => `- ${r.escalate ? 'ESCALATE ' : ''}${r.goal} / 出典 ${r.source} / 現在地 ${r.check?.position || r.title} / 残り ${r.check?.remaining || r.remaining || ''} / ${Math.floor(r.elapsed)}分 / ${r.issuedId ? `発行済み ${r.issuedId}` : r.resumed ? `再開済み ${JSON.stringify(r.resumed)}` : r.cooldown ? '発行間隔内' : r.escalate ? '上限到達' : '未発行'}`;
  return `# 目標続行 ${now.toISOString()}\n\n## 続行対象\n${rows.filter(r => r.kind && r.kind !== 'WAITING').map(line).join('\n')}\n\n## WAITING（金さんへ出す対象）\n${rows.filter(r => r.kind === 'WAITING' && [1,2,3,4,7].includes(r.reasonCode)).map(line).join('\n')}\n`;
}
export async function run(argv, deps = {}) {
  const get = name => { const i=argv.indexOf(name); return i<0 ? undefined : argv[i+1]; };
  if (argv[0] === 'scan-text') { const result = evaluateStopReport(get('--file') ? fs.readFileSync(get('--file'),'utf8') : fs.readFileSync(0,'utf8')); console.log(JSON.stringify(result,null,2)); return result.violations.length ? 1 : 0; }
  if (argv[0] !== 'scan') throw Error('usage: goal-continue-watch.mjs scan|scan-text');
  const home=goalHome(), base=path.join(home,'gb-reports','goal-continue'), ledgerFile=path.join(base,'ledger.json');
  const policy=readOptionalJson(new URL('../config/goal-continue-policy.json',import.meta.url));
  const now=get('--now') ? new Date(get('--now')) : new Date(); if (!Number.isFinite(+now)) throw Error('日時が不正です');
  const pcs=argv.flatMap((v,i) => v==='--pc' && argv[i+1] ? [argv[i+1]] : []), summaryDir=get('--summary-dir') || path.join(home,'gb-reports'), orderDir=get('--order-dir');
  const dry=argv.includes('--dry-run'), issue=argv.includes('--issue'), write=argv.includes('--write');
  let lock;
  try {
    if ((issue || write) && !dry) {
      fs.mkdirSync(base,{recursive:true});
      const lockFile=path.join(base,'scan.lock');
      for (;;) {
        try { lock=fs.openSync(lockFile,'wx'); break; }
        catch (e) {
          if (e.code !== 'EEXIST') throw e;
          let stat;
          try { stat=fs.statSync(lockFile); } catch (err) { if (err.code === 'ENOENT') continue; throw err; }
          if (Date.now()-stat.mtimeMs <= (policy.lockStaleMinutes ?? 30)*60000) {
            console.log('実行中のためスキップ'); return 0;
          }
          try { fs.unlinkSync(lockFile); } catch (err) { if (err.code !== 'ENOENT') throw err; }
        }
      }
    }
    const ledger=read(ledgerFile) ? JSON.parse(read(ledgerFile)) : {};
    const rows=scan({summaryDir,orderDir:orderDir || path.join(home,'gb-reports'),pcs,now,policy,ledger});
    for (const row of rows) {
      const prev=ledger[row.key] || {history:[]};
      ledger[row.key]={ key:row.key,pc:row.pc,goal:row.goal,source:row.source,lastSection:{orderId:row.orderId,at:row.at,kind:row.kind || ''},status:row.status,history:prev.history || [] };
    }
    const groups = new Map();
    for (const row of rows.filter(r => r.eligible)) groups.set(row.pc, [...(groups.get(row.pc) || []), row]);
    for (const [pc, group] of groups) {
      const order=orderBody(group,+now);
      const newest = [...group].sort((a,b) => Date.parse(b.at)-Date.parse(a.at))[0];
      newest.proposedOrder=order.body;
      if (issue && !dry) {
        if (orderDir) { fs.mkdirSync(orderDir,{recursive:true}); const result=appendOrder(path.join(orderDir,`order-${pc}.md`),order.body); if (result.problems.length) throw Error(result.problems.join(' / ')); }
        else await (deps.appendDriveOrder || appendDriveOrder)({pc,block:order.body});
        for (const row of group) {
          row.issuedId=order.id; ledger[row.key].history.push({at:now.toISOString(),type:'continue-issued',detail:{orderId:order.id,sectionAt:row.at}});
        }
        atomic(ledgerFile,JSON.stringify(ledger,null,2)+'\n');
      }
    }
    if ((issue || write) && !dry) atomic(ledgerFile,JSON.stringify(ledger,null,2)+'\n');
    if ((write || issue) && !dry) { atomic(path.join(base,'ALERT.md'),alert(rows,now)); atomic(path.join(base,'last-scan.json'),JSON.stringify({at:now.toISOString(),total:rows.length,eligible:rows.filter(r=>r.eligible).length,escalate:rows.filter(r=>r.escalate).length},null,2)+'\n'); }
    console.log(JSON.stringify(rows,null,2)); return 0;
  } finally { if (lock !== undefined) { fs.closeSync(lock); fs.unlinkSync(path.join(base,'scan.lock')); } }
}
if (isEntry(import.meta.url)) { try { process.exitCode=await run(process.argv.slice(2)); } catch(e) { console.error(e.message); process.exitCode=1; } }

