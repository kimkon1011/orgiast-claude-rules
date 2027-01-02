import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { evaluateStopReport, parseGoalChecks } from './lib/goal-check.mjs';

test('事故報告の残り工程を検出する', () => {
  const result = evaluateStopReport(fs.readFileSync(new URL('./fixtures/work-stop/incident-0822.md', import.meta.url), 'utf8'));
  for (const name of ['Booking.com', '楽天Oyado', 'Airbnb', '委任の範囲']) assert.ok(result.violations.some(v => v.sentence.includes(name)), name);
});
test('目標照合を読む', () => {
  const input = '【目標照合】\n目標: 掲載（出典: 20270101-2030-015）\n現在地: 入力中\n残り: 登録\n止める理由: なし（続行中）\n次の作業: 015 2027-01-02 12:00';
  const [check] = parseGoalChecks(input);
  assert.equal(check.goal, '掲載'); assert.equal(check.errors.length, 0); assert.equal(evaluateStopReport(input).violations.length, 0);
});
test('事故説明や引用を検出しない', () => {
  assert.equal(evaluateStopReport('## 真因\n登録の手前で止めた。\n## 引用\n> 登録の手前で止めた。').violations.length, 0);
});
import { mkdtempSync, writeFileSync, readFileSync, appendFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { regexJudge } from './lib/ask-classifier.mjs';
import { readOrders } from './lib/order-parse.mjs';

const fixture = name => fs.readFileSync(new URL(`./fixtures/work-stop/${name}`, import.meta.url),'utf8');
const check = (reason, next='015 2027-01-02 12:00', remaining='登録') => `【目標照合】\n目標: 掲載（出典: 20270101-2030-015）\n現在地: 入力\n残り: ${remaining}\n止める理由: ${reason}\n次の作業: ${next}`;
test('事故と状態報告を検出し、正当な承認待ちと続行中は通す', () => {
  assert.ok(evaluateStopReport(fixture('incident-2030.md')).violations.length);
  for (const s of ['Booking.com は掲載登録の最初の画面で止まっています。','Airbnb はホスト登録の開始前です。','楽天Oyado は許可書面の提出前で止まっています。']) assert.ok(evaluateStopReport(s).violations.length);
  assert.ok(evaluateStopReport(check('委任の範囲外')).violations.some(x=>x.kind==='STOP_WITHOUT_REASON'));
  for (const r of ['なし（続行中）','④ 契約の確定。⑦ 金さんの判断','④ 公開の確定']) assert.equal(evaluateStopReport(check(r)).violations.length,0,r);
  assert.ok(evaluateStopReport(check('⑥ 先方の返信待ち','担当 015')).violations.some(x=>x.kind==='INVALID_GOAL_CHECK'));
  assert.ok(regexJudge('Booking.com は掲載登録の最初の画面で止まっています。').items.some(x=>x.kind==='STOP_AS_STATUS' && x.hard && x.need==='action'));
});
test('引用・仮定・完了・指示は除外し、実記録の検出行を固定', () => {
  for (const s of ['```\n登録の手前で止めた。\n```','> 登録の手前で止めた。','登録の手前で止めていない。','掲載完了まで進み、登録の手前で止めた報告を解消した。','止めた場合は再開。','## やること\n登録の手前で止めた。']) assert.equal(evaluateStopReport(s).violations.length,0,s);
  const v=evaluateStopReport(fs.readFileSync(new URL('./fixtures/send-timing/summary-015-head1500.md',import.meta.url),'utf8')).violations;
  assert.deepEqual(v.map(x=>x.line),[82,83,85,89,443]);
});
test('CLI の時刻、後続ID、発行、重複、完了と期限切れ', () => {
  const dir=mkdtempSync(path.join(os.tmpdir(),'goal-watch-'));
  try {
    const reports=path.join(dir,'reports'); fs.mkdirSync(reports);
    const summary=path.join(reports,'summary-015.md');
    writeFileSync(summary,`## 指示ID: 20270102-0822-015-test（2027-01-02 08:3x〜08:5x JST）\n${fixture('incident-0822.md').replace(/^## [^\n]*\n/, '')}`);
    const run=(time,...args)=>spawnSync(process.execPath,['tools/goal-continue-watch.mjs','scan','--summary-dir',reports,'--order-dir',reports,'--pc','015','--now',`2027-01-02T${time}:00+09:00`,...args],{encoding:'utf8',env:{...process.env,ORGIAST_HOME:dir}});
    let result=run('09:39','--dry-run'); assert.equal(result.status,0,result.stderr); assert.equal(JSON.parse(result.stdout).filter(r=>r.eligible).length,0);
    result=run('10:00','--dry-run'); assert.equal(JSON.parse(result.stdout).filter(r=>r.eligible).length,1);
    result=run('10:00','--issue','--write'); assert.equal(result.status,0,result.stderr);
    const order=readFileSync(path.join(reports,'order-015.md'),'utf8'); assert.equal(readOrders(order).length,1); assert.match(order,/目標：/); assert.match(order,/親 /);
    result=run('10:00','--issue'); assert.equal(result.status,0,result.stderr); assert.equal(readFileSync(path.join(reports,'order-015.md'),'utf8'),order);
    appendFileSync(summary,`\n## 指示ID: 20270102-1100-015-finished（2027-01-02 11:00 JST）\n${check('なし','015 2027-01-02 12:00','なし').replace('20270101-2030-015','20270102-0822-015-test')}\n`);
    result=run('11:05','--dry-run'); assert.equal(JSON.parse(result.stdout).filter(r=>r.eligible).length,0);
    writeFileSync(summary,`## 指示ID: 20270102-0822-015-wait（2027-01-02 08:00 JST）\n${check('⑥ 先方の返信待ち','015 2027-01-02 09:00')}\n`);
    result=run('10:00','--dry-run'); assert.equal(JSON.parse(result.stdout)[0].kind,'REASON_OVERDUE');
    writeFileSync(summary,`## 指示ID: 20270102-0822-015-wait（2027-01-02 08:00 JST）\n${check('④ 契約の確定')}\n`);
    result=run('10:00','--dry-run'); assert.equal(JSON.parse(result.stdout)[0].kind,'WAITING');
    const text=spawnSync(process.execPath,['tools/goal-continue-watch.mjs','scan-text'],{input:'登録の手前で止めた。',encoding:'utf8'}); assert.equal(text.status,1);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

import { scan, run as watchRun } from './goal-continue-watch.mjs';
const policy = JSON.parse(fs.readFileSync(new URL('../config/goal-continue-policy.json', import.meta.url)));
const sec = (id, time, body) => `## 指示ID: ${id}（2027-01-02 ${time} JST）\n${body}\n`;
test('発行3回の上限、節更新によるリセット、完了', () => {
  const dir=mkdtempSync(path.join(os.tmpdir(),'goal-limit-'));
  try {
    const reports=path.join(dir,'reports'); fs.mkdirSync(reports);
    const file=path.join(reports,'summary-015.md'), orders=path.join(reports,'order-015.md');
    const id='20270102-0822-015-test';
    writeFileSync(file,sec(id,'08:59',fixture('incident-0822.md').replace(/^## [^\n]*\n/,'')));
    const old='## 20270101-0900-015-old\n指示ID: 20270101-0900-015-old\n内容: 既存\n'; writeFileSync(orders,old);
    const run=(time,...args)=>spawnSync(process.execPath,['tools/goal-continue-watch.mjs','scan','--summary-dir',reports,'--order-dir',reports,'--pc','015','--now',`2027-01-02T${time}:00+09:00`,...args],{encoding:'utf8',env:{...process.env,ORGIAST_HOME:dir}});
    for (const time of ['10:00','13:00','16:00']) { const r=run(time,'--issue'); assert.equal(r.status,0,r.stderr); }
    const before=readFileSync(orders,'utf8'); assert.equal(readOrders(before).length,4); assert.ok(readOrders(before).some(o=>o.id==='20270101-0900-015-old'));
    assert.match(before,/既に再開・完了・承認待ちなら/); assert.match(before,/対応済み/);
    const fourth=run('19:00','--issue'); assert.equal(fourth.status,0,fourth.stderr); assert.equal(readFileSync(orders,'utf8'),before);
    assert.match(readFileSync(path.join(dir,'gb-reports','goal-continue','ALERT.md'),'utf8'),/ESCALATE/);
    appendFileSync(file,sec('20270102-1930-015-new','19:30',check('委任の範囲外','015 2027-01-02 22:00').replace('20270101-2030-015',id)));
    let rows=JSON.parse(run('21:00','--dry-run').stdout); assert.equal(rows[0].issueCount,0); assert.equal(rows[0].eligible,true);
    appendFileSync(file,sec('20270102-2130-015-done','21:30',check('なし','015 2027-01-02 22:00','なし').replace('20270101-2030-015',id)));
    rows=JSON.parse(run('22:00','--dry-run').stdout); assert.equal(rows[0].status,'done'); assert.equal(rows[0].eligible,false);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test('後続orderの種類と複数目標のまとめ、待機理由', () => {
  const dir=mkdtempSync(path.join(os.tmpdir(),'goal-group-'));
  try {
    const a='20270102-0822-015-a', b='20270102-0830-015-b';
    const body=fixture('incident-0822.md').replace(/^## [^\n]*\n/,'');
    const file=path.join(dir,'summary-015.md'), orders=path.join(dir,'order-015.md');
    writeFileSync(file,sec(a,'08:40',body)+sec(b,'08:50',body));
    const opts={summaryDir:dir,orderDir:dir,pcs:['015'],now:new Date('2027-01-02T10:00:00+09:00'),policy};
    writeFileSync(orders,`## 20270102-0900-015-goal-continue-abc\n指示ID: 20270102-0900-015-goal-continue-abc\n親 ${a}\n`);
    let rows=scan(opts); assert.equal(rows.length,2); assert.ok(rows.every(r=>r.eligible));
    appendFileSync(orders,`\n## 20270102-0910-015-other\n指示ID: 20270102-0910-015-other\n親 ${a}\n`);
    rows=scan(opts); assert.equal(rows.find(r=>r.key===a).resumed.type,'order'); assert.equal(rows.find(r=>r.key===b).eligible,true);
    writeFileSync(orders,''); appendFileSync(file,sec('20270102-0920-015-later','09:20',`親 ${a} を再開した`));
    rows=scan(opts); assert.equal(rows.find(r=>r.key===a).resumed.type,'summary'); assert.equal(rows.find(r=>r.key===b).eligible,true);
    for (const reason of ['① 本人のログイン','② 支払いの承認','③ 社外送信の最終OK','④ 契約の確定','⑦ 金さんの判断']) {
      writeFileSync(file,sec(a,'08:00',check(reason))); const [row]=scan(opts); assert.equal(row.kind,'WAITING',reason); assert.equal(row.eligible,false);
    }
    writeFileSync(file,sec(a,'08:00',check('⑥ 先方の返信待ち','015 2027-01-02 09:00'))); assert.equal(scan(opts)[0].kind,'REASON_OVERDUE');
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test('同一PCの2目標は1指示と各目標の履歴、Driveスタブにも同じ本文', async () => {
  const dir=mkdtempSync(path.join(os.tmpdir(),'goal-drive-')), previous=process.env.ORGIAST_HOME;
  try {
    process.env.ORGIAST_HOME=dir; const reports=path.join(dir,'reports'); fs.mkdirSync(reports);
    const a='20270102-0822-015-a', b='20270102-0830-015-b', body=fixture('incident-0822.md').replace(/^## [^\n]*\n/,'');
    writeFileSync(path.join(reports,'summary-015.md'),sec(a,'08:40',body)+sec(b,'08:50',body));
    const calls=[]; const oldLog=console.log; console.log=()=>{};
    try { assert.equal(await watchRun(['scan','--summary-dir',reports,'--pc','015','--now','2027-01-02T10:00:00+09:00','--issue'],{appendDriveOrder: async args=>calls.push(args)}),0); } finally { console.log=oldLog; }
    assert.equal(calls.length,1); assert.equal(`order-${calls[0].pc}.md`,'order-015.md'); assert.match(calls[0].block,new RegExp(a)); assert.match(calls[0].block,new RegExp(b)); assert.equal(readOrders(calls[0].block).length,1);
    const ledger=JSON.parse(readFileSync(path.join(dir,'gb-reports','goal-continue','ledger.json'),'utf8')); assert.equal(ledger[a].history.length,1); assert.equal(ledger[b].history.length,1); assert.equal(ledger[a].history[0].detail.orderId,ledger[b].history[0].detail.orderId);
    const localHome=path.join(dir,'local'); process.env.ORGIAST_HOME=localHome;
    const result=spawnSync(process.execPath,['tools/goal-continue-watch.mjs','scan','--summary-dir',reports,'--order-dir',reports,'--pc','015','--now','2027-01-02T10:00:00+09:00','--issue'],{encoding:'utf8',env:{...process.env,ORGIAST_HOME:localHome}});
    assert.equal(result.status,0,result.stderr); const local=readOrders(readFileSync(path.join(reports,'order-015.md'),'utf8')); assert.equal(local.length,1); assert.ok(local[0].body.includes(a) && local[0].body.includes(b));
  } finally { if(previous===undefined) delete process.env.ORGIAST_HOME; else process.env.ORGIAST_HOME=previous; rmSync(dir,{recursive:true,force:true}); }
});


test('表の停止理由に続く待機だけを除外し、将来の工程は検出する', () => {
  const header = '| 案件 | 残り工程 | 状態 |\n| --- | --- | --- |\n';
  for (const reason of ['契約で止めている','承認待ち','判断待ち','本人確認待ち','本人のログイン待ち','支払い待ち','公開は押さない','掲載を押さない','接続の後']) {
    assert.equal(evaluateStopReport(header + '| 案件 | 登録 | ' + reason + ' |').hits.length, 0, reason);
  }
  for (const value of ['登録 → 本人確認 → 公開','契約の確定に進む','登録']) {
    assert.equal(evaluateStopReport(header + '| 案件 | ' + value + ' | 作業可能 |').hits.length, 1, value);
  }
  const hits=evaluateStopReport(fixture('incident-0822.md')).violations;
  for (const name of ['Booking.com','楽天Oyado','Airbnb']) assert.ok(hits.some(v=>v.sentence.startsWith('| ' + name + ' |')),name);
  for (const name of ['Expedia','Agoda']) assert.ok(!hits.some(v=>v.sentence.startsWith('| ' + name + ' |')),name);
});
test('古いロックは取り直し、新しいロックは正常終了でスキップする', () => {
  const dir=mkdtempSync(path.join(os.tmpdir(),'goal-lock-'));
  try {
    const reports=path.join(dir,'reports'), base=path.join(dir,'gb-reports','goal-continue');
    fs.mkdirSync(reports); fs.mkdirSync(base,{recursive:true});
    const lock=path.join(base,'scan.lock'); writeFileSync(lock,'old');
    const run=()=>spawnSync(process.execPath,['tools/goal-continue-watch.mjs','scan','--summary-dir',reports,'--write'],{encoding:'utf8',env:{...process.env,ORGIAST_HOME:dir}});
    const old=new Date(Date.now()-31*60000); fs.utimesSync(lock,old,old);
    let result=run(); assert.equal(result.status,0,result.stderr); assert.ok(fs.existsSync(path.join(base,'last-scan.json'))); assert.ok(!fs.existsSync(lock));
    fs.unlinkSync(path.join(base,'last-scan.json')); writeFileSync(lock,'active');
    result=run(); assert.equal(result.status,0,result.stderr); assert.match(result.stdout,/実行中のためスキップ/); assert.ok(!fs.existsSync(path.join(base,'last-scan.json'))); assert.equal(readFileSync(lock,'utf8'),'active');
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('道具や接続の障害による停止は残工程の違反にしない', () => {
  for (const marker of ['401', '500', 'エラー', '障害', '落ち', 'タイムアウト', '上限', '認証切れ', 'ログイン切れ', '接続できない', 'Codex', 'Claude', 'Gemini', 'API', 'CLI', 'PC', 'サーバー']) {
    assert.equal(evaluateStopReport(`${marker} で止まっています。`).violations.length, 0, marker);
  }
  assert.equal(evaluateStopReport('Codex は401で止まっています').violations.length, 0);
  assert.equal(evaluateStopReport('Codex は401で止まっています。登録の画面で止まっています。').violations.length, 1);
});
