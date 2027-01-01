import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { markdown, run } from './same-route-watch.mjs';
import { extractObservation, reduceCases, planActions, renderBundle } from './lib/same-route-watch.mjs';
import { prepareOrder } from './order-append.mjs';

const read = name => fs.readFileSync(new URL(name,import.meta.url),'utf8');
const config = JSON.parse(read('../config/same-route-watch.json'));
const dir = 'fixtures/same-route-watch/';
const replay = name => read(dir+name+'.jsonl').trim().split(/\r?\n/).map(JSON.parse);
const indeed = replay('indeed-replay');
const yodo = replay('yodobashi');
const now = '2027-01-01T12:00:00Z';
const temp = () => path.join(os.tmpdir(),randomUUID()+'.json');
const reduce = (rows,state) => reduceCases(rows.map(r => extractObservation(r,config)),config,state);
const plan = (cases,state = {}) => planActions(cases,state,now,config);

test('T1 Indeed PLUS は23日に段1、24日に段2・3、1月1日に解除',() => {
  const state = {}, actions = [];
  for (const row of indeed) {
    state.cases = reduce([row],state);
    actions.push(...plan(state.cases,state));
  }
  assert.deepEqual(actions.map(a => [a.at.slice(5,10),a.level,a.type]),[
    ['12-23',1,'order-fuwa'],['12-24',2,'order-pc'],['12-24',2,'kim-inbox'],['12-24',3,'kim-inbox']
  ]);
  assert.match(actions[0].body,/retry-gate\.mjs try/);
  assert.match(actions[1].body,/^---\n## 指示 (\S+)（same-route-watch）\n指示ID: \1\n/);
  assert.ok(prepareOrder(actions[1].body).orderId);
  assert.match(actions[3].line,/事故候補.*同じ経路3日/);
  assert.equal(state.cases.length,1);
  assert.equal(state.cases[0].status,'resolved');
  assert.equal(state.cases[0].reason,'経路変更');
  assert.deepEqual(plan(state.cases),[]);
});

test('T2 共通リストは30・31・45だけ。翌日分は元の3行の日付だけを1日進めて作成',() => {
  const rows = markdown(read(dir+'open-work-rows.md'),2026,'shared');
  assert.equal(rows.length,8);
  const cases = reduce(rows);
  assert.deepEqual(cases.map(c => [c.targetKey,c.level]),[['EOラーニング',1],['インスタベース',1],['#45',1]]);
  assert.equal(plan(cases).length,3);
  assert.ok(cases.every(c => c.route === 'fuwa-cloud-browser'));
  assert.ok(renderBundle(cases,now).trim().split('\n').length <= 1+4*cases.length);
});

test('T3 同日2回のAccess Denied',() => {
  assert.equal(reduce(yodo)[0].level,1);
  assert.equal(plan(reduce(yodo)).length,1);
});

test('T4 経路変更・完了・同日503は上げない',() => {
  for (const change of [{sender:'グロボ'},{text:yodo[1].text+' 解消'}]) {
    const cases = reduce([yodo[0],{...yodo[1],...change}]);
    assert.equal(cases[0].status,'resolved');
    assert.deepEqual(plan(cases),[]);
  }
  const transient = yodo.map(r => ({...r,text:'ヨドバシ 503'}));
  assert.equal(reduce(transient)[0].level,0);
  assert.equal(reduce([...transient,{...transient[1],at:'2026-12-11T00:00:00+09:00'}])[0].level,1);
});

test('T5 同じ履歴を再読しても加算・再発行しない',() => {
  const state = {cases:reduce(indeed.slice(0,-1))};
  assert.equal(plan(state.cases,state).length,4);
  const again = reduce(indeed.slice(0,-1),state);
  assert.deepEqual(again,state.cases);
  assert.deepEqual(plan(again,state),[]);
});

test('T6 CLI --dry-run はファイルを作らずJSONを返す',() => {
  for (const [option,name,levels] of [['--file','open-work-rows.md',[1,1,1]],['--replay','indeed-replay.jsonl',[3]]]) {
    const state = temp();
    const result = spawnSync(process.execPath,['same-route-watch.mjs',option,dir+name,'--year','2026','--dry-run','--state',state,'--now',now],
      {cwd:fileURLToPath(new URL('.',import.meta.url)),encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    const json = JSON.parse(result.stdout);
    assert.deepEqual(json.cases.map(c => c.level),levels);
    assert.equal(json.actions.length,option === '--file' ? 3 : 4);
    assert.equal(fs.existsSync(state),false);
  }
});

test('年なし段落、保存ログイン、URLのクエリ除外、数字中の404を除外',() => {
  const [row] = markdown('12/10 08:16 011のClaude Code 自動入力\nhttps://test.example/a?token=private 403',2026,'memo');
  const o = extractObservation(row,config);
  assert.equal(o.day,'2026-12-10');
  assert.equal(o.targetKey,'test.example/a');
  assert.equal(o.route,'claude-code-011+saved-login');
  assert.equal(extractObservation({...row,text:'Amazon 1404123'},config),null);
});

test('Beeper不達と入力0件を区別（通信なし）',async () => {
  for (const fail of [true,false]) {
    let json;
    const code = await run({'dry-run':true,state:temp(),now},{log:s => { json = JSON.parse(s); },
      listChats:async () => { if (fail) throw Error('offline'); return {items:[]}; }});
    assert.equal(code,0);
    assert.equal(json.core,fail ? 'skipped' : 'ran');
    if (!fail) assert.equal(json.note,'input0');
  }
});
test('解除後に再発した案件は、過去の完了報告を再読しても解除しない',() => {
  const rows = [yodo[0],{...yodo[1],text:'ヨドバシ 解消'},
    {...yodo[0],at:'2026-12-11T09:00:00+09:00',ref:'new'}];
  const cases = reduce(rows);
  assert.deepEqual(cases.map(c => c.status),['resolved','open']);
  assert.deepEqual(reduce(rows,{cases}),cases);
});

test('Muse のページ境界の重複と本人の発言を除く（通信なし）',async () => {
  let json;
  const chat = {id:'m',title:'ふわ',network:'Muse',lastActivity:now,participants:[{id:'@muse_assistant=x'}]};
  const msg = {id:'one',timestamp:now,text:'Amazon 404',senderName:'ふわ'};
  await run({'dry-run':true,now,state:temp()},{
    log:s => { json = JSON.parse(s); },listChats:async () => ({items:[chat]}),
    listMessages:async (_,q) => q.cursor ? {items:[msg,{...msg,id:'me',isSender:true}]} :
      {items:[msg],hasMore:true,oldestCursor:'before'}
  });
  assert.equal(json.input,1);
  assert.equal(json.cases[0].level,0);
  assert.deepEqual(json.actions,[]);
});
