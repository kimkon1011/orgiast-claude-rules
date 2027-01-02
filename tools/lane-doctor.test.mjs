import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkWslStatus, runProbe, laneDoctorQuick, laneDoctorProbe, atomicJson, notificationText, freshProbe, summarize, needsNativeCodexProbe, nativeWriteProbeArgs, nativeWriteProbeResult, directGeminiCliState, shouldSkipLiveProbe, billingProbeStopped } from './lane-doctor.mjs';
import { pendingRepairs } from './lib/lane-repair-state.mjs';
import { restoreExpiredDisabledLanes } from './lib/lane-disabled.mjs';
import { classifyTaskKind } from './lib/task-kind.mjs';
import { nextUtcMidnight } from './lib/provider-daily-cooldown.mjs';
const now = Date.parse('2026-10-08T06:00:00Z');

test('gemini-cli は Gemini の OpenRouter 代替表示を継承しない', () => {
  const state = directGeminiCliState({ alive: false, reason: 'billing', via: 'openrouter' }, true);
  assert.deepEqual(state, { alive: false, reason: 'billing' });
  const health = { ts: new Date(now).toISOString(), lanes: { gemini: { alive: false, reason: 'billing', via: 'openrouter' }, 'gemini-cli': state, openrouter: { alive: true, reason: 'probe_ok' } }, deadNeedsUser: [], repairs: [], errors: [] };
  assert.match(summarize(health), /gemini ✅\(OpenRouter経由\)/);
  assert.match(summarize(health), /gemini-cli ❌\(billing\)/);
  assert.doesNotMatch(summarize(health), /gemini-cli ✅\(OpenRouter経由\)/);
});

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lane-doctor-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude')); fs.mkdirSync(path.join(home, '.codex'));
  const token = `x.${Buffer.from(JSON.stringify({ email: 'test@example.com' })).toString('base64url')}.x`;
  atomicJson(path.join(home, '.codex/auth.json'), { tokens: { id_token: token } });
  for (const [file, key] of [['gemini','GEMINI'],['deepseek','DEEPSEEK'],['zai','ZAI'],['groq','GROQ'],['openrouter','OPENROUTER']]) fs.writeFileSync(path.join(home, `.claude/${file}.env`), `${key}_API_KEY=test-fixture\n`);
  return home;
}
const write = (h, f, s) => atomicJson(path.join(h, '.claude', f), s);
const read = (h, f) => JSON.parse(fs.readFileSync(path.join(h, '.claude', f)));
test('native write probe forces implement routing while preserving its arguments', () => {
  const instruction = 'WRITE_OK.txt を作成し、内容を WRITE_OK にしてください。その後ファイルを読み返して確認してください。';
  const args = nativeWriteProbeArgs({ repo: 'test-repo', cwd: 'test-cwd', timeoutMs: 90_999, instruction });
  const kind = args.indexOf('--kind');
  assert.equal(args[kind + 1], 'implement');
  assert.ok(args.includes('--force-native'));
  assert.ok(args.includes('--no-fallback'));
  assert.ok(args.includes('--timeout'));
  assert.ok(args.includes(instruction));
  assert.equal(classifyTaskKind(instruction), 'investigate');
});
test('native write probe treats a successful read-back as alive even when the process exits 1', () => {
  const result = nativeWriteProbeResult({ code: 1, text: '[routing] fallback backend=gemini\nWRITE_OK' }, true);
  assert.equal(result.code, 0);
  assert.equal(result.viaChain, false);
  assert.match(result.text, /WRITE_OK/);
  assert.match(result.text, /exit=1/);
});
test('native write probe fails when read-back fails even when the process exits 0', () => {
  const result = nativeWriteProbeResult({ code: 0, text: 'PONG' }, false);
  assert.equal(result.code, 1);
  assert.match(result.text, /書き込み確認失敗/);
});
test('quick removes expired demote/cooldown atomically, preserves unrelated providers and reads history', t => {
  const h = fixture(t);
  write(h, 'routing-overrides.json', { extra: 7, demote: { codex: new Date(now - 1).toISOString(), groq: new Date(now + 1000).toISOString() } });
  write(h, 'provider-cooldown.json', { codex: { until: now - 1 }, kimi: { until: now + 1000 } });
  fs.writeFileSync(path.join(h,'.claude/provider-limit-history.jsonl'), JSON.stringify({provider:'glm', until:now+1000,reason:'usage_limit'})+'\n');
  const result = laneDoctorQuick({ home: h, now });
  assert.equal(result.repairs.length, 2); assert.equal(result.lanes.codex.alive, true);
  assert.equal(result.lanes.glm.alive, false); assert.equal(result.lanes.groq.alive, false);
  assert.equal(read(h,'routing-overrides.json').extra, 7); assert.ok(read(h,'provider-cooldown.json').kimi);
  assert.deepEqual(result.implementOrder.slice(0,2), ['codex','deepseek']);
  assert.ok(!JSON.stringify(result).includes('test-fixture'));
});
test('quick restores Codex to implementOrder and alive display after a later real success', t => {
  const h = fixture(t);
  const probedAt = now - 10 * 60_000;
  const lastOkAt = now - 5 * 60_000;
  write(h, 'lane-health.json', { lanes: { codex: { alive: false, reason: 'probe_inconclusive', viaChain: true, probedAt: new Date(probedAt).toISOString(), probeResult: 'inconclusive' } } });
  fs.writeFileSync(path.join(h, '.claude/executor-usage.jsonl'), JSON.stringify({ provider: 'codex', t: lastOkAt, status: 'ok' }) + '\n');
  const result = laneDoctorQuick({ home: h, now, save: false });
  assert.equal(result.lanes.codex.alive, true);
  assert.equal(result.lanes.codex.reason, 'real_ok_after_inconclusive');
  assert.equal(result.implementOrder[0], 'codex');
  assert.match(summarize(result), /codex ✅/);
  assert.doesNotMatch(summarize(result), /codex ❌/);
});
test('probe repairs healthy demotes, classifies payment and rate limits, caches Codex and dedupes DM', async t => {
  const h = fixture(t); let codexTasks = 0, notifications = 0;
  write(h,'routing-overrides.json',{demote:{codex:new Date(now+100000).toISOString(),groq:new Date(now+100000).toISOString()}});
  const probe = async (p, options) => {
    if(p==='codex' && !options.dryRun) codexTasks++;
    return p==='gemini' ? {code:1,text:'HTTP 402 prepayment credits are depleted'} : p==='glm' ? {code:1,text:'HTTP 429 retry in 10 minutes'} : {code:0,text:'PONG'};
  };
  const notify = async text => { notifications++; assert.match(text,/残高不足\(402\)/); return {delivered:'dm'}; };
  const result = await laneDoctorProbe({platform: 'linux',home:h,now,probe,notify});
  assert.equal(result.lanes.gemini.reason,'billing'); assert.equal(result.lanes.codex.alive,true);
  assert.ok(read(h,'routing-overrides.json').demote.gemini); assert.equal(result.lanes.glm.until,now+600000);
  await laneDoctorProbe({platform: 'linux',home:h,now:now+60000,probe,notify}); assert.equal(codexTasks,1); assert.equal(notifications,1);
  await laneDoctorProbe({platform: 'linux',home:h,now:now+86400001,probe,notify}); assert.equal(codexTasks,2); assert.equal(notifications,2);
});
test('quick preserves payment failure and cannot refresh probe timestamp', async t => {
  const h=fixture(t); write(h,'lane-health.json',{probedAt:new Date(now-3600000).toISOString(),lanes:{gemini:{alive:false,reason:'dead:payment_required',probedAt:new Date(now-3600000).toISOString()}}});
  const r=laneDoctorQuick({home:h,now}); assert.equal(r.lanes.gemini.alive,false); assert.equal(freshProbe(r.probedAt,now),false);
});
test('expired cooldown failure becomes configured:unprobed', t => {
  const h=fixture(t), probedAt=new Date(now-3600000).toISOString();
  write(h,'provider-cooldown.json',{codex:{until:now-1,reason:'usage_limit'}});
  write(h,'lane-health.json',{lanes:{codex:{alive:false,reason:'cooldown',probeReason:'cooldown',probedAt,lastProbeOkAt:new Date(now-86400000).toISOString(),until:now-1}}});
  const r=laneDoctorQuick({home:h,now});
  assert.equal(r.lanes.codex.alive,false); assert.equal(r.lanes.codex.reason,'configured:unprobed');
});
test('payment_required is retained for 24h then becomes recheckable', t => {
  const h=fixture(t), probedAt=new Date(now-86400000).toISOString();
  write(h,'lane-health.json',{lanes:{deepseek:{alive:false,reason:'dead:payment_required',probeReason:'dead:payment_required',probedAt}}});
  const r=laneDoctorQuick({home:h,now});
  assert.equal(r.lanes.deepseek.alive,false); assert.equal(r.lanes.deepseek.reason,'configured:unprobed');
});
test('corrupt routing is not silently overwritten',t=>{const h=fixture(t);fs.writeFileSync(path.join(h,'.claude/routing-overrides.json'),'{broken');assert.throws(()=>laneDoctorQuick({home:h,now}));assert.equal(fs.readFileSync(path.join(h,'.claude/routing-overrides.json'),'utf8'),'{broken');});
test('every lane stop notification names the account to open, and passes the URL account gate',async t=>{
  const { judge, annotateAccounts } = await import('./url-account-gate.mjs');
  const h=fixture(t);
  const deepseek=notificationText({provider:'deepseek',reason:'dead:payment_required'},h);
  assert.match(deepseek,/\*\*seisaku-team@orgiast\.jp\*\* で開く: https:\/\/platform\.deepseek\.com\/$/m);
  assert.ok(!deepseek.includes('キー所有者は未確認'));
  for (const provider of ['codex','deepseek','glm','groq','openrouter']) {
    const text=notificationText({provider,reason:'dead:payment_required'},h);
    // codex は保存認証のメールを出す（カタログ非依存）ため、送信時補正の不変性だけを見る。
    if (provider!=='codex') assert.deepEqual(judge(text).missing,[],provider);
    assert.equal(annotateAccounts(text),text,provider);
  }
});
test('notify-time annotation adds the catalog account and splits a URL glued to Japanese',async()=>{
  const { annotateAccounts } = await import('./url-account-gate.mjs');
  const out=annotateAccounts('サービス停止。契約したアカウントで https://platform.deepseek.com/を開いて確認し、');
  assert.match(out,/https:\/\/platform\.deepseek\.com\/ を開いて/);
  assert.match(out,/開くアカウント: \*\*seisaku-team@orgiast\.jp\*\*/);
  assert.equal(annotateAccounts('停止しました'),'停止しました');
});
test('billing is substituted and notified even without auto top-up',async t=>{
  const h=fixture(t);const sent=[];
  const probe=async p=>p==='deepseek'?{code:1,text:'HTTP 402 Insufficient Balance'}:{code:0,text:'PONG'};
  const r=await laneDoctorProbe({home:h,now,probe,notify:async text=>{sent.push(text);return {delivered:'dm'};},listWsl:async()=>'Ubuntu'});
  assert.equal(r.lanes.deepseek.reason,'billing');
  assert.ok(!r.deadNeedsUser.some(x=>x.provider==='deepseek'));
  assert.deepEqual(r.substituted,[{provider:'deepseek',via:'openrouter'}]);
  assert.equal(sent.filter(text=>/deepseek/i.test(text)).length,1);
  assert.equal(r.lanes.deepseek.via,'openrouter');
  assert.match(summarize(r),/deepseek ✅\(OpenRouter経由\)/);
});
test('a fresh failed Codex probe is re-measured instead of being reused',async t=>{
  const h=fixture(t);
  write(h,'lane-health.json',{lanes:{codex:{alive:false,reason:'probe_failed',probedAt:new Date(now-60_000).toISOString()}}});
  const probe=async()=>({code:0,text:'PONG'});
  const r=await laneDoctorProbe({home:h,now,probe,notify:async()=>({delivered:'dm'}),listWsl:async()=>'Ubuntu'});
  assert.equal(r.lanes.codex.alive,true);
});
test('wsl --status はタイムアウトと即時エラーを区別する', async () => {
  for (const [error, timedOut] of [[null, false], [{ code: 'ENOENT' }, false], [{ signal: 'SIGTERM' }, false], [{ killed: true, signal: 'SIGKILL' }, true], [{ code: 'ETIMEDOUT' }, true]]) {
    const result = await checkWslStatus({ execFileImpl(command, args, options, done) {
      assert.equal(command, 'wsl');
      assert.deepEqual(args, ['--status']);
      assert.equal(options.timeout, 20_000);
      assert.equal(options.killSignal, 'SIGKILL');
      done(error);
    } });
    assert.equal(result.timedOut, timedOut);
  }
});
test('Codex probe 失敗時に WSL が無応答なら physical_operation に分類する', async t => {
  const h = fixture(t); let checks = 0;
  const r = await laneDoctorProbe({ home: h, now, platform: 'win32', providers: ['codex'], listWsl: () => 'Ubuntu',
    probe: async () => ({ code: 1, text: '' }), runWsl: () => ({ status: 0 }), wslStatusCheck: async () => { checks++; return { responsive: false, timedOut: true }; }, notify: async () => ({ delivered: 'test' }) });
  assert.equal(checks, 1);
  assert.equal(r.lanes.codex.reason, 'dead:physical_operation');
  assert.match(r.lanes.codex.error, /WSL.*無応答.*PC 再起動.*WslService 再起動/);
  assert.equal(r.lanes.codex.probeEvidence, r.lanes.codex.error);
  assert.ok(r.deadNeedsUser.some(item => item.provider === 'codex' && item.reason === 'dead:physical_operation'));
  assert.match(notificationText(r.deadNeedsUser.find(item => item.provider === 'codex'), h), /原因: WSL が無応答/);
});
test('Codex probe 失敗時に WSL が応答すれば probe_failed のままにする', async t => {
  const h = fixture(t); let checks = 0;
  const r = await laneDoctorProbe({ home: h, now, platform: 'win32', providers: ['codex'], listWsl: () => 'Ubuntu',
    probe: async () => ({ code: 1, text: 'codex failed' }), wslStatusCheck: async () => { checks++; return { responsive: true, timedOut: false }; }, notify: async () => ({ delivered: 'test' }) });
  assert.equal(checks, 1);
  assert.equal(r.lanes.codex.reason, 'probe_failed');
  assert.equal(r.lanes.codex.probeEvidence, 'exit 1');
});
test('notification reports key owner only from comments',t=>{const h=fixture(t);fs.appendFileSync(path.join(h,'.claude/gemini.env'),'# owner: owner@example.com\n');const text=notificationText({provider:'gemini',reason:'dead:payment_required'},h);assert.match(text,/owner@example.com/);assert.ok(!text.includes('test-fixture'));});
test('successful probe supersedes older limit history; expired cooldown becomes recheckable',t=>{
  const h=fixture(t),stamp=new Date(now-1000).toISOString();
  fs.writeFileSync(path.join(h,'.claude/provider-limit-history.jsonl'),JSON.stringify({provider:'deepseek',t:new Date(now-2000).toISOString(),until:now+3600000})+'\n');
  write(h,'lane-health.json',{lanes:{deepseek:{alive:true,reason:'probe_ok',probedAt:stamp},glm:{alive:false,reason:'cooldown',until:now-1,probedAt:stamp}}});
  const r=laneDoctorQuick({home:h,now});assert.equal(r.lanes.deepseek.alive,true);assert.equal(r.lanes.glm.alive,false);assert.equal(r.lanes.glm.reason,'configured:unprobed');
});
test('failed notification is retried, while successful delivery is deduped',async t=>{
  const h=fixture(t);let calls=0;
  const probe=async p=>p==='gemini'?{code:1,text:'HTTP 402'}:{code:0,text:'PONG'};
  const notify=async()=>{calls++;return {delivered:calls===1?'none':'dm'};};
  for(let i=0;i<3;i++)await laneDoctorProbe({platform: 'linux',home:h,now:now+i*1000,probe,notify});
  assert.equal(calls,2);
});

for (const filename of ['provider-limit-history.jsonl', 'codex-limit-history.jsonl']) {
  test(`active usage limit skips live probe; after until expires a successful probe survives two stale quick runs with older ${filename}`, async t => {
    const h = fixture(t), until = now + 86400000;
    fs.writeFileSync(path.join(h, '.claude', filename), JSON.stringify({ provider: 'codex', t: now - 1000, until, reason: 'usage_limit_no_fallback' }) + '\n');
    const during = [];
    const skipped = await laneDoctorProbe({ platform: 'linux', home: h, now, providers: ['codex'], probe: async (p) => { during.push(p); return { code: 0, text: 'PONG' }; }, notify: async () => ({ delivered: 'test' }) });
    assert.deepEqual(during, []);
    assert.equal(skipped.lanes.codex.alive, false);
    const later = until + 1, stamp = new Date(later).toISOString();
    const probed = await laneDoctorProbe({ platform: 'linux', home: h, now: later, providers: ['codex'], probe: async () => ({ code: 0, text: 'PONG' }), notify: async () => ({ delivered: 'test' }) });
    assert.equal(probed.lanes.codex.lastProbeOkAt, stamp);
    for (const minutes of [31, 49]) {
      const result = laneDoctorQuick({ home: h, now: later + minutes * 60000 });
      assert.equal(result.lanes.codex.alive, true);
      assert.equal(result.lanes.codex.reason, 'probe_ok:stale');
      assert.equal(result.lanes.codex.probedAt, stamp);
      assert.equal(result.lanes.codex.lastProbeOkAt, stamp);
      assert.equal(result.lanes.codex.probeReason, 'auth_ok:probe_ok');
      assert.ok(summarize(result).includes(`codex ✅(stale ${minutes}m)`));
    }
  });
  test(`ignores until beyond seven days in ${filename}`, t => {
    const h = fixture(t), until = now + 100 * 86400000;
    fs.writeFileSync(path.join(h, '.claude', filename), JSON.stringify({ provider: 'codex', t: now - 1000, until, reason: 'usage_limit_no_fallback' }) + '\n');
    const result = laneDoctorQuick({ home: h, now });
    assert.equal(result.lanes.codex.alive, true);
    assert.deepEqual(result.ignored, [{ provider: 'codex', reason: 'until_beyond_7d', until }]);
  });
}
test('newer limits block without erasing probe history across quick runs', async t => {
  const h = fixture(t), stamp = new Date(now).toISOString();
  await laneDoctorProbe({platform: 'linux', home: h, now, probe: async () => ({ code: 0, text: 'PONG' }) });
  fs.writeFileSync(path.join(h, '.claude/codex-limit-history.jsonl'), JSON.stringify({ t: now + 1000, until: now + 86400000, reason: 'usage_limit_no_fallback' }) + '\n');
  for (const minutes of [31, 32]) {
    const result = laneDoctorQuick({ home: h, now: now + minutes * 60000 });
    assert.equal(result.lanes.codex.alive, false);
    assert.equal(result.lanes.codex.reason, 'quota_wait');
    assert.equal(result.lanes.codex.until, now + 86400000);
    assert.equal(result.lanes.codex.lastProbeOkAt, stamp);
    assert.equal(result.lanes.codex.probedAt, stamp);
  }
});
test('migrates legacy successful probe and keeps seven-day boundary valid', t => {
  const h = fixture(t), stamp = new Date(now - 49 * 60000).toISOString();
  write(h, 'lane-health.json', { lanes: { codex: { alive: true, reason: 'auth_ok:probe_ok', probedAt: stamp } } });
  let result = laneDoctorQuick({ home: h, now });
  assert.equal(result.lanes.codex.lastProbeOkAt, stamp);
  assert.equal(result.lanes.codex.reason, 'probe_ok:stale');
  fs.writeFileSync(path.join(h, '.claude/codex-limit-history.jsonl'), JSON.stringify({ t: now, until: now + 7 * 86400000, reason: 'usage_limit' }) + '\n');
  result = laneDoctorQuick({ home: h, now });
  assert.equal(result.lanes.codex.alive, false);
  assert.deepEqual(result.ignored, []);
});

test('cached and failed probes retain the last real success time', async t => {
  const h = fixture(t), stamp = new Date(now).toISOString();
  const probe = async () => ({ code: 0, text: 'PONG' });
  await laneDoctorProbe({platform: 'linux', home: h, now, probe });
  const cached = await laneDoctorProbe({platform: 'linux', home: h, now: now + 60000, probe });
  assert.equal(cached.lanes.codex.lastProbeOkAt, stamp);
  assert.equal(cached.lanes.codex.probedAt, stamp);
  const failed = await laneDoctorProbe({platform: 'linux', home: h, now: now + 31 * 60000,
    probe: async () => ({ code: 1, text: 'HTTP 429 retry in 1 hour' }) });
  assert.equal(failed.lanes.codex.lastProbeOkAt, stamp);
  assert.equal(failed.lanes.codex.probeReason, 'cooldown');
  const quick = laneDoctorQuick({ home: h, now: now + 62 * 60000 });
  assert.equal(quick.lanes.codex.alive, false);
  assert.equal(quick.lanes.codex.lastProbeOkAt, stamp);
  assert.equal(quick.lanes.codex.probedAt, failed.lanes.codex.probedAt);
  assert.equal(quick.lanes.codex.probeReason, 'cooldown');
});
test('unprobed configuration remains distinct and equal-time limits are superseded', t => {
  const h = fixture(t), stamp = new Date(now).toISOString();
  assert.equal(laneDoctorQuick({ home: h, now }).lanes.codex.reason, 'configured:unprobed');
  write(h, 'lane-health.json', { lanes: { codex: { alive: true, reason: 'auth_ok:probe_ok', probedAt: stamp, lastProbeOkAt: stamp } } });
  fs.writeFileSync(path.join(h, '.claude/codex-limit-history.jsonl'), JSON.stringify({ t: now, until: now + 86400000 }) + '\n');
  for (const minutes of [31, 32]) assert.equal(laneDoctorQuick({ home: h, now: now + minutes * 60000 }).lanes.codex.alive, true);
});

test('Gemini billing notification includes official steps, account, outcome and fallback', t => {
  const text = notificationText({provider:'gemini',reason:'billing',error:'HTTP 402 Your prepayment credits are depleted'},fixture(t));
  for (const expected of ['https://aistudio.google.com/billing', 'seisaku-team@orgiast.jp', 'まず無料枠・既存契約内の他AIレーンを実測', '比較表の最後']) assert.ok(text.includes(expected), expected);
  assert.ok(!text.includes('設定して保存'));
  assert.match(text,/\n根拠: https:\/\/ai.google.dev\/gemini-api\/docs\/billing$/);
});
test('needsNativeCodexProbe is win32-only and follows the WSL distro listing', () => {
  // 非 win32 は常に false（WSL 経路があるので --allow-native は不要）。
  assert.equal(needsNativeCodexProbe({ platform: 'linux', env: {}, spawn: () => { throw new Error('must not spawn'); } }), false);
  // 注入値は実機を見ずに分岐を固定できる（テストを非決定的にしない）。
  assert.equal(needsNativeCodexProbe({ platform: 'win32', env: { LANE_DOCTOR_WSL_PROBE: 'absent' } }), true);
  assert.equal(needsNativeCodexProbe({ platform: 'win32', env: { LANE_DOCTOR_WSL_PROBE: 'present' } }), false);
  // wsl -l -q の status!=0（WSL 無効）または distro 0 件は native 経路。
  assert.equal(needsNativeCodexProbe({ platform: 'win32', env: {}, spawn: () => ({ status: 1, stdout: '' }) }), true);
  assert.equal(needsNativeCodexProbe({ platform: 'win32', env: {}, spawn: () => ({ status: 0, stdout: '\u0000\r\n' }) }), true);
  assert.equal(needsNativeCodexProbe({ platform: 'win32', env: {}, spawn: () => ({ status: 0, stdout: 'Ubuntu\r\n' }) }), false);
});


test('最新 probe 失敗は過去の成功で復活しない', t => {
  const h=fixture(t), stamp=new Date(now-4*86400000).toISOString();
  write(h,'lane-health.json',{lanes:{codex:{alive:false,reason:'probe_failed',probeReason:'probe_failed',probedAt:new Date(now-3600000).toISOString(),lastProbeOkAt:stamp}}});
  const r=laneDoctorQuick({home:h,now});assert.equal(r.lanes.codex.alive,false);assert.equal(r.lanes.codex.reason,'probe_failed:stale');assert.match(summarize(r),/codex ❌\(probe_failed, 前回OK/);
});
test('WSL 不在の書き込み修復成功と quick 表示',async t=>{
  const h=fixture(t);let calls=0;
  const r=await laneDoctorProbe({platform: 'linux',home:h,now,platform:'win32',listWsl:()=>'',nativeWriteProbe:async()=>{calls++;return {code:0};},probe:async()=>({code:0,text:'PONG'}),notify:async()=>({delivered:'dm'})});
  assert.equal(calls,1);assert.equal(r.lanes.codex.reason,'native_ok');assert.equal(r.lanes.codex.alive,true);assert.ok(r.repairs.some(r=>typeof r==='string'&&r.includes('ネイティブ')));assert.match(summarize(laneDoctorQuick({home:h,now:now+1000})),/修復:.*ネイティブ/);
});
test('ネイティブ修復失敗は操作を1件通知し24h抑止',async t=>{
  const h=fixture(t);let calls=0;const opts={home:h,now,platform:'win32',listWsl:()=>'',nativeWriteProbe:async()=>({code:1,text:'writing is blocked by read-only sandbox'}),probe:async()=>({code:0,text:'PONG'}),notify:async text=>{calls++;assert.match(text,/原因:.*試した修復:.*残る操作:/);return {delivered:'dm'};}};
  const r=await laneDoctorProbe(opts);assert.equal(r.deadNeedsUser.filter(x=>x.provider==='codex').length,1);assert.match(r.deadNeedsUser.find(x=>x.provider==='codex').fix,/wsl.exe --install --no-distribution/);
  await laneDoctorProbe({platform: 'linux',...opts,now:now+60000});assert.equal(calls,1);
});
test('ネイティブ書き込み probe の一過性失敗は再試行で吸収し通知しない(2026-11-07 誤通知)',async t=>{
  const h=fixture(t);let calls=0;const opts={home:h,now,platform:'win32',listWsl:()=>'',nativeWriteProbe:async()=>{calls++;return calls===1?{code:1,text:'起動失敗'}:{code:0};},probe:async()=>({code:0,text:'PONG'}),notify:async()=>({delivered:'dm'})};
  const r=await laneDoctorProbe(opts);assert.equal(calls,2);assert.equal(r.lanes.codex.alive,true);assert.equal(r.lanes.codex.reason,'native_ok');assert.equal(r.deadNeedsUser.filter(x=>x.provider==='codex').length,0);
});
test('ネイティブ書き込み probe のタイムアウトは再試行せず物理操作を通知する',async t=>{
  const h=fixture(t);let calls=0;const sent=[];
  const r=await laneDoctorProbe({home:h,now,platform:'win32',providers:['codex'],listWsl:()=>'',nativeWriteProbe:async()=>{calls++;return {code:1,timedOut:true,text:'タイムアウト(180s)'};},probe:async()=>({code:0,text:'PONG'}),notify:async text=>{sent.push(text);return {delivered:'dm'};}});
  assert.equal(calls,1);assert.equal(r.lanes.codex.reason,'dead:physical_operation');assert.match(r.lanes.codex.userFix,/管理者権限.*WSL サービス.*再起動/);assert.ok(sent.some(text=>text.includes('WSL')));
});
test('ネイティブ書き込み probe は全失敗本文を残す',async t=>{
  const h=fixture(t);let calls=0;
  const r=await laneDoctorProbe({home:h,now,platform:'win32',providers:['codex'],listWsl:()=>'',nativeWriteProbe:async()=>({code:1,text:++calls===1?'A':'B'}),probe:async()=>({code:0,text:'PONG'}),notify:async()=>({delivered:'dm'})});
  assert.equal(calls,2);assert.match(r.lanes.codex.error,/1回目: A/);assert.match(r.lanes.codex.error,/2回目: B/);
});
test('ネイティブ書き込み probe の各試行は共有予算でなく専用 timeout を使う',async t=>{
  const h=fixture(t),timeouts=[];
  await laneDoctorProbe({home:h,now,platform:'win32',providers:['codex'],budgetMs:10,nativeTimeoutMs:12345,listWsl:()=>'',nativeWriteProbe:async({timeoutMs})=>{timeouts.push(timeoutMs);return {code:1,text:'A'};},probe:async()=>({code:0,text:'PONG'}),notify:async()=>({delivered:'dm'})});
  assert.deepEqual(timeouts,[12345,12345]);
});
test('read-only sandbox の native 失敗だけは physical_operation に分類する',async t=>{
  const h=fixture(t);
  const r=await laneDoctorProbe({home:h,now,platform:'win32',providers:['codex'],listWsl:()=>'',nativeWriteProbe:async()=>({code:1,text:'writing is blocked by read-only sandbox'}),probe:async()=>({code:0,text:'PONG'}),notify:async()=>({delivered:'dm'})});
  assert.equal(r.lanes.codex.reason,'dead:physical_operation');
});
test('danger-full-access のログを含む一般失敗は physical_operation に分類しない',async t=>{
  const h=fixture(t);
  const r=await laneDoctorProbe({home:h,now,platform:'win32',providers:['codex'],listWsl:()=>'',nativeWriteProbe:async()=>({code:1,text:'sandbox: danger-full-access\nsome other error'}),probe:async()=>({code:0,text:'PONG'}),notify:async()=>({delivered:'dm'})});
  assert.equal(r.lanes.codex.reason,'probe_failed');
  assert.equal(r.lanes.codex.tried,undefined);
});
test('WSL 列挙失敗(null)でも書き込み修復成功 → native_ok', async t => {
  const h = fixture(t);
  const r = await laneDoctorProbe({home:h,now,platform:'win32',providers:['codex'],listWsl:()=>null,nativeWriteProbe:async()=>({code:0}),probe:async()=>({code:0,text:'PONG'}),notify:async()=>({delivered:'dm'})});
  assert.equal(r.lanes.codex.alive,true);
  assert.equal(r.lanes.codex.reason,'native_ok');
});
test('WSL 列挙失敗(null)＋ネイティブ書き込み失敗 → dead:physical_operation', async t => {
  const h = fixture(t);
  const r = await laneDoctorProbe({home:h,now,platform:'win32',providers:['codex'],listWsl:()=>null,
    nativeWriteProbe:async()=>({code:1,text:''}),runWsl:()=>({status:1,stderr:'WSL service unavailable'}),
    probe:async()=>({code:0,text:'PONG'}),notify:async()=>({delivered:'dm'})});
  assert.equal(r.lanes.codex.alive,false);
  assert.equal(r.lanes.codex.reason,'dead:physical_operation');
});
test('WSL 列挙成功でも空の Codex probe と verbose 列挙タイムアウトは physical_operation', async t => {
  const h = fixture(t), calls = [];
  const r = await laneDoctorProbe({ home:h, now, platform:'win32', providers:['codex'], listWsl:()=>'Ubuntu',
    probe:async()=>({code:1,text:''}), runWsl:async(...args)=>{ calls.push(args); return {status:null,error:{code:'ETIMEDOUT'}}; },
    notify:async()=>({delivered:'dm'}) });
  assert.equal(r.lanes.codex.reason, 'dead:physical_operation');
  assert.match(r.lanes.codex.tried, /wsl\.exe --list --verbose/);
  assert.match(r.lanes.codex.userFix, /LxssManager/);
  assert.deepEqual(calls, [['wsl.exe', ['--list', '--verbose'], {timeout:10_000,encoding:'utf8',windowsHide:true}]]);
});
test('空の Codex probe でも verbose 列挙成功なら probe_failed のまま', async t => {
  const h = fixture(t); let calls = 0;
  const r = await laneDoctorProbe({ home:h, now, platform:'win32', providers:['codex'], listWsl:()=>'Ubuntu',
    probe:async()=>({code:1,text:''}), runWsl:async()=>{ calls++; return {status:0,stdout:'Ubuntu'}; }, wslStatusCheck:async()=>({responsive:true,timedOut:false}),
    notify:async()=>({delivered:'dm'}) });
  assert.equal(calls, 1);
  assert.equal(r.lanes.codex.reason, 'probe_failed');
  assert.equal(r.lanes.codex.tried, undefined);
});
test('空の Codex probe と verbose 列挙の非0終了は physical_operation', async t => {
  const h = fixture(t);
  const r = await laneDoctorProbe({ home:h, now, platform:'win32', providers:['codex'], listWsl:()=>'Ubuntu',
    probe:async()=>({code:1,text:''}), runWsl:async()=>({status:1,stderr:'WSL service unavailable'}),
    notify:async()=>({delivered:'dm'}) });
  assert.equal(r.lanes.codex.reason, 'dead:physical_operation');
  assert.ok(r.lanes.codex.tried);
  assert.ok(r.lanes.codex.userFix);
});
test('glm cooldown and explicitly tagged legacy history cannot block healthy Codex', t => {
  const h = fixture(t), until = now + 3600000;
  write(h, 'provider-cooldown.json', { glm: { until, reason: 'usage_limit' } });
  fs.writeFileSync(path.join(h, '.claude/codex-limit-history.jsonl'), JSON.stringify({ provider: 'glm', t: now - 1000, until, reason: 'usage_limit' }) + '\n');
  write(h, 'lane-health.json', { lanes: { codex: { alive: false, reason: 'quota_wait', until, probedAt: new Date(now - 1000).toISOString(), probeReason: 'auth_ok:probe_ok' } } });
  fs.writeFileSync(path.join(h, '.claude/executor-usage.jsonl'), JSON.stringify({ provider: 'codex', t: now - 500, status: 'ok' }) + '\n');
  const r = laneDoctorQuick({ home: h, now, save: false });
  assert.equal(r.lanes.codex.alive, true);
  assert.notEqual(r.lanes.codex.reason, 'quota_wait');
  assert.equal(r.lanes.codex.until, undefined);
  assert.equal(r.lanes.glm.reason, 'quota_wait');
});
test('all missing-key lanes require immediate repair and keyserve enrollment notification', t => {
  const h = fixture(t);
  for (const file of ['gemini.env','deepseek.env','zai.env','groq.env','openrouter.env']) fs.unlinkSync(path.join(h, '.claude', file));
  const r = laneDoctorQuick({ home: h, now, save: false });
  assert.equal(r.repairFirst.required, true);
  assert.ok(r.repairFirst.reasons.some(reason => reason.startsWith('missing_key:')));
  assert.ok(r.repairFirst.reasons.includes('keyserve_unenrolled'));
  assert.match(summarize(r), /\n🛑 安価AIレーン停止/);
  assert.deepEqual(r.deadNeedsUser.filter(item => item.provider === 'keyserve').map(item => item.reason), ['keyserve_unenrolled']);
});
test('all live lanes do not require repair or add a stop line', t => {
  const h = fixture(t), stamp = new Date(now).toISOString();
  write(h, 'lane-health.json', { lanes: Object.fromEntries(['codex','gemini','deepseek','glm','groq','openrouter'].map(provider => [provider, { alive: true, reason: 'probe_ok', probedAt: stamp, lastProbeOkAt: stamp, probeReason: 'probe_ok' }])) });
  const r = laneDoctorQuick({ home: h, now, save: false });
  assert.equal(r.repairFirst.required, false);
  assert.doesNotMatch(summarize(r), /🛑/);
});

test('missing Gemini key uses live OpenRouter without requiring repair', t => {
  const h = fixture(t);
  fs.unlinkSync(path.join(h, '.claude/gemini.env'));
  const r = laneDoctorQuick({ home: h, now, save: false });
  assert.deepEqual(r.substituted, [{ provider: 'gemini', via: 'openrouter' }]);
  assert.equal(r.lanes.gemini.via, 'openrouter');
  assert.ok(r.askOrder.includes('gemini'));
  assert.equal(r.repairFirst.required, false);
  assert.doesNotMatch(summarize(r), /🛑/);
  assert.match(summarize(r), /gemini ✅\(OpenRouter経由\)/);
});

test('missing Gemini key remains a repair stop when OpenRouter is dead', t => {
  const h = fixture(t);
  fs.unlinkSync(path.join(h, '.claude/gemini.env'));
  fs.unlinkSync(path.join(h, '.claude/openrouter.env'));
  const r = laneDoctorQuick({ home: h, now, save: false });
  assert.ok(!r.substituted.some(({ provider }) => provider === 'gemini'));
  assert.ok(r.repairFirst.reasons.some(reason => reason.split(':')[1]?.split(',').includes('gemini')));
  assert.equal(r.repairFirst.required, true);
  assert.match(summarize(r), /🛑/);
});

test('gemini/grok billing uses ledger OpenRouter substitute and is not a repair stop', async t => {
  const { repairContext, pendingRepairs } = await import('./lib/lane-repair-state.mjs');
  const { evaluateRepairFirst } = await import('./lane-repair-first-gate.mjs');
  const h = fixture(t);
  fs.writeFileSync(path.join(h, '.claude/xai.env'), 'XAI_API_KEY=test-fixture\n');
  const stamp = new Date(now).toISOString();
  write(h, 'lane-health.json', {
    lanes: {
      gemini: { alive: false, reason: 'billing', probedAt: stamp, error: 'HTTP 402' },
      grok: { alive: false, reason: 'billing', probedAt: stamp, error: 'HTTP 402' },
      openrouter: { alive: true, reason: 'probe_ok', probedAt: stamp, lastProbeOkAt: stamp, probeReason: 'probe_ok' },
      codex: { alive: true, reason: 'probe_ok', probedAt: stamp, lastProbeOkAt: stamp, probeReason: 'probe_ok' },
      deepseek: { alive: true, reason: 'probe_ok', probedAt: stamp, lastProbeOkAt: stamp, probeReason: 'probe_ok' },
      glm: { alive: true, reason: 'probe_ok', probedAt: stamp, lastProbeOkAt: stamp, probeReason: 'probe_ok' },
      groq: { alive: true, reason: 'probe_ok', probedAt: stamp, lastProbeOkAt: stamp, probeReason: 'probe_ok' },
    },
  });
  const r = laneDoctorQuick({ home: h, now, save: false });
  assert.ok(r.substituted.some(s => s.provider === 'gemini' && s.via === 'openrouter'));
  assert.ok(r.substituted.some(s => s.provider === 'grok' && s.via === 'openrouter'));
  assert.equal(r.lanes.gemini.via, 'openrouter');
  assert.equal(r.lanes.grok.via, 'openrouter');
  assert.match(summarize(r), /gemini ✅\(OpenRouter経由\)/);
  assert.match(summarize(r), /grok ✅\(OpenRouter経由\)/);
  assert.equal(r.repairFirst.required, false);
  assert.doesNotMatch(summarize(r), /🛑/);
  assert.doesNotMatch(repairContext(r, h, now), /gemini: 残高不足|grok: 残高不足/);
  assert.equal(pendingRepairs(r, h, now).length, 0);
  fs.writeFileSync(path.join(h, '.claude/lane-health.json'), JSON.stringify(r));
  assert.equal(evaluateRepairFirst({ tool_name: 'Edit' }, { home: h, now }).decision, 'pass');
});

test('WSL-only auth configures Codex, probes it, and supplies notification account', async t => {
  const home = fixture(t);
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}');
  const token = `x.${Buffer.from(JSON.stringify({ email: 'wsl@example.com' })).toString('base64url')}.x`;
  const spawnImpl = (_, args) => ({ status: 0, stdout: args[0] === '-l' ? 'Ubuntu' : JSON.stringify({ tokens: { id_token: token } }) });
  const options = { home, now, platform: 'win32', spawnImpl };
  assert.equal(laneDoctorQuick({ ...options, save: false }).lanes.codex.reason, 'configured:unprobed');
  const calls = [], sent = [];
  const result = await laneDoctorProbe({ ...options, listWsl: () => 'Ubuntu', probe: async (provider, opts) => {
    if (provider === 'codex') calls.push(opts.dryRun === true);
    return provider === 'codex' && !opts.dryRun ? { code: 1, text: 'HTTP 401' } : { code: 0, text: 'PONG' };
  }, notify: async text => { sent.push(text); return { delivered: 'test' }; } });
  assert.deepEqual(calls, [true, false]);
  assert.equal(result.lanes.codex.reason, 'dead:oauth_consent');
  assert.ok(sent.some(text => text.includes('**wsl@example.com**')));
});

test('provider selection probes only Codex using WSL-only auth', async t => {
  const home = fixture(t);
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}');
  const calls = [];
  const result = await laneDoctorProbe({ home, now, platform: 'win32', providers: ['codex'],
    spawnImpl: (_, args) => ({ status: 0, stdout: args[0] === '-l' ? 'Ubuntu' : JSON.stringify({ tokens: { id_token: 'fixture-token' } }) }),
    listWsl: () => 'Ubuntu', probe: async (provider, options) => {
      calls.push([provider, options.dryRun === true]);
      return { code: 0, text: 'PONG' };
    }, notify: async () => ({ delivered: 'test' }) });
  assert.deepEqual(calls, [['codex', true], ['codex', false]]);
  assert.equal(result.lanes.codex.reason, 'auth_ok:probe_ok');
  assert.equal(result.lanes.deepseek.reason, 'configured:unprobed');
});

test('missing Windows and WSL auth skips Codex probe with oauth_consent', async t => {
  const home = fixture(t);
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}');
  const result = await laneDoctorProbe({ home, now, platform: 'win32', spawnImpl: () => ({ status: 1 }),
    probe: async provider => { assert.notEqual(provider, 'codex'); return { code: 0, text: 'PONG' }; },
    notify: async () => ({ delivered: 'test' }), listWsl: () => 'Ubuntu' });
  assert.equal(result.lanes.codex.reason, 'dead:oauth_consent');
});

test('WSL Codex recovery stays healthy despite eleven pre-login failures', async t => {
  const home = fixture(t);
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}');
  fs.writeFileSync(path.join(home, '.claude/executor-usage.jsonl'), Array.from({ length: 11 }, () => JSON.stringify({ provider: 'codex', t: now - 1000, status: 'error', reason: 'HTTP 401' })).join('\n'));
  const options = { home, now, platform: 'win32', spawnImpl: (_, args) => ({ status: 0, stdout: args[0] === '-l' ? 'Ubuntu' : JSON.stringify({ tokens: { id_token: 'fixture-token' } }) }) };
  const result = await laneDoctorProbe({ ...options, listWsl: () => 'Ubuntu', probe: async () => ({ code: 0, text: 'PONG' }), notify: async () => ({ delivered: 'test' }) });
  assert.equal(result.lanes.codex.alive, true);
  assert.equal(result.lanes.codex.reason, 'auth_ok:probe_ok');
  assert.equal(laneDoctorQuick({ ...options, now: now + 1000, save: false }).lanes.codex.alive, true);
});

test('codex dry-probe timeout falls through to full probe instead of probe_failed', async t => {
  const home = fixture(t);
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}');
  const calls = [];
  const result = await laneDoctorProbe({ home, now, platform: 'win32', providers: ['codex'],
    spawnImpl: (_, args) => ({ status: 0, stdout: args[0] === '-l' ? 'Ubuntu' : JSON.stringify({ tokens: { id_token: 'fixture-token' } }) }),
    listWsl: () => 'Ubuntu', probe: async (provider, options) => {
      if (provider === 'codex') calls.push(options.dryRun === true);
      // dry は15秒上限のタイムアウト(code 1)。本番 probe は残り予算で PONG を返す（2026-11-06 実測と同じ形）。
      return provider === 'codex' && options.dryRun ? { code: 1, text: '' } : { code: 0, text: 'PONG' };
    }, notify: async () => ({ delivered: 'test' }) });
  assert.deepEqual(calls, [true, false]);
  assert.equal(result.lanes.codex.alive, true);
  assert.equal(result.lanes.codex.reason, 'auth_ok:probe_ok');
});

test('codex dry failure with real 401 still classifies oauth_consent', async t => {
  const home = fixture(t);
  fs.writeFileSync(path.join(home, '.codex/auth.json'), '{}');
  const result = await laneDoctorProbe({ home, now, platform: 'win32', providers: ['codex'],
    spawnImpl: (_, args) => ({ status: 0, stdout: args[0] === '-l' ? 'Ubuntu' : JSON.stringify({ tokens: { id_token: 'fixture-token' } }) }),
    listWsl: () => 'Ubuntu', probe: async (provider, options) => provider === 'codex' && options.dryRun ? { code: 1, text: '' } : { code: 1, text: 'HTTP 401 unauthorized' },
    notify: async () => ({ delivered: 'test' }) });
  assert.equal(result.lanes.codex.alive, false);
  assert.equal(result.lanes.codex.reason, 'dead:oauth_consent');
});

test('minified JS の長大な1行に含まれる unauthorized は oauth_consent に分類しない', async t => {
  const home = fixture(t);
  const text = `${'x'.repeat(2494)}unauthorized${'x'.repeat(2494)}`;
  const result = await laneDoctorProbe({ home, now, platform: 'linux', providers: ['codex'], probe: async () => ({ code: 1, text }), notify: async () => ({ delivered: 'test' }) });
  assert.equal(result.lanes.codex.reason, 'probe_failed');
});

test('shouldSkipLiveProbe: 回数制限・課金中は until まで実測しない', () => {
  const now = 1_700_000_000_000;
  assert.equal(shouldSkipLiveProbe({ reason: 'quota_wait', until: now + 1000 }, now), true);
  assert.equal(shouldSkipLiveProbe({ reason: 'daily_limit', until: now + 1000 }, now), true);
  assert.equal(shouldSkipLiveProbe({ reason: 'billing', until: now + 1000 }, now), true);
  assert.equal(shouldSkipLiveProbe({ reason: 'quota_wait', until: now }, now), false);
  assert.equal(shouldSkipLiveProbe({ reason: 'probe_ok' }, now), false);
  assert.equal(shouldSkipLiveProbe({ reason: 'disabled', until: now + 1000 }, now), true);
  assert.equal(shouldSkipLiveProbe({ reason: 'disabled:expired', until: now - 1 }, now), false);
  assert.equal(shouldSkipLiveProbe({ reason: 'quota_wait', probedAt: new Date(now - 10 * 60 * 1000).toISOString() }, now), true);
  assert.equal(shouldSkipLiveProbe({ reason: 'quota_wait', probedAt: new Date(now - 7 * 60 * 60 * 1000).toISOString() }, now), false);
});

test('期限切れの一時停止は probe 成功で戻り、失敗なら 6 時間延ばし、until 無しは残す', () => {
  const source = fs.readFileSync(new URL('./lane-doctor.mjs', import.meta.url), 'utf8');
  assert.match(source, /restoreExpiredDisabledLanes\(health, home, now, recovered\);\n\s*applyDisabledLanes\(health, home, now\);/);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lane-restore-'));
  fs.mkdirSync(path.join(home, '.claude'));
  const now = 1_700_000_000_000;
  const file = path.join(home, '.claude', 'lanes-disabled.json');
  fs.writeFileSync(file, JSON.stringify({
    'openrouter-free': { until: now - 1000, reason: 'failure_rate' },
    'cheap-code:deepseek': { until: now - 1000, reason: 'quality_validation' },
    gemini: { reason: 'manual' },
  }));
  const health = { lanes: { openrouter: { alive: true, reason: 'probe_ok' }, deepseek: { alive: false, reason: 'probe_failed' }, gemini: { alive: true, reason: 'probe_ok' } }, repairs: [] };
  const restored = restoreExpiredDisabledLanes(health, home, now);
  assert.deepEqual(restored, ['openrouter-free']);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data['openrouter-free'], undefined);
  assert.equal(data.gemini.reason, 'manual');
  assert.equal(data.gemini.until, undefined);
  assert.equal(data['cheap-code:deepseek'].until, now + 6 * 60 * 60 * 1000);
  fs.rmSync(home, { recursive: true, force: true });
});

test('quota_wait 中の groq は probe せず、期限後に自動で実測して復帰できる', async t => {
  const h = fixture(t), now = Date.now();
  const until = now + 3600_000;
  write(h, 'provider-cooldown.json', { groq: { until, reason: 'daily_limit' } });
  write(h, 'lane-health.json', { lanes: { groq: { alive: false, reason: 'quota_wait', until, probedAt: new Date(now - 1000).toISOString() } } });
  const probed = [];
  const skipped = await laneDoctorProbe({ platform: 'linux', home: h, now, providers: ['groq'], probe: async (p) => { probed.push(p); return { code: 1, text: 'should not run' }; }, notify: async () => ({ delivered: 'test' }) });
  assert.deepEqual(probed, []);
  assert.equal(skipped.lanes.groq.alive, false);
  assert.match(String(skipped.lanes.groq.reason), /quota_wait|daily_limit|cooldown|usage_limit/);
  const recovered = await laneDoctorProbe({ platform: 'linux', home: h, now: until + 1, providers: ['groq'], probe: async (p) => { probed.push(p); return { code: 0, text: 'PONG' }; }, notify: async () => ({ delivered: 'test' }) });
  assert.deepEqual(probed, ['groq']);
  assert.equal(recovered.lanes.groq.alive, true);
});

test('RPD の probe 失敗は翌日 UTC 0 時まで daily_limit にする', async t => {
  const h = fixture(t), now = Date.now();
  const text = 'HTTP429: Rate limit reached on requests per day (RPD): Limit 1000, Used 1000. Please try again in 1m26.4s.';
  const r = await laneDoctorProbe({ platform: 'linux', home: h, now, providers: ['groq'], probe: async () => ({ code: 1, text }), notify: async () => ({ delivered: 'test' }) });
  assert.equal(r.lanes.groq.alive, false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(h, '.claude', 'provider-cooldown.json'), 'utf8')).groq.reason, 'daily_limit');
  assert.equal(r.lanes.groq.until, nextUtcMidnight(new Date(now)));
});

test('質問順は安いレーンが先で、Gemini は同列の受け皿として残る', t => {
  const h = fixture(t), stamp = new Date(now).toISOString();
  write(h, 'lane-health.json', { lanes: Object.fromEntries(['codex','gemini','deepseek','glm','groq','openrouter'].map(provider => [provider, { alive: true, reason: 'probe_ok', probedAt: stamp, lastProbeOkAt: stamp, probeReason: 'probe_ok' }])) });
  const r = laneDoctorQuick({ home: h, now, save: false });
  assert.deepEqual(r.askOrder, ['groq', 'deepseek', 'openrouter', 'gemini']);
  assert.ok(!r.askOrder.includes('claude'));
});

test('probe で読んだ行番号付きの本文を停止理由にしない', async t => {
  const home = fixture(t);
  const text = '  429\tusage_limit\n402 | HTTP 402 insufficient balance\n401→HTTP 401 Unauthorized\n404\tHTTP 404 No endpoints found\nother failure';
  assert.doesNotMatch(nativeWriteProbeResult({ code: 1, text }, false).text, /usage_limit/);
  fs.writeFileSync(path.join(home, '.claude/executor-usage.jsonl'),
    JSON.stringify({ provider: 'codex', t: now - 1000, status: 'error', stderr: text }));
  const result = await laneDoctorProbe({ home, now, platform: 'linux', providers: ['codex'],
    probe: async () => ({ code: 1, text }), notify: async () => ({ delivered: 'test' }) });
  assert.equal(result.lanes.codex.reason, 'probe_failed');
  assert.equal(fs.existsSync(path.join(home, '.claude', 'provider-cooldown.json')), false);
});

test('Codex probe rejects Gemini 402 chain output, genuine direct 402 remains billing', async t => {
  for (const [text, extra, expected] of [
    ['[codex-do] cheap-first: Gemini HTTP 402 insufficient balance', {}, 'probe_inconclusive'],
    ['HTTP 402 insufficient balance', { viaChain: true }, 'probe_inconclusive'],
    ['Gemini HTTP 402 insufficient balance', {}, 'probe_inconclusive'],
    ['HTTP 402 insufficient balance', {}, 'billing'],
  ]) {
    const home = fixture(t);
    const result = await laneDoctorProbe({ home, now, platform: 'linux', providers: ['codex'], probe: async () => ({ code: 1, text, ...extra }), notify: async () => ({ delivered: 'test' }) });
    assert.equal(result.lanes.codex.reason, expected, text);
  }
});
test('recent real success requires two consecutive direct billing probes; success resets streak', async t => {
  const home = fixture(t);
  fs.writeFileSync(path.join(home, '.claude/executor-usage.jsonl'), JSON.stringify({ provider: 'codex', t: now - 1000, status: 'ok' }) + '\n');
  const options = { home, now, platform: 'linux', providers: ['codex'], probe: async () => ({ code: 1, text: 'HTTP 402 insufficient balance' }), notify: async () => ({ delivered: 'test' }) };
  assert.equal((await laneDoctorProbe(options)).lanes.codex.reason, 'probe_inconclusive');
  assert.equal((await laneDoctorProbe({ ...options, now: now + 1 })).lanes.codex.reason, 'billing');
});

test('Codex probe bypasses cheap-first and task routing with no fallback', async () => {
  const result = await runProbe('codex', { home: '/tmp/unused', timeoutMs: 1000, execFileImpl(exe, args, options, done) {
    assert.equal(options.env.CODEX_DO_CHEAP_FIRST, '0');
    assert.equal(options.env.CODEX_DO_SKIP_CURSOR_AGENT, '1');
    assert.ok(args.includes('--no-fallback'));
    assert.equal(args[args.indexOf('--kind') + 1], 'implement');
    done(null, 'PONG', '');
  } });
  assert.equal(result.code, 0);
});

test('non-Codex probe does not skip cursor-agent through its environment', async () => {
  const previous = process.env.CODEX_DO_SKIP_CURSOR_AGENT;
  process.env.CODEX_DO_SKIP_CURSOR_AGENT = '1';
  try {
    const result = await runProbe('gemini', { home: '/tmp/unused', timeoutMs: 1000, execFileImpl(exe, args, options, done) {
      assert.equal(options.env.CODEX_DO_CHEAP_FIRST, '0');
      assert.equal(options.env.CODEX_DO_SKIP_CURSOR_AGENT, undefined);
      done(null, 'PONG', '');
    } });
    assert.equal(result.code, 0);
  } finally {
    if (previous === undefined) delete process.env.CODEX_DO_SKIP_CURSOR_AGENT;
    else process.env.CODEX_DO_SKIP_CURSOR_AGENT = previous;
  }
});

test('chain success and quota cannot prove the requested Codex lane is alive or quota-limited', async t => {
  for (const code of [0, 1]) {
    const home = fixture(t);
    const result = await laneDoctorProbe({ home, now, platform: 'linux', providers: ['codex'], probe: async () => ({ code, text: '[routing] fallback backend=gemini\nHTTP 429 usage limit' }), notify: async () => ({ delivered: 'test' }) });
    assert.equal(result.lanes.codex.reason, 'probe_inconclusive');
    assert.equal(result.lanes.codex.viaChain, true);
    assert.equal(result.lanes.codex.probeResult, 'inconclusive');
  }
});

test('自動停止中も probe し、残高切れと枠切れを記録する。手動停止は probe しない', async t => {
  const home = fixture(t);
  const until = now + 3600_000;
  const entries = {
    gemini: { reason: 'failure_rate', until },
    deepseek: { reason: 'quality_validation', until },
    groq: { reason: 'manual', until },
  };
  write(home, 'lanes-disabled.json', entries);
  assert.equal(laneDoctorQuick({ home, now, save: false }).lanes.gemini.reason, 'disabled');
  const probed = [];
  await laneDoctorProbe({
    home, now, providers: ['gemini', 'deepseek', 'groq'],
    probe: async (provider, options) => {
      probed.push(provider);
      assert.equal(options.probeAutoDisabled, true);
      return { code: 1, text: provider === 'gemini' ? 'HTTP 402 prepayment credits are depleted' : 'HTTP 429 rate limit' };
    },
    notify: async () => ({ delivered: 'test' }),
  });
  assert.deepEqual(probed, ['gemini', 'deepseek']);
  const { lanes } = read(home, 'lane-health.json');
  assert.equal(lanes.gemini.reason, 'billing');
  assert.equal(lanes.deepseek.reason, 'quota_wait');
  assert.equal(lanes.groq.reason, 'disabled');
  assert.deepEqual(read(home, 'lanes-disabled.json'), entries);
  const quick = laneDoctorQuick({ home, now: now + 1, save: false });
  assert.equal(quick.lanes.gemini.reason, 'billing');
  assert.equal(quick.lanes.deepseek.reason, 'quota_wait');
});

test('直結または OpenRouter 経由で生存を確認した自動停止を解除する', async t => {
  const home = fixture(t);
  const until = now + 3600_000;
  const manual = { reason: 'manual', until };
  const untouched = { reason: 'failure_rate', until };
  write(home, 'lanes-disabled.json', {
    gemini: { reason: 'failure_rate', until },
    deepseek: { reason: 'quality_validation', until },
    'cheap-code:deepseek': { reason: 'quality_validation', until },
    glm: untouched,
    groq: manual,
  });
  const result = await laneDoctorProbe({
    home, now, providers: ['gemini', 'deepseek', 'openrouter'],
    probe: async provider => ({
      code: provider === 'gemini' ? 1 : 0,
      text: provider === 'gemini' ? 'HTTP 402 prepayment credits are depleted' : 'PONG',
    }),
    notify: async () => ({ delivered: 'test' }),
  });
  assert.equal(result.lanes.deepseek.alive, true);
  assert.equal(result.lanes.gemini.reason, 'billing');
  assert.equal(result.lanes.gemini.via, 'openrouter');
  assert.deepEqual(read(home, 'lanes-disabled.json'), { glm: untouched, groq: manual });
});

test('probe classifies missing candidate keys without requiring repair', async t => {
  const home = fixture(t);
  const error = '全候補が失敗しました: 利用可能なキーを持つ候補がありません';
  const health = await laneDoctorProbe({ home, now, platform: 'linux', providers: ['mistral'],
    probe: async () => ({ code: 1, text: error }), notify: async () => ({ delivered: 'test' }) });
  assert.equal(health.lanes.mistral.alive, false);
  assert.equal(health.lanes.mistral.reason, 'missing_key');
  assert.equal(health.lanes.mistral.probeReason, 'missing_key');
  assert.equal(health.lanes.mistral.error, error);
  assert.ok(!pendingRepairs(health, home, now).some(row => row.lane === 'mistral'));
});

test('grok is excluded from default probes and included only when explicitly requested', async t => {
  const home = fixture(t);
  fs.writeFileSync(path.join(home, '.claude', 'xai.env'), 'XAI_API_KEY=fixture');
  const seen = [];
  const options = { home, now, platform: 'linux', probe: async provider => { seen.push(provider); return { code: 0, text: 'PONG' }; }, notify: async () => ({ delivered: 'test' }) };
  await laneDoctorProbe(options);
  assert.ok(!seen.includes('grok')); assert.ok(seen.includes('groq'));
  seen.length = 0;
  await laneDoctorProbe({ ...options, providers: ['grok'] });
  assert.deepEqual(seen, ['grok']);
});

test('runProbe labels ordinary and Codex health checks; explicit grok probes use X category', async () => {
  for (const provider of ['groq', 'codex', 'grok']) {
    let captured;
    await runProbe(provider, { home: '/tmp', timeoutMs: 1000, execFileImpl(command, args, options, done) { captured = { args, options }; done(null, 'PONG', ''); } });
    const expected = provider === 'grok' ? 'x_research' : 'health_probe';
    if (provider !== 'codex') assert.equal(captured.args[captured.args.indexOf('--category') + 1], expected);
    assert.equal(captured.options.env.ORGIAST_LLM_CATEGORY, expected);
  }
});

test('本文のない length 応答でも OpenRouter は生存し、到達の根拠を記録する', async t => {
  const home = fixture(t);
  const result = await laneDoctorProbe({ home, now, platform: 'linux', providers: ['openrouter'],
    probe: async () => ({ code: 0, text: '(出力なし)\n[probe-reachable] finish_reason=length\n[openrouter:openai/gpt-oss-120b]' }),
    notify: async () => ({ delivered: 'test' }) });
  assert.equal(result.lanes.openrouter.alive, true);
  assert.equal(result.lanes.openrouter.probeResult, 'alive');
  assert.match(read(home, 'lane-health.json').lanes.openrouter.probeEvidence, /HTTP 2xx.*finish_reason=length/);
});

test('OpenRouter の別モデルに直近の成功があれば、個別 probe の失敗でレーンを停止しない', async t => {
  const home = fixture(t);
  const failed = 'openai/gpt-oss-120b';
  const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
  write(home, 'lanes-disabled.json', { openrouter: { reason: 'failure_rate', until: now + 3600_000 } });
  fs.writeFileSync(ledger, JSON.stringify({ t: now - 1000, provider: 'openrouter', model: 'deepseek/deepseek-v4-flash', status: 'ok' }) + '\n');
  const result = await laneDoctorProbe({ home, now, platform: 'linux', providers: ['openrouter'],
    probe: async () => ({ code: 1, text: `フォールバック全滅: openrouter:${failed} unusable: PONG 応答がありません` }),
    notify: async () => ({ delivered: 'test' }) });
  const state = result.lanes.openrouter;
  assert.equal(state.alive, true);
  assert.equal(state.reason, 'real_ok_other_model');
  assert.equal(state.probeReason, 'probe_failed');
  assert.equal(state.probeModel, failed);
  assert.ok(result.askOrder.includes('openrouter'));
  assert.equal(read(home, 'lanes-disabled.json').openrouter, undefined);
  assert.equal(laneDoctorQuick({ home, now, save: false, platform: 'linux' }).lanes.openrouter.alive, true);
  assert.equal(laneDoctorQuick({ home, now: now + 30 * 60_000, save: false, platform: 'linux' }).lanes.openrouter.alive, false);
});

test('OpenRouter の成功 probe は同じモデルで30分だけ再利用する', async t => {
  const home = fixture(t);
  let probes = 0;
  const options = { home, platform: 'linux', providers: ['openrouter'],
    probe: async () => { probes++; return { code: 0, text: 'PONG' }; },
    notify: async () => ({ delivered: 'test' }) };
  await laneDoctorProbe({ ...options, now });
  const again = await laneDoctorProbe({ ...options, now: now + 29 * 60_000 });
  assert.equal(probes, 1);
  assert.equal(again.lanes.openrouter.lastProbeOkAt, new Date(now).toISOString());
  await laneDoctorProbe({ ...options, now: now + 30 * 60_000 });
  assert.equal(probes, 2);
});

test('budget refusal and shared probes preserve the previous lane without refreshing probedAt', async t => {
  for (const [code, marker, skipped] of [[75, '[probe-budget]', 'probe_budget'], [0, '[probe-shared]', 'probe_shared'], [1, '[probe-shared]', 'probe_shared']]) {
    const h = fixture(t);
    const before = { alive: true, reason: 'probe_ok', probedAt: new Date(now - 60000).toISOString(), lastProbeOkAt: new Date(now - 60000).toISOString(), probeResult: 'alive', custom: 'preserve' };
    write(h, 'lane-health.json', { lanes: { groq: before } });
    const result = await laneDoctorProbe({ home: h, now, platform: 'linux', providers: ['groq'], probe: async () => ({ code, text: marker }), notify: async () => ({ delivered: 'none' }) });
    assert.deepEqual(result.lanes.groq, before);
    assert.deepEqual(read(h, 'lane-health.json').lanes.groq, before);
    assert.equal(result.probeResults.groq.skipped, skipped);
  }
});

test('native write probe preserves budget and shared markers even without read-back', () => {
  for (const result of [{ code: 75, text: '[probe-budget] cap' }, { code: 0, text: '[probe-shared] codex PONG' }]) {
    assert.deepEqual(nativeWriteProbeResult(result, false), result);
  }
});

test('Windows native probe budget/shared failures are not retried or rewritten as dead', async t => {
  for (const [code, text, skipped] of [[75, '[probe-budget] capped', 'probe_budget'], [1, '[probe-shared] cached failure', 'probe_shared']]) {
    const h = fixture(t);
    const before = { alive: true, reason: 'native_ok', probedAt: new Date(now - 60000).toISOString(), lastProbeOkAt: new Date(now - 60000).toISOString() };
    write(h, 'lane-health.json', { lanes: { codex: before } });
    let calls = 0;
    const result = await laneDoctorProbe({ home: h, now, platform: 'win32', providers: ['codex'], listWsl: () => '', nativeWriteProbe: async () => { calls++; return { code, text }; }, notify: async () => ({ delivered: 'none' }) });
    assert.equal(calls, 1);
    assert.deepEqual(result.lanes.codex, before);
    assert.equal(result.probeResults.codex.skipped, skipped);
  }
});

// ---- billingProbeStop tests ----

const hour = 3600_000;
function billingFixture(t, age = 2) {
  const home = fixture(t), calls = [];
  const probedAt = new Date(now - age * hour).toISOString();
  const lane = { alive: false, reason: 'billing', probedAt, error: 'HTTP 402', billingProbeStreak: 70 };
  write(home, 'lane-health.json', { lanes: { gemini: lane, openrouter: lane } });
  write(home, 'lane-suspend.json', { 'gemini/gemini-3.6-flash': { status: 'suspended' } });
  write(home, 'routing-overrides.json', { demote: { gemini: new Date(now + hour).toISOString() } });
  write(home, 'provider-cooldown.json', { gemini: { until: now + hour, reason: 'billing' } });
  const run = (options = {}, result = { code: 0, text: 'PONG' }) => laneDoctorProbe({
    home, now, providers: ['gemini'], platform: 'linux',
    probe: async p => { calls.push(p); return result; },
    notify: async () => ({ delivered: 'test' }), ...options,
  });
  return { home, calls, run };
}

function assertBilling(home, at) {
  const state = read(home, 'lane-health.json').lanes.gemini;
  assert.equal(state.reason, 'billing');
  assert.equal(state.alive, false);
  assert.ok(Date.parse(read(home, 'routing-overrides.json').demote.gemini) > at);
  const cooldown = read(home, 'provider-cooldown.json').gemini;
  assert.equal(cooldown.reason, 'billing');
  assert.ok(cooldown.until > at);
}

test('billingProbeStopped: suspended の自動点検・provider 指定を止め、openrouter は通常通り', async t => {
  const { home, calls, run } = billingFixture(t);
  await run();
  assert.deepEqual(calls, []);
  await run({ providers: [] });
  assert.ok(!calls.includes('gemini'));
  assert.ok(calls.includes('openrouter'));
  assertBilling(home, now);
});

test('billingProbeStopped: recheck の直接成功でのみ退避解除', async t => {
  const { home, calls, run } = billingFixture(t, 0.1);
  write(home, 'lane-suspend.json', { 'gemini/gemini-3.6-flash': { status: 'active' } });
  fs.writeFileSync(path.join(home, '.claude/executor-usage.jsonl'),
    JSON.stringify({ provider: 'gemini', t: now - 1000, status: 'error', reason: 'HTTP 402' }));
  const r = await run({ probeRecheck: true });
  assert.deepEqual(calls, ['gemini']);
  assert.equal(r.lanes.gemini.alive, true);
  assert.match(r.lanes.gemini.reason, /probe_ok/);
  assert.equal(read(home, 'routing-overrides.json').demote?.gemini, undefined);
  assert.equal(read(home, 'provider-cooldown.json').gemini, undefined);
  assert.equal(laneDoctorQuick({ home, now: now + 1 }).lanes.gemini.alive, true);
});

test('billingProbeStopped: 402・通信失敗・代替成功は停止継続', async t => {
  for (const result of [{ code: 1, text: 'HTTP 402' }, { code: 1, text: 'timeout' }, { code: 0, viaChain: true }]) {
    const { home, calls, run } = billingFixture(t);
    await run({ probeRecheck: true }, result);
    assert.deepEqual(calls, ['gemini']);
    assertBilling(home, now);
  }
});

test('billingProbeStopped: 台帳が空でも48時間後は退避継続、168時間で1回再確認', async t => {
  const { home, calls, run } = billingFixture(t, 0);
  const at = now + 48 * hour;
  const r = await run({ now: at });
  assert.deepEqual(calls, []);
  assertBilling(home, at);
  assert.match(r.lanes.gemini.error, /402/);
  assert.ok(!r.askOrder.includes('gemini'));
  assert.ok(r.substituted.some(s => s.provider === 'gemini'));
  await run({ now: now + 168 * hour }, { code: 1, text: 'HTTP 402' });
  await run({ now: now + 169 * hour });
  assert.deepEqual(calls, ['gemini']);
  assertBilling(home, now + 169 * hour);
});

test('billingProbeStopped: 直近の402が集計から消えても古いprobeを起点に再開しない', async t => {
  const { home, calls, run } = billingFixture(t, 180);
  const lane = read(home, 'lane-health.json').lanes.gemini;
  lane.real24h = { lastBillingAt: now - 48 * hour };
  write(home, 'lane-health.json', { lanes: { gemini: lane } });
  fs.writeFileSync(path.join(home, '.claude/executor-usage.jsonl'),
    JSON.stringify({ provider: 'gemini', t: now - hour, status: 'cooldown' }));
  await run();
  await run({ now: now + hour });
  assert.deepEqual(calls, []);
  assertBilling(home, now + hour);
});

test('billingProbeStopped: 課金以外の障害は確認する', async t => {
  const { home, calls, run } = billingFixture(t);
  write(home, 'lane-health.json', { lanes: { gemini: { alive: false, reason: 'probe_failed', probedAt: now - hour } } });
  write(home, 'provider-cooldown.json', {});
  write(home, 'routing-overrides.json', {});
  await run();
  assert.deepEqual(calls, ['gemini']);
});

test('billingProbeStopped: 設定なしは従来通り', async t => {
  const { calls, run } = billingFixture(t);
  await run({ billingStopPolicy: null });
  assert.deepEqual(calls, ['gemini']);
});

test('billingProbeStopped: unit test — 条件による true/false', () => {
  const now = 1_700_000_000_000;
  const policy = { providers: ['gemini'], recheckHours: 168 };
  const state = { reason: 'billing', probedAt: now - 169 * hour, real24h: { lastBillingAt: now - hour } };
  assert.equal(billingProbeStopped('gemini', state, policy, now), true);
  for (const bad of [{ providers: 'gemini', recheckHours: 168 }, { providers: ['gemini'] }, { ...policy, recheckHours: '168' }])
    assert.equal(billingProbeStopped('gemini', state, bad, now), false);
  assert.equal(billingProbeStopped('gemini', { reason: 'billing', probedAt: now - 1000 }, policy, now), true);
  // not in providers → false
  assert.equal(billingProbeStopped('openrouter', { reason: 'billing', probedAt: now - 1000 }, policy, now), false);
  // not billing reason → false
  assert.equal(billingProbeStopped('gemini', { reason: 'probe_failed', probedAt: now - 1000 }, policy, now), false);
  // beyond recheckHours → false
  assert.equal(billingProbeStopped('gemini', { reason: 'billing', probedAt: now - 169 * 3600_000 }, policy, now), false);
  // no probedAt → false
  assert.equal(billingProbeStopped('gemini', { reason: 'billing' }, policy, now), false);
  // no policy → false
  assert.equal(billingProbeStopped('gemini', { reason: 'billing', probedAt: now - 1000 }, undefined, now), false);
  // empty providers → false
  assert.equal(billingProbeStopped('gemini', { reason: 'billing', probedAt: now - 1000 }, { providers: [] }, now), false);
});
