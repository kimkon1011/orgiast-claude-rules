import { readHookSettings } from './fixtures/read-hook-settings.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { rolloutMode, applyGatePolicy, remedyStatus, reportGate } from './gate-runtime.mjs';
import { runHook, wrapRegisteredGates } from './gate-hook-runner.mjs';
import { repoDir, toolsDir } from './gate-contracts.mjs';
const DAY=86400000;
const KEEP_DENY_FILE = path.join(repoDir, 'config', 'gate-keep-deny.json');
process.env.ORGIAST_GATE_KEEP_DENY_FILE = path.join(os.tmpdir(), 'orgiast-gate-runtime-tests-missing-keep-deny.json');
test('KEEP_DENYだけdenyを維持し、それ以外と未登録ゲートを常にwarnへ格下げする', t => {
  const home = temp(t);
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'rule-enforcement.json'), JSON.stringify({
    'repair-failed-lane-first': { mode: 'block' },
  }));
  const names = ['mail-send-approval-gate', 'seat-name-gate', 'progress-handoff-check',
    'claim-gate-stop', 'user-code-input-gate', 'lane-abandonment-gate'];
  const manifest = { pilotHosts: ['test-PC'], gates: Object.fromEntries(names.map(name => [name, { rollout: 'deny', legacy: true }])) };
  const options = { home, manifest, hostname: 'test-PC', keepDenyFile: KEEP_DENY_FILE };
  assert.equal(rolloutMode('mail-send-approval-gate', options), 'deny');
  for (const name of names.slice(1)) assert.equal(rolloutMode(name, options), 'warn', name);
  assert.equal(rolloutMode('unregistered-gate', options), 'warn');
});

test('KEEP_DENYでkim-PCのLINE一斉配信と使い捨てスクリプト送信の拒否を維持する', async t => {
  const home = temp(t);
  const policyOptions = { home, hostname: 'kim-PC', keepDenyFile: KEEP_DENY_FILE, notify: async () => ({ delivered: 'dm' }) };
  fs.writeFileSync(path.join(home, 'send.mjs'), "fetch('https://api.line.me/v2/bot/message/push');");
  for (const [name, command] of [
    ['pretooluse-line-broadcast-guard', 'curl https://api.line.me/v2/bot/message/broadcast'],
    ['oneoff-send-gate', 'node send.mjs'],
  ]) {
    const raw = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: home, tool_input: { command } });
    const result = await runHook(path.join(toolsDir, name + '.mjs'), raw, { policyOptions });
    assert.equal(rolloutMode(name, policyOptions), 'deny', name);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny', name);
  }
});

test('KEEP_DENY設定が読めない場合は従来のrollout判定へ戻る', t => {
  const home = temp(t);
  const missing = path.join(home, 'missing-gate-keep-deny.json');
  const manifest = { gates: { 'seat-name-gate': { rollout: 'deny', legacy: true } } };
  assert.equal(rolloutMode('seat-name-gate', { home, manifest, keepDenyFile: missing }), 'deny');
});

test('tool-stall-park-gateの配布契約は7日後にdenyへ昇格する', t => {
  const home = temp(t);
  const manifest = JSON.parse(fs.readFileSync(path.join(toolsDir, 'gate-rollout-manifest.json'), 'utf8'));
  const name = 'tool-stall-park-gate', first = Date.parse('2026-12-12T12:00:00Z');
  assert.equal(manifest.gates[name].denyAfter, '2026-12-19T12:00:00Z');
  assert.equal(rolloutMode(name, { home, manifest, hostname: 'member-PC', now: first }), 'warn');
  assert.equal(rolloutMode(name, { home, manifest, hostname: 'member-PC', now: first + 7 * DAY - 1 }), 'warn');
  assert.equal(rolloutMode(name, { home, manifest, hostname: 'member-PC', now: first + 7 * DAY }), 'deny');
});
const start=Date.parse('2026-10-09T00:00:00Z');
const contract={name:'new-gate',remedies:[{kind:'keyserve-key',ref:'example.env#KEY'}]};
function temp(t){const h=fs.mkdtempSync(path.join(os.tmpdir(),'gate-runtime-'));t.after(()=>fs.rmSync(h,{recursive:true,force:true}));return h;}
const manifest={pilotHosts:['kim-PC'],gates:{'new-gate':{rollout:'deny',distributedAt:new Date(start).toISOString(),denyAfter:new Date(start+7*DAY).toISOString()},old:{rollout:'deny',legacy:true}}};
test('rollout covers pilot, seven day boundary, late arrivals, missing manifest and legacy',t=>{
 const home=temp(t),opts={home,manifest,hostname:'member',now:start};
 assert.equal(rolloutMode('old',opts),'deny');
 assert.equal(rolloutMode('new-gate',{...opts,hostname:'kim-PC'}),'deny');
 assert.equal(rolloutMode('new-gate',opts),'warn');
 assert.equal(rolloutMode('new-gate',{...opts,now:start+7*DAY-1}),'warn');
 assert.equal(rolloutMode('new-gate',{...opts,now:start+7*DAY}),'deny');
 assert.equal(rolloutMode('new-gate',{...opts,home:temp(t),now:start+30*DAY}),'warn');
 assert.equal(rolloutMode('unknown',opts),'warn');
 assert.equal(rolloutMode('new-gate',{...opts,manifest:{gates:{'new-gate':{rollout:'deny',distributedAt:'bad',denyAfter:'bad'}}},now:start+90*DAY}),'warn');
});
test('a declared key is fetched once, merged, rechecked, and actual success passes',async t=>{
 const home=temp(t); let refreshes=0,retries=0,notices=0;
 const value=await applyGatePolicy(contract,{decision:'block',reason:'missing'}, {home,manifest,now:start,hostname:'member',refresh:async()=>{refreshes++;fs.mkdirSync(path.join(home,'.claude'),{recursive:true});fs.writeFileSync(path.join(home,'.claude/example.env'),'KEY=private-value\n');},retry:()=>{retries++;return {decision:'pass'};},notify:async()=>{notices++;return {delivered:'dm'};}});
 assert.equal(value.decision,'pass');assert.equal(refreshes,1);assert.equal(retries,1);assert.equal(notices,0);
});
test('fetch failure retains denial on legacy gates and reports only key names/status',async t=>{
 const home=temp(t);let count=0,line='';
 const c={...contract,name:'old'};
 const value=await applyGatePolicy(c,{decision:'block',reason:'secret-url-must-not-be-reported'}, {home,manifest,refresh:async()=>{count++;throw Error('private');},notify:async s=>{line=s;return {delivered:'dm'};}});
 assert.equal(value.decision,'block');assert.equal(count,1);assert.match(value.reason,/onboarding-sync/);assert.match(line,/example.env#KEY:missing/);assert.doesNotMatch(line,/private|secret-url/);
});
test('retrieval alone does not bypass missing application setup',async t=>{
 const home=temp(t);let retries=0;
 const value=await applyGatePolicy({...contract,name:'old'},{decision:'block',reason:'form absent'}, {home,manifest,refresh:async()=>{},retry:()=>{retries++;return {decision:'block',reason:'install form'};},notify:async()=>({delivered:'dm'})});
 assert.equal(retries,1);assert.equal(value.decision,'block');assert.match(value.reason,/install form/);
});
test('a retry that changes denial to a warning still reports the warning',async t=>{
 const home=temp(t);let line='';
 const value=await applyGatePolicy({...contract,name:'old'},{decision:'block',reason:'missing'}, {home,manifest,refresh:async()=>{},retry:()=>({decision:'warn',reason:'remaining advice'}),notify:async s=>{line=s;return {delivered:'dm'};}});
 assert.equal(value.decision,'warn');assert.match(line,/verdict=warn/);
});
test('standalone Stop warnings stay visible and use the common reporting path',async t=>{
 for(const output of [{decision:'warn',reason:'advice'},{systemMessage:'advice'}]) {
  const home=temp(t),file=path.join(home,'old.mjs');let line='';
  fs.writeFileSync(file,`export const GATE_CONTRACT = ${JSON.stringify({name:'old',remedies:[{kind:'command',ref:'node --version'}]})};\nconsole.log(${JSON.stringify(JSON.stringify(output))});\n`);
  const result=await runHook(file,'{"hook_event_name":"Stop"}',{policyOptions:{home,manifest,notify:async s=>{line=s;return {delivered:'dm'};}}});
  assert.match(JSON.parse(result.stdout).systemMessage,/advice/);assert.match(line,/verdict=warn/);assert.equal(result.status,0);
 }
});
test('report deduplication is atomic per PC/gate/day, values never transmitted',async t=>{
 const home=temp(t);let calls=0;const opts={home,hostname:'member',now:start,notify:async line=>{calls++;assert.equal(line.split('\n').length,1);return {delivered:'dm'};}};
 await Promise.all(Array.from({length:8},()=>reportGate(contract,'warn',remedyStatus(contract,{home}),opts)));
 assert.equal(calls,1);
 await reportGate(contract,'deny',[],{...opts,now:start+DAY});assert.equal(calls,2);
 await reportGate(contract,'warn',[],{...opts,hostname:'other'});assert.equal(calls,3);
});
test('new and existing registration migrate to wrapper idempotently, unrelated hooks preserved',t=>{
 for(const existing of [false,true]) {
  const home=temp(t),file=path.join(home,'.claude/settings.json');fs.mkdirSync(path.dirname(file),{recursive:true});
  if(existing) fs.writeFileSync(file,JSON.stringify({hooks:{PreToolUse:[{matcher:'Bash|PowerShell',hooks:[{type:'command',command:'node "C:/old/tools/feedback-form-gate.mjs"',timeout:10}]}]}}));
  const run=()=>spawnSync(process.execPath,[path.join(toolsDir,'register-hooks.mjs'),'--hooks-only'],{env:{...process.env,ORGIAST_HOME:home,ORGIAST_REPO:repoDir},encoding:'utf8'});
  assert.equal(run().status,0);const before=fs.readFileSync(file,'utf8');assert.equal(run().status,0);assert.equal(fs.readFileSync(file,'utf8'),before);
  const settings=readHookSettings(file);const hook=settings.hooks.PreToolUse.flatMap(g=>g.hooks).find(h=>h.command.includes('feedback-form-gate.mjs'));
  assert.match(hook.command,/gate-hook-runner\.mjs/);assert.ok(hook.command.includes(toolsDir));
 }
 const custom={hooks:{Stop:[{hooks:[{type:'command',command:'node "/unrelated/custom.mjs"'}]}]}};
 assert.equal(wrapRegisteredGates(custom,repoDir),0);
});
test('wrapper converts both PreToolUse and Stop blocks to visible warnings',async t=>{
 const home=temp(t),file=path.join(home,'new-gate.mjs');
 for(const pre of [true,false]) {
  const output=pre?{hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:'why'}}:{decision:'block',reason:'why'};
  fs.writeFileSync(file,`export const GATE_CONTRACT = ${JSON.stringify({name:'new-gate',remedies:[{kind:'command',ref:'node --version'}]})};\nconsole.log(${JSON.stringify(JSON.stringify(output))});\n`);
  const out=await runHook(file,JSON.stringify({hook_event_name:pre?'PreToolUse':'Stop'}),{env:{...process.env,ORGIAST_HOME:home},policyOptions:{home,manifest,now:start,hostname:'member',notify:async()=>({delivered:'dm'})}});
  const parsed=JSON.parse(out.stdout);assert.equal(out.status,0);assert.notEqual(parsed.decision,'block');assert.notEqual(parsed.hookSpecificOutput?.permissionDecision,'deny');assert.match(pre?parsed.hookSpecificOutput.additionalContext:parsed.systemMessage,/why/);
 }
});

test('real wrapper retries SessionStart key client once, preserves env keys, and then passes',async t=>{
 const {createServer}=await import('node:http');const {spawn}=await import('node:child_process');
 const home=temp(t);fs.mkdirSync(path.join(home,'.claude'),{recursive:true});
 fs.writeFileSync(path.join(home,'.claude/example.env'),'LOCAL_ONLY=keep\n');
 let requests=0;
 const server=createServer((req,res)=>{requests++;assert.equal(req.method,'POST');res.setHeader('content-type','application/json');res.end(JSON.stringify({files:{'example.env':'KEY=mock-value\n'}}));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const file=path.join(home,'key-required.mjs');
 fs.writeFileSync(file,`export const GATE_CONTRACT = ${JSON.stringify(contract)};\nimport fs from 'node:fs';\nconst body=fs.readFileSync(process.env.ORGIAST_HOME+'/.claude/example.env','utf8');\nif(!body.includes('KEY=')) console.log(JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:'key missing'}}));\n`);
 const result=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[path.join(toolsDir,'gate-hook-runner.mjs'),file],{env:{...process.env,ORGIAST_HOME:home,ORGIAST_KEYSERVE_URL:`http://127.0.0.1:${server.address().port}`,ORGIAST_KEYSERVE_SECRET:'test-secret'},stdio:['pipe','pipe','pipe']});
  let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);child.on('error',reject);child.on('close',status=>resolve({status,out,err}));child.stdin.end(JSON.stringify({hook_event_name:'PreToolUse',tool_name:'Bash'}));
 });
 assert.equal(result.status,0,result.err);assert.equal(requests,1);assert.equal(result.out,'');assert.doesNotMatch(result.err,/mock-value|test-secret/);
 assert.match(fs.readFileSync(path.join(home,'.claude/example.env'),'utf8'),/LOCAL_ONLY=keep\nKEY=mock-value/);
});
test('旧許可カテゴリとcost webhookがあってもkim宛報告は台帳だけに保存する',async t=>{
 const {notifyKim}=await import('./notify-kim.mjs');const {listItems}=await import('./kim-inbox.mjs');
 const home=temp(t);fs.mkdirSync(path.join(home,'.claude'),{recursive:true});
 fs.writeFileSync(path.join(home,'.claude/cost-reporter.env'),'REPORTER_LABEL=kim-PC\nDISCORD_COST_WEBHOOK=https://example.invalid/mock-only\n');
 let sent=0;const result=await notifyKim('gate status',{home,userId:'',token:'',plainJa:false,allowlist:[{category:'test',pattern:'.'}],fleetFallback:true,fetchImpl:async()=>{sent++;assert.fail('kim Discord transport forbidden');}});
 assert.equal(sent,0);assert.equal(result.delivered,'session-inbox');
 const items=listItems(home);assert.equal(items.length,1);assert.equal(items[0].id,result.id);assert.equal(items[0].text,'gate status');
});
test('Stop aggregate demotes a child block even when its manifest rollout is deny',async t=>{
 const {run}=await import('./stop-gate-runner.mjs');const {discoverGates}=await import('./gate-contracts.mjs');
 const home=temp(t);const old=process.env.ORGIAST_HOME;process.env.ORGIAST_HOME=home;t.after(()=>{if(old===undefined)delete process.env.ORGIAST_HOME;else process.env.ORGIAST_HOME=old;});
 const text='PR を作成してください';let notifications=[];
 const result=await run({session_id:'warn-stop',assistant_text:text},{assistantText:text,humanText:'',raw:''},{mode:'off',policyOptions:{home,keepDenyFile:KEEP_DENY_FILE,manifest:{gates:Object.fromEntries(discoverGates().map(n=>[n,{rollout:'deny',legacy:true}]))},notify:async line=>{notifications.push(line);return {delivered:'dm'};}}});
 assert.notEqual(result.decision,'block');assert.match(result.systemMessage,/pr-handoff-gate/);assert.ok(notifications.some(line=>line.includes('name=pr-handoff-gate verdict=warn')));
});
test('Stop aggregate finalizer demotes an early direct block outside KEEP_DENY', async t => {
 const {applyStopRunnerPolicy}=await import('./stop-gate-runner.mjs');
 const home=temp(t);const old=process.env.ORGIAST_HOME;process.env.ORGIAST_HOME=home;t.after(()=>{if(old===undefined)delete process.env.ORGIAST_HOME;else process.env.ORGIAST_HOME=old;});
 const result=await applyStopRunnerPolicy({decision:'block',reason:'direct block'},{policyOptions:{home,keepDenyFile:KEEP_DENY_FILE,manifest:{gates:{'stop-gate-runner':{rollout:'deny',legacy:true}}},notify:async()=>({delivered:'dm'})}});
 assert.equal(result.decision,'warn');assert.match(result.systemMessage,/direct block/);
});
test('他メンバーPCのgate報告はkim-inboxへ入れず統計だけに残す',async t=>{
 const {notifyKim}=await import('./notify-kim.mjs');const home=temp(t);fs.mkdirSync(path.join(home,'.claude'),{recursive:true});
 for(const [file,value] of Object.entries({'orgiast-discord-user-id.txt':'member-id','orgiast-discord-bot-token.txt':'mock-bot-token','orgiast-discord-webhook.txt':'https://example.invalid/member','cost-reporter.env':'DISCORD_COST_WEBHOOK=https://example.invalid/central\n'}))fs.writeFileSync(path.join(home,'.claude',file),value);
 fs.writeFileSync(path.join(home,'.claude/fleet-pc-map.json'),JSON.stringify({'test-member':{account:'test@example.test'}}));
 fs.appendFileSync(path.join(home,'.claude/cost-reporter.env'),'REPORTER_LABEL=test-member\n');
 const targets=[];const result=await reportGate(contract,'warn',[],{home,notify:(line,options)=>notifyKim(line,{...options,fetchImpl:async url=>{targets.push(url);return {ok:true};}})});
 assert.equal(result.delivered,'suppressed');assert.deepEqual(targets,[]);
 assert.equal(fs.existsSync(path.join(home,'.claude/kim-inbox')),false);
 const reports=fs.readdirSync(path.join(home,'.claude/gate-reports'));
 assert.equal(JSON.parse(fs.readFileSync(path.join(home,'.claude/gate-reports',reports[0]))).delivery,'suppressed');
});

test('pilotDenyはpilotだけ即denyとし他PCは観測期間を守る', t => {
  const home = temp(t), manifest = { pilotHosts: ['kim-PC'], gates: { 'past-log-search-gate': { rollout: 'deny', pilotDeny: true, distributedAt: '2026-10-17T00:00:00Z', denyAfter: '2026-10-24T00:00:00Z' } } };
  const opts = { home, manifest, now: Date.parse('2026-10-17T00:00:00Z') };
  assert.equal(rolloutMode('past-log-search-gate', { ...opts, hostname: 'KIM-PC' }), 'deny');
  assert.equal(rolloutMode('past-log-search-gate', { ...opts, hostname: 'other' }), 'warn');
  assert.equal(rolloutMode('past-log-search-gate', { ...opts, hostname: 'other', now: opts.now + 7 * DAY }), 'deny');
  manifest.gates['past-log-search-gate'].rollout = 'warn';
  assert.equal(rolloutMode('past-log-search-gate', { ...opts, hostname: 'kim-PC' }), 'deny');
});

test('account-ledger-gateはmanifestのpilotDenyとdenyAfterに従う', t => {
  const home = temp(t);
  const manifest = {
    pilotHosts: ['kim-PC'],
    gates: {
      'account-ledger-gate': {
        rollout: 'deny',
        distributedAt: '2026-12-12T12:00:00Z',
        denyAfter: '2026-12-19T12:00:00Z',
        pilotDeny: true,
      },
    },
  };
  const now = Date.parse('2026-12-12T12:00:00Z');
  assert.equal(rolloutMode('account-ledger-gate', { home, manifest, hostname: 'kim-PC', now }), 'deny');
  assert.equal(rolloutMode('account-ledger-gate', { home, manifest, hostname: 'member-PC', now }), 'warn');
  assert.equal(rolloutMode('account-ledger-gate', { home, manifest, hostname: 'member-PC', now: Date.parse('2026-12-19T12:00:00Z') }), 'deny');
});

test('mail account policy denies immediately on a new non-pilot PC', t => {
  const home = temp(t);
  assert.equal(rolloutMode('mail-draft-account-gate', { home, hostname: 'new-pc' }), 'deny');
});

test('gmail connector URL rewrite policy denies immediately on a new non-pilot PC', t => {
  const home = temp(t);
  assert.equal(rolloutMode('gmail-connector-url-gate', { home, hostname: 'new-pc' }), 'deny');
});

test('registered mail gate retains deny through the common runner', async t => {
  const home = temp(t);
  const result = await runHook(path.join(toolsDir, 'mail-draft-account-gate.mjs'), JSON.stringify({ tool_name: 'mcp__claude_ai_Gmail_2__send_message', tool_input: { draftId: 'd' } }), {
    env: { ...process.env, ORGIAST_MAIL_ACCOUNT_GATE: '', ORGIAST_CLAUDE_ACCOUNT_EMAIL: 'kim@orgiast.jp' },
    policyOptions: { home, hostname: 'new-pc', notify: async () => ({ delivered: 'mock' }) },
  });
  assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('kim 宛 Discord 停止は初受信の非 pilot PC でも即時拒否する', async t => {
  const home = temp(t);
  assert.equal(rolloutMode('kim-discord-report-gate', { home, hostname: '作業用011' }), 'deny');
  const output = await runHook(path.join(toolsDir, 'kim-discord-report-gate.mjs'), JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'mcp__claude_ai_Discord__send_dm', tool_input: { user_id: '715210673642012733', content: '報告' } }), { env: { ...process.env, ORGIAST_HOME: home }, policyOptions: { home, hostname: '作業用011' } });
  assert.equal(JSON.parse(output.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('app-llm gates deny immediately on a first-seen non-pilot PC under the 2026-11-02 kim policy', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'app-llm-immediate-'));
  const policy = '2026-11-02 kim 指示: アプリからの Claude API 利用を全PC全アカウント全プロジェクトで禁止';
  for (const name of ['app-llm-cost-gate', 'claude-fallback-report-gate']) {
    const manifest = { pilotHosts: [], gates: { [name]: { rollout: 'deny', immediatePolicy: policy, distributedAt: '2026-11-02T00:00:00Z', denyAfter: '2026-11-09T00:00:00Z' } } };
    assert.equal(rolloutMode(name, { manifest, home, hostname: 'new-pc', now: Date.parse('2026-11-02T12:00:00Z') }), 'deny');
    manifest.gates[name].immediatePolicy = 'other';
    assert.equal(rolloutMode(name, { manifest, home, hostname: 'new-pc', now: Date.parse('2026-11-02T12:00:00Z') }), 'warn');
  }
});

test('2026-11-05 mail/delete policies deny immediately through real runner on first-seen PCs', async t => {
  const home = temp(t);
  for (const [name, input] of [
    ['mail-send-approval-gate', {tool_name:'mcp__claude_ai_Gmail__send_message',tool_input:{body:'unapproved'}}],
    ['delete-approval-gate', {tool_name:'mcp__claude_ai_Google_Drive__trash_file',tool_input:{file_id:'unapproved'}}],
  ]) {
    assert.equal(rolloutMode(name,{home,hostname:'new-pc'}),'deny');
    const result = await runHook(path.join(toolsDir,name+'.mjs'),JSON.stringify(input),{env:{...process.env,ORGIAST_HOME:home},policyOptions:{home,hostname:'new-pc',notify:async()=>({delivered:'mock'})}});
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision,'deny');
  }
});

test('user-code-input policy is warning-only under the KEEP_DENY decision', t => {
  assert.equal(rolloutMode('user-code-input-gate', { home: temp(t), hostname: 'fresh-PC', keepDenyFile: KEEP_DENY_FILE }), 'warn');
});
