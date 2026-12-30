import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectSessions } from './rule-detectors.mjs';

const registry=JSON.parse(fs.readFileSync(new URL('./rules-registry.json',import.meta.url),'utf8'));
const catalog=JSON.parse(fs.readFileSync(new URL('./automation-routes.json',import.meta.url),'utf8'));
const text='Supabase Dashboardを開いて SQL を実行してください。';
const session=sessionId=>[{sessionId,events:[{event:{type:'assistant',message:{content:[{type:'text',text}]}},ts:'2026-08-28T00:00:00.000Z'}]}];

test('セッションごとledger記録が無い応答をunrecordedSessionに数える',()=>{const result=detectSessions(session('missing'),registry,catalog,[])['handoff-quality-only'];assert.equal(result.unmeasured,1);assert.equal(result.unrecordedSession,1);});
test('同一セッションに遠い不一致recordがある応答はunmeasuredだけに数える',()=>{const ledger=[{sessionId:'recorded',verdict:'passed',excerpt:'別の応答',ts:'2026-08-27T00:00:00.000Z'}];const result=detectSessions(session('recorded'),registry,catalog,ledger)['handoff-quality-only'];assert.equal(result.unmeasured,1);assert.equal(result.unrecordedSession,0);});
test('別gateのrunner記録もセッション実行証拠としてだけ数える',()=>{const ledger=[{sessionId:'recorded',sessionEvidenceOnly:true}];const result=detectSessions(session('recorded'),registry,catalog,ledger)['handoff-quality-only'];assert.equal(result.unmeasured,1);assert.equal(result.unrecordedSession,0);assert.equal(result.bypass,0);});
