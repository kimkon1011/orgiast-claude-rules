import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {convergeRuleNotices, sha256, RULES_NOTICE, missingParagraphs} from './rules-canon.mjs';
import {enqueueLimit,tick,queueDir} from './usage-reset-resume.mjs';
import {listItems} from './kim-inbox.mjs';
import {sweepCases} from './lib/case-limit-resume.mjs';
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'codex2-'));
const write=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s);};
test('paragraph coverage is exact, not a substring of another rule',()=>{
 assert.deepEqual(missingParagraphs('必ず確認する','毎回必ず確認すること'),['必ず確認する']);
 assert.deepEqual(missingParagraphs('必ず確認する','<a id="rule-abc123"></a>\n<!-- rule-block:abc123 -->\n必ず確認する\n<!-- end-rule-block -->\n'),[]);
});
test('explicit source lists never replace historical memory backups',()=>{
 const home=temp(),repo=temp(),relative='.claude/projects/a/memory/.memory-body-backup-20260828/a.md',original='原文\n';
 write(path.join(home,relative),original);write(path.join(repo,'RULES-MASTER.md'),original);
 write(path.join(repo,'config/rules-source-map.json'),JSON.stringify({sources:[{sha256:sha256(original)}]}));
 assert.deepEqual(convergeRuleNotices({home,repo,only:[relative]}).pending,[relative]);
 assert.equal(fs.readFileSync(path.join(home,relative),'utf8'),original);
});
test('source-map hash alone cannot erase a paragraph absent from master',()=>{
 const home=temp(),repo=temp(),original='固有の段落\n';
 write(path.join(home,'AGENTS.md'),original);
 write(path.join(repo,'RULES-MASTER.md'),'別の段落\n');
 write(path.join(repo,'config/rules-source-map.json'),JSON.stringify({sources:[{sha256:sha256(original)}]}));
 const result=convergeRuleNotices({home,repo,only:['AGENTS.md'],pc:'000'});
 assert.deepEqual(result.pending,['AGENTS.md']);assert.equal(fs.readFileSync(path.join(home,'AGENTS.md'),'utf8'),original);
 write(path.join(repo,'RULES-MASTER.md'),'# 正本\n\n固有の段落\n');
 assert.deepEqual(convergeRuleNotices({home,repo,only:['AGENTS.md'],pc:'000'}).changed,['AGENTS.md']);
 assert.equal(fs.readFileSync(path.join(repo,'archive/rules-sources-20261203/000/AGENTS.md'),'utf8'),original);
 assert.equal(fs.readFileSync(path.join(home,'.claude/backups/rules-canon',sha256(original),'AGENTS.md'),'utf8'),original);
 assert.equal(fs.readFileSync(path.join(home,'AGENTS.md'),'utf8'),RULES_NOTICE);
 assert.throws(()=>convergeRuleNotices({home,repo,only:['../outside']}),/Invalid/);
});
test('six-hour quota notification persists to both real local inbox and fuwa file once',async()=>{
 const home=temp(),now=Date.now();
 const job=enqueueLimit({executable:process.execPath,prompt:'dummy blocked',cwd:home,error:'HTTP 429'},{home,now});
 const options={home,now:now+6*3600000,execute:()=>{throw Error('must not launch');},reset:async()=>null};
 await tick(options);await tick({...options,now:options.now+1});
 assert.equal(JSON.parse(fs.readFileSync(path.join(queueDir(home),job.id+'.json'))).state,'pending');
 const inbox=listItems(home,{}).filter(r=>r.source==='usage-reset-resume');assert.equal(inbox.length,1);
 assert.match(inbox[0].text,/6時間未再開/);
 assert.equal(JSON.parse(fs.readFileSync(path.join(home,'.claude/fuwa-handoff',`stalled-usage-${job.id}.json`))).id,job.id);
});
test('six-hour case notification persists to real local inbox and fuwa file without launching',async()=>{
 const home=temp(),now=Date.now(),dir=path.join(home,'gb-reports/dummy');
 write(path.join(dir,'run-cc.ps1'),'Write-Output dummy');write(path.join(dir,'EXIT.txt'),'429');
 fs.utimesSync(path.join(dir,'EXIT.txt'),new Date(now-7*3600000),new Date(now-7*3600000));
 const options={home,now,dryRun:false,enabled:true,isAlive:()=>false,processes:[],launch:()=>{throw Error('must not launch');}};
 assert.equal((await sweepCases(options))[0].action,'waiting');await sweepCases(options);
 assert.equal(listItems(home,{}).filter(r=>r.source==='usage-reset-resume').length,1);
 assert.equal(fs.readdirSync(path.join(home,'.claude/fuwa-handoff')).length,1);
});
test('notification failure cannot prevent a due case from resuming',async()=>{
 const home=temp(),now=Date.now(),dir=path.join(home,'gb-reports/dummy');
 write(path.join(dir,'run-cc.ps1'),'Write-Output dummy');write(path.join(dir,'EXIT.txt'),'429');
 write(path.join(dir,'claude.log'),`resetAt: ${new Date(now-3600000).toISOString()}`);
 fs.utimesSync(path.join(dir,'EXIT.txt'),new Date(now-7*3600000),new Date(now-7*3600000));
 let launched=0;
 const rows=await sweepCases({home,now,dryRun:false,enabled:true,isAlive:()=>false,processes:[],notify:async()=>{throw Object.assign(Error('fixture'),{code:'EACCES'});},launch:async()=>{launched++;return {pid:12345};}});
 assert.equal(launched,1);assert.ok(rows.some(r=>r.action==='resumed'));assert.ok(rows.some(r=>r.action==='notification-failed'));
 const file=fs.readdirSync(path.join(home,'.claude/fuwa-handoff'))[0];
 assert.equal(JSON.parse(fs.readFileSync(path.join(home,'.claude/fuwa-handoff',file))).notificationError,'EACCES');
});
test('quota notification failure is recorded and retried without aborting the sweep',async()=>{
 const home=temp(),now=Date.now();
 const job=enqueueLimit({executable:process.execPath,prompt:'notify failure',cwd:home,error:'HTTP 429'},{home,now});
 const opts={home,now:now+7*3600000,reset:async()=>null,notify:async()=>{throw Object.assign(Error('fixture'),{code:'EACCES'});}};
 const failed=await tick(opts);assert.equal(failed.results[0].notificationError,'EACCES');assert.equal(failed.results[0].alerted,false);
 let retries=0;await tick({...opts,now:opts.now+1,notify:async()=>{retries++;}});assert.equal(retries,1);
 assert.ok(JSON.parse(fs.readFileSync(path.join(queueDir(home),job.id+'.json'))).alertedAt);
});
