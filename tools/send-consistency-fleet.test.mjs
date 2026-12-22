import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publish, collect, writeJson, locations } from './send-consistency-fleet.mjs';

const now = Date.parse('2026-12-17T00:00:00Z');
const ago = ms => new Date(now-ms).toISOString();
function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'k075-fleet-'));
  t.after(() => fs.rmSync(home,{ recursive:true, force:true }));
  return { home, now, env:{ ORGIAST_PC:'014', ORGIAST_GB_REPORTS:path.join(home,'reports') } };
}
test('publish は直近14日と未送信のみ、本文・アカウントを公開しない', t => {
  const deps = setup(t);
  const { local, dir } = locations(deps);
  const states = ['sent','done','rejected','expired','pending'];
  writeJson(path.join(local,'reply-queue','queue.json'), { items:states.map(state => ({
    id:state, state, to:'a@example.com', subject:'S', draft:{ text:'SECRET' }, text:'SECRET',
  })) });
  fs.writeFileSync(path.join(local,'sent-registry.jsonl'), [0,1].map(i => JSON.stringify({
    at:ago(14*86400000+i), subjectHash:'hash', account:'SECRET', text:'SECRET',
  })).join('\n'));
  publish(deps);
  const raw = fs.readFileSync(path.join(dir,'014.json'),'utf8');
  assert.doesNotMatch(raw,/SECRET|text/);
  const data = JSON.parse(raw);
  assert.deepEqual(data.sentHistory,[{ at:ago(14*86400000), subjectHash:'hash' }]);
  assert.deepEqual(data.scheduledSends,[{ to:'a@example.com', subject:'S', draftId:'pending', where:'reply-queue:pending' }]);
  assert.deepEqual(data.otherDrafts,[]);
});
test('collect は26時間ちょうどを採用、超過・破損・欠落を区別し古い行を混ぜない', t => {
  const deps = setup(t);
  const { local, dir } = locations(deps);
  for (const [pc,ms] of [['014',26*3600000],['008',26*3600000+1]]) {
    writeJson(path.join(dir,pc+'.json'),{ pc,publishedAt:ago(ms),sentHistory:[{draftId:pc,text:'SECRET'}],scheduledSends:[{draftId:pc}],otherDrafts:[] });
  }
  fs.writeFileSync(path.join(dir,'009.json'),'{');
  const result = collect({ ...deps, pcMap:{ '014':{}, '008':{}, '009':{}, '010':{}, _note:'' } });
  assert.deepEqual(result.labels,['014']);
  assert.deepEqual(result.stale.sort(),['008','009']);
  assert.deepEqual(result.missing,['010']);
  assert.equal(result.checkedAt,ago(0));
  assert.deepEqual(result.sentHistory,[{draftId:'014'}]);
  assert.deepEqual(result.scheduledSends,[{draftId:'014'}]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(local,'send-consistency-fleet.json'))),result);
});
test('PC番号の優先順は環境変数、ファイル先頭行、ホスト名', t => {
  const deps = setup(t);
  const {local} = locations(deps);
  const fallback = { ...deps, env:{}, hostname:()=> 'host' };
  assert.equal(locations(fallback).pc,'host');
  fs.mkdirSync(local);
  fs.writeFileSync(path.join(local,'fleet-pc-id'),'008\r\ncomment');
  assert.equal(locations(fallback).pc,'008');
  assert.equal(locations(deps).pc,'014');
});
test('000KimPC は kim-PC.json を公開し、collect で自席が欠落しない', t => {
  const deps = { ...setup(t), env:{}, hostname:() => '000KimPC', pcMap:{ 'kim-PC':{ hostname:'000KIMPC' } } };
  assert.equal(publish(deps).pc, 'kim-PC');
  const result = collect(deps);
  assert.deepEqual(result.labels, ['kim-PC']);
  assert.deepEqual(result.missing, []);
});
test('ホスト名はキーと aliases を大小文字を無視して照合し、不一致なら元の表記を保つ', t => {
  const deps = { ...setup(t), env:{}, pcMap:{ 'test-PC':{ aliases:['OLD-DESKTOP'] } } };
  const resolve = host => locations({ ...deps, hostname:() => host }).pc;
  assert.equal(resolve('TEST-pc'), 'test-PC');
  assert.equal(resolve('Old-Desktop'), 'test-PC');
  assert.equal(resolve('Unknown-PC'), 'Unknown-PC');
});
test('初回collectは公開ファイルがなくても全PCの欠落を記録する',t=>{
  const deps=setup(t);
  const snapshot=collect({...deps,pcMap:{'014':{},_note:''}});
  assert.deepEqual(snapshot.missing,['014']);
  assert.deepEqual(snapshot.labels,[]);
});
