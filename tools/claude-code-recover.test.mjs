import test from 'node:test';
import { EventEmitter } from 'node:events';
import { launch, sessionFiles } from './lib/rc-sessions.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { recover, codes, record, output } from './claude-code-recover.mjs';

const now = Date.parse('2026-12-23T07:00:00Z');
const at = minutes => new Date(now + minutes * 60000).toISOString();
const secret = 'sk-ant-123456789012345678901234';
const email = 'person@example.org';

function fixture(t, pc = '000') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'recover-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  function save(file, value) {
    const target = path.join(home, '.claude', file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(value));
  }
  const names = ['OrgiastTelegramDeskRunner' + (pc === '000' ? '' : pc), 'OrgiastOrderPoll' + pc,
    'OrgiastFleetAgent'];
  const tasks = names.map(name => ({ name, state: 'Ready', interval: 300, last: at(-2) }));
  const calls = [], starts = [];
  const f = {
    tasks, home, save, calls, starts, auth: { loggedIn: true, expiresAt: at(5000), email, secret },
    worker: 'alive', counts: '0\t0', diskWarningResult: [],
    hold: () => save('claude-pace-hold.json', { hold: true, until: at(60), reason: secret }),
    check: (options = {}) => recover({
      now, home, platform: 'win32', env: { COMPUTERNAME: pc + 'PC', ANTHROPIC_API_KEY: secret, OTHER_SECRET: secret },
      disk: () => ({ bavail: 2, bsize: 2 ** 30 }),
      async run(file, args, settings) {
        if (file === 'powershell.exe' && args[3]?.includes('Get-WinEvent')) {
          assert.equal(settings.timeout, 8000);
          if (f.diskWarningResult instanceof Error) throw f.diskWarningResult;
          return JSON.stringify(f.diskWarningResult);
        }
        calls.push({ file, args, settings });
        if (file === process.execPath && args[0]?.endsWith('claude-login-renew.mjs') && f.renew) return f.renew();
        if (file === 'claude') return JSON.stringify(f.auth);
        if (file === 'git') return f.counts;
        if (file !== 'powershell.exe') throw Error();
        const requested = JSON.parse(settings.env.RECOVER_START || '[]');
        starts.push(...requested);
        return JSON.stringify({ worker: f.worker, tasks: tasks.map(row => ({
          ...row, ...(requested.includes(row.name) ? f.response || { started: true } : {}),
        })) });
      }, ...options,
    }),
  };
  return f;
}

test('healthy 0、PC別の名前、コマンド引数、環境の制限', async t => {
  for (const pc of ['000', '008']) {
    const f = fixture(t, pc);
    const r = await f.check();
    assert.equal(r.state, 'healthy');
    assert.equal(codes[r.state], 0);
    assert.equal(r.checks.find(c => c.name === '使用量').detail, 'unknown');
    assert.deepEqual(f.starts, []);
    const [auth, git, ps] = f.calls;
    assert.deepEqual(auth.args, ['auth', 'status', '--json']);
    assert.equal(auth.settings.timeout, 10000);
    assert.equal(git.args.at(-1), 'HEAD...origin/main');
    assert.deepEqual(ps.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
    assert.equal(ps.settings.env.RECOVER_RUNNER, f.tasks[0].name);
    assert.equal(ps.settings.env.RECOVER_ORDER, f.tasks[1].name);
    for (const call of f.calls) assert.ok(!JSON.stringify(call.settings.env).includes(secret));
  }
});

test('fixed 0、不在・3倍超の重複を排除し、境界と実行中を除外', async t => {
  const f = fixture(t, '008');
  f.worker = 'absent';
  f.tasks[0].last = at(-16);
  f.tasks[1].last = at(-15);
  Object.assign(f.tasks[2], { last: at(-99), state: 'Running' });
  const r = await f.check();
  assert.equal(r.state, 'fixed');
  assert.equal(codes[r.state], 0);
  assert.deepEqual(f.starts, [f.tasks[0].name]);
  assert.equal(r.checks.filter(c => c.action).length, 1);
  assert.equal(f.calls[2].args[3], f.calls[3].args[3]);
});

test('nightly-bootstrap.ps1 経由の業務タスクは Disabled でも3倍超の Ready でも診断・起動しない', async t => {
  const f = fixture(t);
  const wrapper = { bootstrap: true, interval: 300, last: at(-16) };
  f.tasks.push(
    { ...wrapper, name: 'ClaudeDailyDriveBackup', state: 'Disabled' },
    { ...wrapper, name: 'OrgiastCustomerReplyWatch', state: 'Ready' },
  );
  const diagnosis = await f.check({ diagnoseOnly: true });
  assert.equal(diagnosis.state, 'healthy');
  f.tasks[1].last = at(-16);
  const recovery = await f.check();
  assert.equal(recovery.state, 'fixed');
  assert.deepEqual(f.starts, ['OrgiastOrderPoll000']);
  for (const result of [diagnosis, recovery]) {
    assert.doesNotMatch(output(result, true), /ClaudeDailyDriveBackup|OrgiastCustomerReplyWatch|nightly-bootstrap/);
  }
  assert.doesNotMatch(f.calls[2].args[3], /nightly-bootstrap/i);
});

test('不在なら直近の起動役だけを起動。生存不明なら見送る', async t => {
  const f = fixture(t);
  f.worker = 'unknown';
  assert.equal((await f.check()).state, 'needs-human');
  f.worker = 'absent';
  assert.equal((await f.check()).state, 'fixed');
  assert.deepEqual(f.starts, [f.tasks[0].name]);
});

test('diagnose-only は不在でも遅延でも起動しない', async t => {
  const f = fixture(t);
  f.worker = 'absent';
  f.tasks[1].last = at(-70);
  const r = await f.check({ diagnoseOnly: true });
  assert.equal(r.state, 'needs-human');
  assert.deepEqual(f.starts, []);
  assert.equal(f.calls.length, 3);
});

test('Disabled は needs-human 12、起動直前の変更も反映', async t => {
  const f = fixture(t);
  f.tasks[0].state = 'Disabled';
  f.worker = 'absent';
  const r = await f.check();
  assert.equal(r.state, 'needs-human');
  assert.equal(codes[r.state], 12);
  assert.deepEqual(f.starts, []);
  f.tasks[0].state = 'Ready';
  f.response = { state: 'Disabled', started: false };
  assert.equal((await f.check()).state, 'needs-human');
});

test('needs-login 10 > needs-human > usage-wait 11 > fixed', async t => {
  const f = fixture(t);
  f.hold();
  f.tasks[1].last = at(-16);
  const r = await f.check();
  assert.equal(r.state, 'usage-wait');
  assert.equal(codes[r.state], 11);
  assert.equal(r.until, at(60));
  assert.ok(r.checks.some(c => c.action));
  f.tasks[2].state = 'Disabled';
  assert.equal((await f.check()).state, 'needs-human');
  f.auth.loggedIn = false;
  const loggedOut = await f.check();
  assert.equal(loggedOut.state, 'needs-login');
  assert.equal(codes[loggedOut.state], 10);
  assert.equal(loggedOut.until, at(60));
});

test('期限切れhold、Claude以外の上限、解除時刻未定の再開待ち', async t => {
  const f = fixture(t);
  f.save('claude-pace-hold.json', { hold: true, until: at(-1) });
  const file = 'usage-reset-resume/' + 'a'.repeat(24) + '.json';
  const job = { state: 'pending', kind: 'auto-session', executable: 'codex', resetAt: null };
  f.save(file, job);
  assert.equal((await f.check()).state, 'healthy');
  job.executable = 'C:/local/claude.exe';
  f.save(file, job);
  const r = await f.check();
  // 解除時刻のない古い記録だけでは、現在も上限待ちとは判断できない。
  assert.equal(r.state, 'healthy');
  assert.equal(r.until, null);
  const usage = r.checks.find(c => c.name === '使用量');
  assert.equal(usage.ok, true);
  assert.equal(usage.detail, '再開待ちの記録あり（解除時刻なし）');
  // 上限を見た時刻（stoppedAt）が最近の記録だけを根拠にする（2026-12-23 000 の誤判定の直し）。
  f.save(file, { ...job, resetAt: at(120), stoppedAt: at(-30) });
  const waiting = await f.check();
  assert.equal(waiting.state, 'usage-wait');
  assert.equal(waiting.until, at(120));
});

test('auth status の loginExpiresAt を優先し、日時・秒・ミリ秒で期限を判定する', async t => {
  const f = fixture(t);
  f.auth.loginExpiresAt = at(4320);
  const valid = await f.check();
  assert.equal(valid.state, 'healthy');
  assert.equal(valid.checks.find(c => c.name === 'ログイン').detail, 'ログイン済み 期限 ' + at(4320));
  f.auth.loginExpiresAt = Date.parse(at(4319)) / 1000;
  const warning = await f.check();
  assert.equal(warning.state, 'needs-human');
  assert.match(warning.checks.find(c => c.name === 'ログイン').detail, /warn（72時間未満）/);
  f.auth.loginExpiresAt = now - 1;
  assert.equal((await f.check()).state, 'needs-login');
  f.auth = { loggedIn: true };
  assert.match(output(await f.check(), false), /期限 unknown/);
});

test('72時間未満・期限切れ・2GiB未満・同期遅れ・未登録', async t => {
  const f = fixture(t);
  f.auth.expiresAt = at(4320);
  assert.equal((await f.check()).state, 'healthy');
  f.auth.expiresAt = at(4319);
  assert.match(output(await f.check(), false), /warn/);
  f.auth.expiresAt = at(-1);
  assert.equal((await f.check()).state, 'needs-login');
  delete f.auth.expiresAt;
  assert.match(output(await f.check({ disk: () => ({ bavail: 1, bsize: 1 }) }), false), /GiB warn/);
  f.counts = '0 1';
  assert.equal((await f.check()).state, 'needs-human');
  f.counts = '0 0';
  f.tasks.pop();
  assert.equal((await f.check()).state, 'needs-human');
});

test('標準出力・last.json・日次追記に鍵やメールを残さない', async t => {
  const f = fixture(t);
  f.hold();
  f.tasks.push({ name: email });
  const r = await f.check();
  const date = new Date(2026, 11, 23);
  record(r, f.home, date);
  record(r, f.home, date);
  const last = fs.readFileSync(path.join(f.home, '.claude/state/claude-code-recover/last.json'), 'utf8');
  const log = fs.readFileSync(path.join(f.home, '.claude/logs/claude-code-recover-2026-12-23.log'), 'utf8');
  assert.equal(log, last.repeat(2));
  assert.equal(last, output(r, true) + '\n');
  assert.deepEqual(JSON.parse(last), r);
  assert.equal(last.trim().split('\n').length, 1);
  for (const s of [last, log, output(r, false)]) {
    assert.ok(!s.includes(secret) && !s.includes(email));
  }
});

test('failed 1、起動エラーを成功扱いしない', async t => {
  const f = fixture(t);
  f.worker = 'absent';
  f.response = { started: false, error: true };
  const r = await f.check();
  assert.equal(r.state, 'failed');
  assert.equal(codes[r.state], 1);
  assert.ok(!r.checks.some(c => c.action));
});

test('60秒の全体制限を仮想時計で確認。応答なしでも後続の起動なし', async t => {
  const f = fixture(t);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const signals = [];
  const pending = f.check({ run: (file, args, { signal }) => {
    if (args[3]?.includes('Get-WinEvent')) return '[]';
    signals.push(signal);
    return new Promise(() => {});
  } });
  for (let i = 0; i < 60; i++) {
    t.mock.timers.tick(1000);
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal((await pending).state, 'failed');
  assert.equal(signals.length, 3);
  assert.ok(signals.every(s => s.aborted));
});

test('非Windowsは診断のみ skipped 0', async t => {
  const f = fixture(t);
  const r = await f.check({ platform: 'linux' });
  assert.equal(r.state, 'skipped');
  assert.ok(!r.checks.some(c => c.name === 'ディスクの警告'));
  assert.equal(codes[r.state], 0);
  assert.deepEqual(f.calls.map(c => c.file), ['claude', 'git']);
});

test('全体の残り時間が起動コマンドの上限より短ければそこで打ち切る', async t => {
  const f = fixture(t);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  let startTimeout, aborted = false;
  const pending = f.check({ budgetMs: 37_000, run(file, args, { timeout, signal, env }) {
    if (args[3]?.includes('Get-WinEvent')) return '[]';
    if (env.RECOVER_START) {
      startTimeout = timeout;
      signal.addEventListener('abort', () => { aborted = true; });
      return new Promise(() => {});
    }
    const value = file === 'claude' ? JSON.stringify(f.auth) : file === 'git' ? '0 0'
      : JSON.stringify({ tasks: f.tasks, worker: 'absent' });
    return new Promise(resolve => setTimeout(() => resolve(value), timeout - 1000));
  } });
  for (const ms of [9000, 7000, 17000, 4000]) {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(startTimeout, 4000);
  assert.equal(aborted, true);
  assert.equal((await pending).state, 'failed');
});

function savePending(f, fields) {
  f.save('usage-reset-resume/' + 'b'.repeat(24) + '.json', {
    state: 'pending', kind: 'auto-session', executable: 'C:/local/claude.exe', resetAt: at(120), ...fields,
  });
}

test('5日前の停止は解除見込みが未来でも待機せず、日本時間で説明する', async t => {
  const f = fixture(t);
  savePending(f, { stoppedAt: at(-5 * 1440), alertedAt: at(-1) });
  const r = await f.check();
  assert.equal(r.state, 'healthy');
  assert.equal(r.until, null);
  assert.match(r.checks.find(c => c.name === '使用量').detail,
    /再開待ちの古い記録あり.*2026\/12\/18 16:00:00 JST.*いまの上限の根拠にしない/);
});

test('1時間前の停止は usage-wait 11', async t => {
  const f = fixture(t);
  savePending(f, { stoppedAt: at(-60) });
  const r = await f.check();
  assert.equal(r.state, 'usage-wait');
  assert.equal(codes[r.state], 11);
  assert.equal(r.until, at(120));
});

test('停止から5時間ちょうどまで待機し、1ミリ秒超えたら除外する', async t => {
  const f = fixture(t);
  savePending(f, { stoppedAt: at(-300), lastReason: '上限待ち' });
  assert.equal((await f.check()).state, 'usage-wait');
  assert.equal((await f.check({ now: now + 1 })).state, 'healthy');
});

test('停止時刻が欠落・不正・未来の場合は待機しない', async t => {
  const f = fixture(t);
  for (const stoppedAt of [undefined, 'invalid', at(1)]) {
    savePending(f, { stoppedAt });
    const r = await f.check();
    assert.equal(r.state, 'healthy');
    assert.equal(r.until, null);
    assert.match(r.checks.find(c => c.name === '使用量').detail, /再開待ちの古い記録あり.*時刻不明/);
  }
});

test('古い記録があっても有効な hold の解除見込みで待機する', async t => {
  const f = fixture(t);
  f.hold();
  savePending(f, { stoppedAt: at(-301) });
  const r = await f.check();
  assert.equal(r.state, 'usage-wait');
  assert.equal(r.until, at(60));
  assert.match(r.checks.find(c => c.name === '使用量').detail, /解除見込み .*再開待ちの古い記録あり/);
});

test('再試行で上限継続を確認したときだけ startedAt も使う', async t => {
  const f = fixture(t);
  const retry = { stoppedAt: at(-301), startedAt: at(-10) };
  savePending(f, retry);
  assert.equal((await f.check()).state, 'healthy');
  savePending(f, { ...retry, lastReason: '上限継続' });
  assert.equal((await f.check()).state, 'usage-wait');
});

function fakeChild(exitCode=null) {
  return Object.assign(new EventEmitter(),{exitCode,killed:false,kill(){ this.killed=true; }});
}

function remoteFixture(t) {
  const f=fixture(t);
  const id='12345678-1234-4567-abcd-123456789012';
  const file='state/rc-stall-relay/pending.json';
  const row={id,rcId:'session_1',cwd:f.home,createdAt:at(-1),disconnectedSince:at(-11)};
  const launches=[];
  const save=rows=>f.save(file,rows);
  save([row]);
  const read=()=>JSON.parse(fs.readFileSync(path.join(f.home,'.claude',file),'utf8'));
  const check=options=>f.check({
    remoteProcesses:async()=>new Set(),
    remoteSessionFiles:async()=>launches.map(([,args])=>({
      sessionId:args[2],startedAt:options?.now??now,bridgeSessionId:row.rcId,
    })),
    remoteStart:(...args)=>{ launches.push(args); return fakeChild(0); },
    remoteApi:async()=>[{id:row.rcId,connection_status:launches.length?'connected':'disconnected'}],
    ...options,
  });
  return {check,read,launches,row,save,f};
}

test('ログイン更新に85.5秒かかっても延長後の締切でプロセス確認と再接続を行う',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now});
  const {f,check,launches,read}=remoteFixture(t);
  f.auth.loginExpiresAt=at(60);
  f.renew=()=>{
    t.mock.timers.tick(85500);
    return JSON.stringify({state:'needs-login',screen:'timeout'});
  };
  const processes=t.mock.fn(async()=>new Set());
  const extend=t.mock.fn();
  await check({remoteProcesses:processes,extend,remoteSessionFiles:async()=>[{
    sessionId:launches[0][1][2],startedAt:Date.now(),bridgeSessionId:'session_1',
  }]});
  assert.equal(extend.mock.callCount(),1);
  assert.equal(Date.now(),now+85500);
  assert.equal(processes.mock.callCount(),1);
  assert.equal(launches.length,1);
  assert.equal(read()[0].result,'fixed');
});

test('remote 作業中・取得不能は起動も試行結果の更新もしない',async t=>{
  const f=remoteFixture(t);
  for (const live of [new Set([f.row.id]),null]) {
    const r=await f.check({remoteProcesses:async()=>live});
    assert.equal(r.state,'needs-human');
    assert.match(r.checks.find(c=>c.name==='Remote Control').detail,live?/作業中のプロセスあり 1件のため起動せず/:/不明 1件のため起動せず/);
    assert.deepEqual(f.launches,[]);
    assert.deepEqual(f.read(),[f.row]);
  }
});

test('remote 作業中の会話が混在しても他の会話は再接続する',async t=>{
  const f=remoteFixture(t);
  const active={...f.row,id:f.row.id.slice(0,-1)+'3',rcId:'session_2'};
  f.save([active,f.row]);
  const r=await f.check({remoteProcesses:async()=>new Set([active.id])});
  assert.equal(r.state,'needs-human');
  assert.deepEqual(f.launches.map(([,args])=>args[2]),[f.row.id]);
  assert.deepEqual(f.read()[0],active);
  assert.equal(f.read()[1].result,'fixed');
});

test('remote 診断のみで起動も結果更新もしない',async t=>{
  const f=remoteFixture(t);
  const r=await f.check({diagnoseOnly:true});
  assert.equal(r.state,'needs-human');
  assert.equal(r.checks.find(c=>c.name==='Remote Control').detail,'Remote Control 切断 1件');
  assert.deepEqual(f.launches,[]);
  assert.deepEqual(f.read(),[f.row]);
});

test('remote 同時復旧でも起動は1回',async t=>{
  const f=remoteFixture(t);
  await Promise.all([f.check(),f.check()]);
  assert.equal(f.launches.length,1);
  assert.equal(f.read()[0].result,'fixed');
});

test('remote UUID、実在ディレクトリ、作成6時間の境界、切り離し起動と結果保存',async t=>{
  const f=remoteFixture(t);
  const other=n=>({...f.row,id:f.row.id.slice(0,-1)+n});
  f.save([{...f.row,id:'--help'},{...other(3),cwd:path.join(f.row.cwd,'missing')},
    {...other(4),createdAt:at(-361)},{...f.row,createdAt:at(-360)}]);
  const r=await f.check();
  assert.equal(r.state,'fixed');
  assert.deepEqual(r.ladder.map(s=>s.name),['diagnosis','login','tasks','remote','apps','reboot']);
  assert.equal(f.launches.length,1);
  const [file,args,opts]=f.launches[0];
  assert.equal(file,'claude');
  assert.deepEqual(args,['--bg','--resume',f.row.id,'--remote-control']);
  assert.equal(opts.cwd,f.row.cwd);
  assert.equal(opts.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC,undefined);
  // claude --bg が自分で裏へ渡すので detached にしない（全体の決まり: 無条件の detached 禁止）。
  assert.ok(!opts.detached && opts.windowsHide);
  assert.equal(opts.stdio,'ignore');
  assert.equal(f.read().length,4);
  assert.equal(f.read()[3].attemptedAt,at(0));
  assert.equal(f.read()[3].result,'fixed');
  assert.equal(f.read()[3].resumedAs,f.row.id);
  assert.equal(f.read()[3].resumedRcId,f.row.rcId);
  await f.check();
  assert.equal(f.launches.length,1);
});

const copyId='1b9eaaa8-d8c5-4567-abcd-123456789012';
for (const connected of [false,true]) {
  test('remote 起動コマンドが終了せず遅れて複製が出る '+(connected?'接続済み':'未接続'),async t=>{
    t.mock.timers.enable({apis:['Date'],now});
    const f=remoteFixture(t), child=fakeChild();
    const r=await f.check({
      remoteStart:(...args)=>launch(...args,()=>{
        queueMicrotask(()=>child.emit('spawn'));
        return child;
      }),
      remoteSessionFiles:sessionFiles,remotePollMs:200,remoteWaitMs:1000,
      remoteSleep:async ms=>{
        t.mock.timers.tick(ms);
        if (Date.now()===now+400) f.f.save('sessions/10692.json',{
          sessionId:copyId,bridgeSessionId:'session_X',startedAt:now,
          cwd:f.row.cwd.replaceAll('\\','/').toUpperCase()+'/',
        });
      },
      remoteApi:async()=>[{id:'cse_X',connection_status:connected?'connected':'disconnected'}],
    });
    const [row]=f.read();
    assert.equal(Date.now(),now+400);
    assert.equal(child.killed,true);
    assert.equal(r.ladder[3].result,connected?'fixed':'started');
    assert.equal(row.result,connected?'fixed':'launched');
    assert.equal(row.resumedAs,copyId);
    assert.equal(row.resumedRcId,connected?'session_X':undefined);
    if (!connected) assert.equal(row.launchedAt,at(0));
  });
}

// 裏のサービスが遅いと記録は数分後に出る（000 実測 12/28）。期限までに出なければ確認待ちにして見張りに任せる。
test('remote 記録なし・不正・古い・別の作業場所は期限で確認待ちにし起動コマンドを終了',async t=>{
  t.mock.timers.enable({apis:['Date'],now});
  const f=remoteFixture(t), child=fakeChild();
  let calls=0;
  await f.check({remoteStart:()=>child,remoteSleep:async ms=>t.mock.timers.tick(ms),
    remoteSessionFiles:async()=>{
      if (++calls===1) throw Error('read');
      if (calls===2) return null;
      return [{sessionId:copyId,cwd:f.row.cwd,startedAt:now-5001},
        {sessionId:copyId,cwd:f.row.cwd+'-other',startedAt:now}];
    }});
  assert.equal(calls,30);
  assert.equal(Date.now(),now+45000);
  assert.equal(child.killed,true);
  assert.equal(f.read()[0].result,'launched');
  assert.equal(f.read()[0].resumedAs,f.row.id.toLowerCase());
});

test('remote 一部の記録が出なくても先に接続した会話を期限まで保持する',async t=>{
  t.mock.timers.enable({apis:['Date'],now});
  const f=remoteFixture(t);
  f.save([f.row,{...f.row,id:copyId,rcId:'session_2'}]);
  await f.check({remoteWaitMs:3000,remoteSleep:async ms=>t.mock.timers.tick(ms),
    remoteSessionFiles:async()=>Date.now()===now
      ? [{sessionId:f.row.id,startedAt:now,bridgeSessionId:f.row.rcId}] : []});
  assert.equal(Date.now(),now+3000);
  assert.deepEqual(f.read().map(row=>row.result),['fixed','launched']);
});

// 裏のサービスが詰まると起動コマンドは異常終了しても会話は立ち上がる（000 実測 12/28）。記録と接続で判定する。
test('remote 起動コマンドが異常終了しても記録が出て接続済みなら復旧',async t=>{
  const f=remoteFixture(t), child=fakeChild();
  await f.check({remoteStart:(...args)=>{ f.launches.push(args); return child; },
    remoteApi:async()=>{
      if (!f.launches.length) return [];
      child.exitCode=1;
      child.emit('exit',1);
      return [{id:f.row.rcId,connection_status:'connected'}];
    }});
  assert.equal(f.read()[0].result,'fixed');
  assert.equal(child.killed,false);
});

test('remote 起動直後のexit 1とspawnエラーは失敗、終了済みの子には触れない',async t=>{
  for (const error of [true,false]) {
    const f=remoteFixture(t), child=fakeChild();
    await f.check({remoteStart:(...args)=>launch(...args,()=>{
      queueMicrotask(()=>{
        if (error) return child.emit('error',Error('spawn'));
        child.emit('spawn');
        child.exitCode=1;
        child.emit('exit',1);
      });
      return child;
    })});
    assert.equal(f.read()[0].result,'failed');
    assert.equal(child.killed,false);
  }
});

test('remote 記録の読み込みは.jsonだけを開く',async()=>{
  const opened=[];
  const rows=await sessionFiles('home',undefined,{
    readdir:async()=>['1.key','2.json','3.json.key','4.jsonl'],
    readFile:async file=>{ opened.push(path.basename(file)); return '{}'; },
  });
  assert.deepEqual(opened,['2.json']);
  assert.deepEqual(rows,[{}]);
});

test('remote 事前確認と再接続確認に各6秒かかっても接続を判定する',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now});
  const f=remoteFixture(t);
  await f.check({remoteApi:async()=>{
    t.mock.timers.tick(6000);
    return f.launches.length?[{id:f.row.rcId,connection_status:'connected'}]:[];
  },remoteSessionFiles:async()=>[{sessionId:f.row.id,startedAt:now+6000,bridgeSessionId:f.row.rcId}]});
  assert.equal(Date.now(),now+12000);
  assert.equal(f.read()[0].result,'fixed');
});

test('remote 復旧の残り時間が短ければ一度だけ延長、診断時は延長しない',async t=>{
  const f=remoteFixture(t), extend=t.mock.fn();
  await f.check({budgetMs:20000,extend,diagnoseOnly:true});
  assert.equal(extend.mock.callCount(),0);
  await f.check({budgetMs:20000,extend});
  assert.equal(extend.mock.callCount(),1);
  assert.equal(f.read()[0].result,'fixed');
});

test('remote 同じcwdで同時起動しても元IDを優先し、新しい複製を重複なく割り当てる',async t=>{
  t.mock.timers.enable({apis:['Date'],now});
  for (const exact of [false,true]) {
    const f=remoteFixture(t);
    const second={...f.row,id:f.row.id.slice(0,-1)+'3',rcId:'session_2'};
    f.save([f.row,second]);
    const a='11111111-1234-4567-abcd-123456789012', b='22222222-1234-4567-abcd-123456789012';
    const record=(sessionId,offset)=>({sessionId,cwd:f.row.cwd,startedAt:now+offset});
    const remoteSessionFiles=t.mock.fn(async()=>[
      record(a,-3000),record(b,-1000),record(b,-1000),record(second.id,exact?0:-5001),
    ]);
    await f.check({remoteSessionFiles});
    assert.equal(remoteSessionFiles.mock.callCount(),1);
    assert.equal(f.launches.length,2);
    assert.deepEqual(f.read().map(row=>row.resumedAs),[b,exact?second.id:a]);
  }
});

test('remote 接続済みは起動しない、API障害でも起動成功は確認待ち',async t=>{
  const f=remoteFixture(t);
  assert.equal((await f.check({remoteApi:async()=>[{id:f.row.rcId,connection_status:'connected'}]})).state,'healthy');
  assert.equal(f.launches.length,0);
  const r=await f.check({remoteApi:async()=>{throw Error();},remotePollMs:1500});
  assert.equal(f.launches.length,1);
  assert.equal(r.state,'healthy');
  assert.equal(f.read()[0].result,'launched');
});

test('remote 確認待ちは15分まで再起動せず、超過後に再試行する',async t=>{
  t.mock.timers.enable({apis:['Date'],now});
  const f=remoteFixture(t);
  const opts={remoteApi:async()=>[],remotePollMs:0,allowReboot:true};
  const r=await f.check(opts);
  const [row]=f.read();
  assert.equal(row.result,'launched');
  assert.equal(row.resumedAs,f.row.id);
  assert.equal(row.launchedAt,at(0));
  assert.equal(r.ladder[3].result,'started');
  assert.equal(r.state,'healthy');
  const check=r.checks.find(c=>c.name==='Remote Control');
  assert.equal(check.ok,true);
  assert.match(check.detail,/接続確認待ち 1件/);
  assert.equal(check.action,'再接続を起動 1件');
  assert.equal(r.ladder[5].result,'blocked');
  assert.deepEqual((await f.check(opts)).reboot,r.reboot);
  await f.check({...opts,now:now+15*60000});
  assert.equal(f.launches.length,1);
  await f.check({...opts,now:now+15*60000+1});
  assert.equal(f.launches.length,2);
});

test('remote 起動成功後に12秒の接続確認期限を迎えても起動時刻を保持する',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now});
  const f=remoteFixture(t);
  const r=await f.check({remoteApi:async()=>{
    if (f.launches.length) t.mock.timers.tick(12000);
    return [];
  }});
  assert.equal(Date.now(),now+12000);
  assert.equal(r.ladder[3].result,'started');
  assert.equal(f.read()[0].result,'launched');
  assert.equal(f.read()[0].launchedAt,at(0));
});

test('remote 起動自体が時間切れならfailed',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now});
  const f=remoteFixture(t);
  const r=await f.check({remoteStart:()=>{
    t.mock.timers.tick(15001);
    return new Promise(()=>{});
  }});
  assert.equal(r.ladder[3].result,'failed');
  assert.equal(f.read()[0].result,'failed');
  assert.equal(f.read()[0].launchedAt,undefined);
});

test('ディスクの警告 0件ならok:true', async t => {
  const f = fixture(t);
  f.diskWarningResult = [];
  const r = await f.check();
  assert.equal(r.state, 'healthy');
  const diskCheck = r.checks.find(c => c.name === 'ディスクの警告');
  assert.ok(diskCheck);
  assert.equal(diskCheck.ok, true);
  assert.equal(diskCheck.detail, '直近24時間 0件');
  assert.equal(diskCheck.action, null);
});

const warning = { Id:7, ProviderName:'disk', Count:3, Latest:at(-30), Device:'\\Device\\Harddisk1\\DR1' };

test('ディスクの警告は表示だけで復旧判定を変えない', async t => {
  const f = fixture(t);
  const base = await f.check();
  f.diskWarningResult = [warning];
  const r = await f.check();
  const check = r.checks.find(c => c.name === 'ディスクの警告');
  assert.equal(check.ok, false);
  assert.equal(check.action, null);
  assert.ok(check.detail.includes('Id7 ×3（' + warning.Latest + '・' + warning.Device + '・disk）'));
  assert.match(check.detail, /R-1686/);
  assert.equal(r.state, base.state);
  assert.equal(codes[r.state], codes[base.state]);
});

test('ディスクの警告の照会失敗でも復旧判定を変えない', async t => {
  const f = fixture(t);
  const base = await f.check();
  f.diskWarningResult = Error('timeout');
  const r = await f.check();
  assert.equal(r.state, base.state);
  assert.deepEqual(r.checks.find(c => c.name === 'ディスクの警告'),
    { name:'ディスクの警告', ok:true, detail:'確認失敗', action:null });
});

test('ディスクの警告はboot時のログイン更新を妨げない', async t => {
  const f = fixture(t, '008');
  f.auth.loginExpiresAt = at(60);
  f.renew = () => JSON.stringify({ state:'fixed', loginExpiresAt:at(5000) });
  f.diskWarningResult = [warning];
  const r = await f.check({ boot:true, apps:async () => [{ status:'起動済み' }] });
  assert.equal(r.state, 'fixed');
  assert.equal(r.checks.find(c => c.name === 'ディスクの警告').ok, false);
});

test('remote 接続済みと確認待ちの混在はstarted、起動失敗を含めばfailed',async t=>{
  for (const fail of [false,true]) {
    const f=remoteFixture(t);
    const second={...f.row,id:f.row.id.slice(0,-1)+'3',rcId:'session_2'};
    f.save([f.row,second]);
    let started=false;
    const r=await f.check({allowReboot:true,remoteSessionFiles:async()=>[f.row,second].map(row=>({
      sessionId:row.id,startedAt:now,bridgeSessionId:row.rcId,
    })),remoteStart:(_,args)=>{
      started=true;
      if (fail && args[2]===second.id) throw Error('claude exit 1');
      return fakeChild(0);
    },remoteApi:async()=>started?[{id:f.row.rcId,connection_status:'connected'}]:[]});
    assert.deepEqual(f.read().map(row=>row.result),['fixed',fail?'failed':'launched']);
    assert.equal(r.ladder[3].result,fail?'failed':'started');
    assert.equal(r.state,fail?'failed':'healthy');
    assert.equal(r.ladder[5].result,'skipped');
  }
});
