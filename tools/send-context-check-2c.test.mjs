import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCalendar, main, orderProviders, runLlm } from './send-context-check.mjs';

const now = Date.parse('2026-12-24T15:01:00Z');
const cfg = JSON.parse(fs.readFileSync(new URL('../config/send-context-llm.json', import.meta.url)));
const wrong = '2026-12-25 は木曜日であり本文の（金）は誤り';
const valid = '12/25（金）';
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'judge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function mock(...answers) {
  const calls = [];
  function spawn(_, args, options) {
    const arg = key => args[args.indexOf(key) + 1];
    calls.push({ provider: arg('--provider'), prompt: fs.readFileSync(arg('--prompt-file'), 'utf8'), options });
    const reason = answers.shift();
    if (reason === null) return { status: null, error: new Error('ETIMEDOUT') };
    return { status: 0, stdout: JSON.stringify({ verdict: reason ? 'NG' : 'OK', reason }) };
  }
  return { calls, spawn, now };
}

test('日本時間の年またぎと範囲外の本文・履歴、上限60件', () => {
  const base = Date.parse('2026-12-30T00:00Z');
  const dates = buildCalendar(base, '12/25（金） 1月3日', [{ text: '文'.repeat(2001) + '2025-01-01 2024/1/2 2月1日' }]);
  for (const date of ['2026-12-25=金','2026-12-27=日','2027-01-03=日','2027-01-20=水',
    '2025-01-01=水','2024-01-02=火','2027-02-01=月']) assert.ok(dates.includes(date), date);
  assert.equal(buildCalendar(base, '').length, 25);
  assert.equal(buildCalendar(base, Array.from({length:80}, (_,i) => (2000+i) + '-03-01').join(' ')).length, 60);
});
test('固定指示から始まり本文・暦・送信日時で終わる', () => {
  const m = mock();
  runLlm([], valid, m);
  const { prompt, options } = m.calls[0];
  assert.match(prompt, /^次の宛先履歴と送信予定本文を検査し.*曜日だけを理由に NG にしない/);
  assert.match(prompt, /12\/25（金）\n暦: .*2026-12-25=金.*\n送信予定日時（日本時間）: 2026-12-25（金）00:01$/);
  assert.equal(options.timeout, 60000);
});
test('暦が裏付ける曜日だけのNGは警告に下げる', () => {
  const m = mock(wrong);
  const result = runLlm([], valid, { ...m, secondOpinion:true });
  assert.equal(result.ok, true);
  assert.ok(result.warnings[0].endsWith(wrong));
  assert.equal(m.calls.length, 1);
});
for (const [text, reason] of [[valid,wrong+'。金額も違う。'],['12/25（木）',wrong],['12/25',wrong],[valid+' 12/26（日）',wrong]]) {
  test('NGを維持 ' + text + reason, () => assert.equal(runLlm([], text, mock(reason)).ok, false));
}
test('履歴との食い違いを述べる NG は曜日の語があっても下げない', () => {
  assert.equal(runLlm([], valid, mock('履歴では水曜日の打ち合わせだが本文は金曜日')).ok, false);
});
test('失敗した会社に戻らず、同じ問いで意見が割れたら警告', () => {
  const m = mock(null, '不一致', '');
  const result = runLlm([], valid, { ...m, secondOpinion:true, timeoutMs:123 });
  assert.equal(result.ok,true);
  assert.match(result.warnings.join(), /割れました.*groq.*不一致/);
  assert.deepEqual(m.calls.map(c => c.provider), ['gemini','groq','deepseek']);
  assert.ok(m.calls.every(c => c.prompt === m.calls[0].prompt && c.options.windowsHide && c.options.timeout === 123));
});
test('2社目の曜日誤認も警告に下げる', () => {
  const result = runLlm([], valid, { ...mock('不一致',wrong), secondOpinion:true });
  assert.equal(result.ok,true);
  assert.equal(result.warnings.length,2);
});
test('両社NGは会社名と両方の理由を残す', () => {
  const result = runLlm([], valid, { ...mock('理由一','理由二'), secondOpinion:true });
  assert.equal(result.ok,false);
  assert.match(result.reason,/gemini.*理由一.*groq.*理由二/);
});
test('残り全社が失敗したらNGを残す。全社失敗なら例外', () => {
  const result = runLlm([], valid, { ...mock('不一致',null,null), secondOpinion:true });
  assert.deepEqual(result,{ok:false,reason:'不一致',warnings:['2 社目の確認ができませんでした']});
  assert.throws(() => runLlm([], valid, mock(null,null,null)), /安価LLM判定失敗/);
});
for (const reason of ['', '不一致']) test('初回OKまたは既定設定では1回 ' + reason, () => {
  const m = mock(reason);
  const result = runLlm([], valid, reason ? m : {...m,secondOpinion:true});
  assert.equal(result.ok,!reason);
  assert.equal(m.calls.length,1);
});
test('設定は受け付ける会社だけを使い禁止候補を含めない', () => {
  const src = fs.readFileSync(new URL('./llm-ask.mjs', import.meta.url),'utf8');
  const table = src.match(/const PROVIDERS = \{([\s\S]*?)\n\};/)[1];
  const names = [...table.matchAll(/^  (\w+):/gm)].map(m => m[1]);
  assert.ok(cfg.providers.length >= 2);
  for (const name of cfg.providers) {
    assert.doesNotMatch(name,/claude|anthropic|grok|codex/i);
    assert.ok(names.includes(name),name);
  }
});
const health = {ts:new Date(now).toISOString(), lanes:{gemini:{alive:false},deepseek:{alive:false}}};
test('新しい停止記録のみ末尾に移し、古い・欠落・不正な記録を無視', () => {
  const list = ['gemini','groq','deepseek','glm'];
  assert.deepEqual(orderProviders(list,health,now),['groq','glm','gemini','deepseek']);
  for (const h of [null,{}, { ...health,ts:'bad' },{ ...health,lanes:[] },{ ...health,ts:new Date(now-7*3600000).toISOString() }])
    assert.deepEqual(orderProviders(list,h,now),list);
});
test('mainは指定ホームの記録と設定を差し替え先にも渡す', async t => {
  const home = temp(t);
  const dir = path.join(home,'.claude');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'lane-health.json'), JSON.stringify(health));
  const file = path.join(home,'draft');
  fs.writeFileSync(file,valid);
  let opts;
  await main(['--channel','line','--target','A','--text-file',file],{
    home,now,fetchHistory:async()=>({target:'A',messages:[]}),preSendCheck:async()=>({ok:true}),
    runLlm:(_,text,options)=>{ opts=options; return {ok:true,reason:'整合',warnings:[]}; },
  });
  assert.deepEqual(opts.providers,orderProviders(cfg.providers,health,now));
  assert.equal(opts.timeoutMs,60000);
  assert.equal(opts.secondOpinion,true);
  assert.deepEqual(opts.cache,{dir:path.join(home,'.claude','state','send-context-llm-cache'),minutes:30});
});
for (const second of ['','不一致']) test('最終判定の再利用・本文変更・期限切れ ' + second, t => {
  const m = mock('不一致',second);
  const opts = { ...m, cache:{dir:temp(t),minutes:30},secondOpinion:true };
  const first = runLlm([],valid,opts);
  assert.equal(runLlm([],valid,opts).ok,first.ok);
  const hit = runLlm([],valid,{...opts,now:now+60000});
  assert.equal(hit.ok,first.ok);
  assert.match(hit.warnings.at(-1),/30 分以内の同じ問いの結果を再利用/);
  assert.equal(m.calls.length,2);
  runLlm([],valid+'です',opts);
  runLlm([],valid,{...opts,now:now+31*60000});
  runLlm([{text:'変更'}],valid,opts);
  runLlm([],valid,{...opts,now:now+86400000});
  assert.equal(m.calls.length,6);
});
test('1 日より古い判定結果は次の保存時に片付ける', t => {
  const dir = temp(t);
  const stale = path.join(dir, 'stale.json');
  fs.writeFileSync(stale, '{}');
  const old = new Date(Date.now() - 2 * 86400000);
  fs.utimesSync(stale, old, old);
  runLlm([], valid, { ...mock(''), cache: { dir, minutes: 30 } });
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.readdirSync(dir).length, 1);
});
test('キャッシュなしは毎回問い合わせ、定期報告では原本NGに再確認を付けない', t => {
  const m = mock('','','',wrong,'',wrong);
  for (let i=0;i<2;i++) runLlm([],valid,m);
  assert.equal(m.calls.length,2);
  const opts = {...m,periodicReport:{sourceEvidence:'原本'},cache:{dir:temp(t),minutes:30},secondOpinion:true};
  for (let i=0;i<2;i++) assert.equal(runLlm([],valid,opts).ok,false);
  assert.equal(m.calls.length,6);
  assert.doesNotMatch(m.calls[3].prompt,/暦:/);
  assert.deepEqual(fs.readdirSync(opts.cache.dir),[]);
});
