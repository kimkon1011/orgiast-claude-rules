import { readCanonicalFile } from './rules-canon.mjs';
import { withTema } from './test-fixtures/tema-record.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { listItems } from './kim-inbox.mjs';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-inbox-'));
fs.mkdirSync(path.join(home, '.claude'));
fs.writeFileSync(path.join(home, '.claude/cost-reporter.env'), 'REPORTER_LABEL=kim-PC');
// Tests run inside a headless environment; clear so normal sends work.
const _origHeadless = process.env.CLAUDE_HEADLESS;
const _origJob = process.env.ORGIAST_HEADLESS_JOB;
delete process.env.CLAUDE_HEADLESS;
delete process.env.ORGIAST_HEADLESS_JOB;
test.after(() => {
  if (_origHeadless === undefined) delete process.env.CLAUDE_HEADLESS;
  else process.env.CLAUDE_HEADLESS = _origHeadless;
  if (_origJob === undefined) delete process.env.ORGIAST_HEADLESS_JOB;
  else process.env.ORGIAST_HEADLESS_JOB = _origJob;
  fs.rmSync(home, { recursive: true, force: true });
});
import { fileURLToPath } from 'node:url';
import { makeIndex } from './onboarding-sync.mjs';
import { main as realMain, readBackMessage, REPLY_TO_KIM_FOOTER, sendDiscordDm as realSendDiscordDm } from './discord-dm.mjs';
const contextApproved = async () => ({ reason: 'test' });
const sendDiscordDm = (target, body, options={}) => realSendDiscordDm(target, body, { preSendCheck: async () => ({ ok: true, findings: [] }), assertContextApproved: contextApproved, consistencyCheck: async () => ({ ok: true }), cleanup: async () => ({ ok: true }), ...options });
const main = (args, options={}) => realMain(args, { preSendCheck: async () => ({ ok: true, findings: [] }), assertContextApproved: contextApproved, consistencyCheck: async () => ({ ok: true }), cleanup: async () => ({ ok: true }), ...options });

const withFooter = text => `${text}\n\n${REPLY_TO_KIM_FOOTER}`;

const recipient = { id: '123456789', label: '百瀬' };
const resolve = async () => recipient;
const response = ({ ok = true, status = 200, json = {} } = {}) => ({ ok, status, json: async () => json });

function makeFetch(expectedBody) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/users/@me/channels')) return response({ json: { id: 'dm-channel' } });
    if (url.endsWith('/messages')) return response({ json: { id: 'msg-1' } });
    return response({ json: { content: expectedBody } });
  };
  fn.calls = calls;
  return fn;
}

test('DMチャンネル作成、本文投稿、投稿IDでの読み戻しを各1回行う', async () => {
  const fetchImpl = makeFetch(withFooter('hello'));
  const result = await sendDiscordDm('百瀬', 'hello', { home, token: 'test-token', resolve, fetchImpl });
  const { calls } = fetchImpl;
  assert.equal(result.delivered, true);
  assert.equal(result.readBack, 'match');
  assert.deepEqual(calls.map(c => c.init.method), ['POST', 'POST', 'GET']);
  assert.match(calls[2].url, /channels\/dm-channel\/messages\/msg-1$/);
  assert.equal(calls[2].init.headers.Authorization, 'Bot test-token');
  assert.match(calls[0].url, /users\/@me\/channels$/);
  assert.deepEqual(JSON.parse(calls[0].init.body), { recipient_id: recipient.id });
  assert.match(calls[1].url, /channels\/dm-channel\/messages$/);
  assert.deepEqual(JSON.parse(calls[1].init.body), { content: withFooter('hello') });
});
test('--check-only は整合性検査まで実行して本文を投稿しない', async () => {
 const calls=[];let checked;
 const result=await sendDiscordDm('百瀬','hello',{home,token:'test-token',resolve,noCopyKim:true,checkOnly:true,
  assertContextApproved:async()=>({checkedAt:new Date().toISOString()}),
  consistencyCheck:async input=>{checked=input;return{ok:true,findings:[]};},
  fetchImpl:async(url,init)=>{calls.push({url,init});return response({json:{id:'dm-channel'}});},
 });
 assert.equal(result.checkOnly,true);assert.equal(result.consistencyOk,true);assert.equal(checked.to,'dm-channel');
 assert.equal(calls.length,1);assert.match(calls[0].url,/users\/@me\/channels$/);
});

test('送信開始は履歴ゲート通過後だけ通知し、4xxは未配信確定として返す', async () => {
  let posting=false;
  const options={home,token:'test-token',resolve,noCopyKim:true,onMessageAttempt:()=>{posting=true;},
    fetchImpl:async url=>url.endsWith('/messages')?response({ok:false,status:429}):response({json:{id:'dm'}})};
  await assert.rejects(sendDiscordDm('佐藤優奈','本文',{...options,assertContextApproved:async()=>{throw Error('新着あり');}}),/新着あり/);
  assert.equal(posting,false);
  await assert.rejects(sendDiscordDm('佐藤優奈','本文',options),e=>e.deliveryUncertain===false&&/429/.test(e.message));
  assert.equal(posting,true);
});

test('kim 以外への代筆は返答先の一文を末尾に1回だけ付ける', async () => {
  const bodies = [];
  const send = text => sendDiscordDm('百瀬', text, {
    token: 'test-token', resolve, noCopyKim: true,
    fetchImpl: async (_url, init) => {
      if (init.method === 'GET') return response({ json: bodies.at(-1) });
      bodies.push(JSON.parse(init.body));
      return response({ json: { id: bodies.length % 2 === 1 ? 'dm' : 'msg' } });
    },
  });
  await send('本文\n');
  await send(withTema(`本文\n\n${REPLY_TO_KIM_FOOTER}`));
  assert.equal(bodies[1].content, withFooter('本文'));
  assert.equal(bodies[3].content, withFooter('本文'));
});
test('--no-reply-footer は返答先の一文を付けない', async () => {
  const fetchImpl = makeFetch('日次報告');
  const result = await sendDiscordDm('百瀬', '日次報告', { home, token: 'test-token', resolve, noCopyKim: true, noReplyFooter: true, fetchImpl });
  assert.equal(JSON.parse(fetchImpl.calls[1].init.body).content, '日次報告');
  assert.equal(result.readBack, 'match');
});

test('本文は書き換えず、そのまま送る（LLM平易化を通さない）', async () => {
  const bodies = [];
  await sendDiscordDm('百瀬', withTema('dry-run 検証: 上記の件、ご確認ください'), {
    token: 'test-token', resolve, noCopyKim: true,
    fetchImpl: async (_url, init) => {
      if (init.method === 'GET') return response({ json: bodies.at(-1) });
      bodies.push(JSON.parse(init.body));
      return response({ json: { id: bodies.length === 1 ? 'dm' : 'msg' } });
    },
  });
  assert.equal(bodies[1].content, withFooter('dry-run 検証: 上記の件、ご確認ください'));
});

test('dry-runはfetchゼロで解決結果と本文を返す', async () => {
  let fetches = 0;
  const result = await sendDiscordDm('百瀬', 'preview', {
    home, dryRun: true, resolve, plainJaImpl: async (text) => text,
    fetchImpl: async () => { fetches += 1; throw new Error('unexpected fetch'); },
  });
  assert.equal(fetches, 0);
  assert.deepEqual(result, { dryRun: true, recipient, content: withFooter('preview'), copyToKim: 'in-session' });
});

test('kim 席の写しは会話で回収し Discord に送らない', async () => {
  const kim = { id: 'kim-id', label: '金功勇' };
  const fetchImpl = makeFetch(withFooter('連絡本文'));
  const result = await sendDiscordDm('百瀬', '連絡本文', {
    home, token: 'test-token', resolve: async target => target === '金功勇' ? kim : recipient, fetchImpl,
  });
  assert.equal(fetchImpl.calls.length, 3);
  assert.equal(result.readBack, 'match');
  assert.equal(result.copyToKim, 'in-session');
});

test('相手が金功勇本人なら写しを送らない', async () => {
  const calls = [];
  const kim = { id: 'kim-id', label: '金功勇' };
  const result = await sendDiscordDm('金功勇', '本文', {
    home, token: 'test-token', resolve: async () => kim,
    fetchImpl: async (url) => { calls.push(url); return calls.length === 1 ? response({ json: { id: 'dm' } }) : response(); },
  });
  assert.equal(calls.length, 0);
  assert.equal(result.delivered, 'session-inbox');
  assert.equal(listItems(home).find(i => i.id === result.id).kind, 'info');
  assert.equal(result.copyToKim, 'skipped');
});

test('金功勇本人へのPRマージ依頼もkim-inboxへ保存する', async () => {
  const kim = { id: 'kim-id', label: '金功勇' };
  let fetches = 0;
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await sendDiscordDm('金功勇', withTema('PR #943 をマージしてください'), {
      home, token: 'test-token', resolve: async () => kim,
      fetchImpl: async () => { fetches += 1; throw new Error('unexpected fetch'); },
    });
    assert.equal(result.delivered, 'session-inbox');
    assert.equal(fetches, 0);
  } finally { console.error = originalError; }
});

test('discord-dm CLIはkim-inbox保存でexit 0、明示例外でもDMしない', async () => {
  const kim = { id: 'kim-id', label: '金功勇' };
  const originalLog = console.log;
  const originalError = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    const options = { home, token: 'test-token', resolve: async () => kim };
    assert.equal(await main(['金功勇', '--body', withTema('PR #943 をマージしてください')], {
      ...options, fetchImpl: async () => { throw new Error('unexpected fetch'); },
    }), 0);
    const calls = [];
    assert.equal(await main(['金功勇', '--body', withTema('PR #943 をマージしてください'), '--kim-action-required'], {
      ...options, allowlist: [{ category: 'test', pattern: '.' }],
      fetchImpl: async () => { calls.push(1); return calls.length === 1 ? response({ json: { id: 'dm' } }) : response(); },
    }), 0);
    assert.equal(calls.length, 0);
  } finally { console.log = originalLog; console.error = originalError; }
});

test('--no-copy-kim は写し先を解決せず送らない', async () => {
  const targets = [];
  const fetch = makeFetch(withFooter('本文'));
  const code = await main(['百瀬', '--body', '本文', '--no-copy-kim'], {
    home, token: 'test-token', resolve: async target => { targets.push(target); return recipient; },
    fetchImpl: fetch,
  });
  assert.equal(code, 0);
  assert.deepEqual(targets, ['百瀬']);
  assert.equal(fetch.calls.length, 3); // channel + send + read-back
});

test('kim 席で写しの追加送信なしでも本送信はexit 0', async () => {
  const kim = { id: 'kim-id', label: '金功勇' };
  const originalLog = console.log;
  let output;
  console.log = value => { output = value; };
  try {
    const fetchImpl = makeFetch(withFooter('本文'));
    const code = await main(['百瀬', '--body', '本文'], {
      home, token: 'test-token', resolve: async target => target === '金功勇' ? kim : recipient, fetchImpl,
    });
    assert.equal(fetchImpl.calls.length, 3);
    assert.equal(code, 0);
    assert.equal(JSON.parse(output).copyToKim, 'in-session');
  } finally { console.log = originalLog; }
});

test('宛先不明・曖昧はexit 3で送信しない', async () => {
  let fetches = 0;
  const originalLog = console.log; const originalError = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    const code = await main(['同姓', '--body', 'test'], {
      home, token: 'test-token', resolve: async () => null, plainJaImpl: async (text) => text,
      fetchImpl: async () => { fetches += 1; },
    });
    assert.equal(code, 3); assert.equal(fetches, 0);
  } finally { console.log = originalLog; console.error = originalError; }
});

test('トークン無しはexit 2で送信しない', async () => {
  let fetches = 0;
  const originalLog = console.log; const originalError = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    const code = await main(['百瀬', '--body', 'test'], {
      token: '', resolve, plainJaImpl: async (text) => text,
      fetchImpl: async () => { fetches += 1; },
    });
    assert.equal(code, 2); assert.equal(fetches, 0);
  } finally { console.log = originalLog; console.error = originalError; }
});

test('秘密値を含む本文は送信を停止する', async () => {
  const msg = 'key sk-abcdefghijklmnopqr https://example.test/a?Authorization=secret-value';
  await assert.rejects(
    () => sendDiscordDm('百瀬', msg, { home, token: 'test-token', resolve, fetchImpl: async () => assert.fail('送信しない') }),
    /秘密値は DM では送れません/,
  );
});

test('新しい絶対ルール行はmakeIndexの出力に全文残る', () => {
  const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const body = readCanonicalFile(path.join(repo, 'ONBOARDING.md'), 'utf8');
  const index = makeIndex(body).split('\n');
  const prefix = '**🔴 社内連絡はDiscord';
  const rule = body.split(/\r?\n/).find((line) => line.startsWith(prefix));
  assert.ok(rule);
  assert.ok(index.includes(rule));
  assert.match(rule, /PR は作った席が自分で着地させる.*access-doctor\.mjs --fix/);
  assert.ok(index.some(line => line.startsWith('**🔴 無人ジョブの kim 宛報告は kim-inbox') && line.includes('kim 宛 Discord DM は全廃・例外なし')));
});

test('kim 宛 dry-run は台帳にも Discord にも書き込まない', async () => {
  const before = listItems(home).length;
  const result = await sendDiscordDm('kim', '判断', { home, dryRun: true, resolve: async () => ({ id: '715210673642012733', label: 'kim' }), fetchImpl: async () => assert.fail('送信禁止') });
  assert.equal(result.delivered, 'session-inbox'); assert.equal(listItems(home).length, before);
});
test('報告全文モードでは切り詰め送信を拒否', async () => {
  await assert.rejects(()=>sendDiscordDm('佐藤優奈','あ'.repeat(2500),{home,resolve,noCopyKim:true,noReplyFooter:true,requireFullBody:true,fetchImpl:async()=>assert.fail('長文を一部送信しない')}),/報告全文/);
});
test('Webhook URLを含む本文は送信停止', async () => {
  await assert.rejects(
    () => sendDiscordDm('百瀬', '設定は https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnO41pQrStUvWxYz0123456789_AB です', { home, token: 'test-token', resolve, fetchImpl: async () => assert.fail('送信しない') }),
    /秘密値は DM では送れません/,
  );
});
test('秘密値を含まない通常本文は送信できる', async () => {
  const result = await sendDiscordDm('百瀬', '定例報告: 本日の作業は完了しました', {
    home, token: 'test-token', resolve, noCopyKim: true,
    fetchImpl: makeFetch(withFooter('定例報告: 本日の作業は完了しました')),
  });
  assert.equal(result.delivered, true);
});
test('非 kim 席の写しは転送失敗でもローカル台帳へ残す', async t => {
  const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-remote-'));
  t.after(() => fs.rmSync(remote, { recursive: true, force: true }));
  fs.mkdirSync(path.join(remote, '.claude'));
  fs.writeFileSync(path.join(remote, '.claude/cost-reporter.env'), 'REPORTER_LABEL=test-PC');
  fs.writeFileSync(path.join(remote, '.claude/fleet-pc-map.json'), JSON.stringify({ 'test-PC': { account: 'test@example.test' } }));
  const fetchImpl = makeFetch(withFooter('報告本文'));
  const result = await sendDiscordDm('百瀬', '報告本文', { home: remote, token: 'test', resolve, fetchImpl });
  assert.equal(fetchImpl.calls.length, 3);
  assert.equal(result.copyToKim.delivered, 'session-inbox');
  const item = listItems(remote)[0]; assert.equal(item.kind, 'info'); assert.match(item.text, /（写し）百瀬 へ送信: 報告本文/);
  assert.equal(item.status, 'open'); assert.ok(item.forwardError);
});
test('--internal-opt-in 付き実行は assertContextApproved へ internalOptIn: true を渡す', async () => {
  let received;
  const originalLog = console.log; const originalError = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    const code = await main(['百瀬', '--body', '社内定期連絡', '--internal-opt-in', '--no-copy-kim'], {
      home, token: 'test-token', resolve, noCopyKim: true,
      assertContextApproved: async (opts) => { received = opts; return { reason: 'test' }; },
      fetchImpl: makeFetch(withFooter('社内定期連絡')),
    });
    assert.equal(code, 0);
    assert.equal(received.internalOptIn, true);
  } finally { console.log = originalLog; console.error = originalError; }
});
test('--internal-opt-in 無し実行は internalOptIn を渡さない（従来挙動）', async () => {
  let received;
  const originalLog = console.log; const originalError = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    const code = await main(['百瀬', '--body', '社内定期連絡', '--no-copy-kim'], {
      home, token: 'test-token', resolve, noCopyKim: true,
      assertContextApproved: async (opts) => { received = opts; return { reason: 'test' }; },
      fetchImpl: makeFetch(withFooter('社内定期連絡')),
    });
    assert.equal(code, 0);
    assert.equal(received.internalOptIn, undefined);
  } finally { console.log = originalLog; console.error = originalError; }
});

test('無人(CLAUDE_HEADLESS)からは送信せずkim-inboxへブロックする', async () => {
  const before = listItems(home).length;
  const originalHeadless = process.env.CLAUDE_HEADLESS;
  process.env.CLAUDE_HEADLESS = '1';
  try {
    let called = false;
    const result = await sendDiscordDm('百瀬', '無人からのDM', {
      home, token: 'test-token', resolve,
      fetchImpl: async () => { called = true; },
    });
    assert.equal(result.delivered, 'blocked');
    assert.equal(result.reason, 'unattended');
    assert.equal(called, false, 'fetchは一度も呼ばれない');
    assert.equal(listItems(home).length, before + 1);
    const item = listItems(home).find(i => i.id === result.inboxItem);
    assert.equal(item.kind, 'ask');
    assert.match(item.text, /【無人送信ブロック】/);
    assert.match(item.text, /百瀬/);
    assert.match(item.text, /無人からのDM/);
  } finally {
    if (originalHeadless === undefined) delete process.env.CLAUDE_HEADLESS;
    else process.env.CLAUDE_HEADLESS = originalHeadless;
  }
});

test('ORGIAST_HEADLESS_JOBでも無人ブロックが効く', async () => {
  const before = listItems(home).length;
  const original = process.env.ORGIAST_HEADLESS_JOB;
  process.env.ORGIAST_HEADLESS_JOB = 'auto-session:codex-do';
  try {
    let called = false;
    const result = await sendDiscordDm('百瀬', 'auto-sessionからのDM https://example.test/?Authorization=secret-value', {
      home, token: 'test-token', resolve,
      fetchImpl: async () => { called = true; },
    });
    assert.equal(result.delivered, 'blocked');
    assert.equal(called, false);
    assert.equal(listItems(home).length, before + 1);
    const item = listItems(home).find(i => i.id === result.inboxItem);
    assert.match(item.text, /auto-sessionからのDM/);
    assert.doesNotMatch(item.text, /secret-value/);
  } finally {
    if (original === undefined) delete process.env.ORGIAST_HEADLESS_JOB;
    else process.env.ORGIAST_HEADLESS_JOB = original;
  }
});

for (const body of ['URLは https://discord.com/api/webhooks/123/[REDACTED] です', 'Webhook: {WEBHOOK_URL}', 'URLは(別途お伝えします)']) {
  test(`伏せ字のあるDMを投稿しない（${body}）`, async () => {
    const fetchImpl = makeFetch(withFooter(body));
    await assert.rejects(sendDiscordDm('百瀬', body, {
      home, token: 'test-token', resolve, noCopyKim: true, fetchImpl,
    }), { code: 'PLACEHOLDER_IN_BODY' });
    assert.equal(fetchImpl.calls.length, 0);
  });
}

test('本文に伏せ字が無ければ正常送信できる', async () => {
  const body = '通常の本文です';
  const fetch = makeFetch(withFooter(body));
  const result = await sendDiscordDm('百瀬', body, {
    home, token: 'test-token', resolve, noCopyKim: true,
    fetchImpl: fetch,
  });
  assert.equal(result.delivered, true);
  assert.equal(result.readBack, 'match');
});

test('読み戻し不一致でもエラーにはならずreadBack=mismatchを返す', async () => {
  let n = 0;
  const result = await sendDiscordDm('百瀬', '通常の本文です', {
    home, token: 'test-token', resolve, noCopyKim: true,
    fetchImpl: async () => {
      n++;
      if(n===1) return response({ json: { id: 'dm' } });
      if(n===2) return response({ json: { id: 'msg' } });
      return response({ json: { content: '別の内容' } });
    },
  });
  assert.equal(result.delivered, true);
  assert.equal(result.readBack, 'mismatch');
  assert.equal(n, 3);
});

test('読み戻しのHTTPエラーはエラー文字列として記録される', async () => {
  let n = 0;
  const result = await sendDiscordDm('百瀬', '本文', {
    home, token: 'test-token', resolve, noCopyKim: true,
    fetchImpl: async () => {
      n++;
      if(n===1) return response({ json: { id: 'dm' } });
      if(n===2) return response({ json: { id: 'msg' } });
      return response({ ok: false, status: 404 });
    },
  });
  assert.equal(result.delivered, true);
  assert.match(result.readBack, /^error: .*HTTP 404/);
  assert.equal(n, 3);
});

test('overrideUnattendedで無人でも送信できる', async () => {
  const originalHeadless = process.env.CLAUDE_HEADLESS;
  process.env.CLAUDE_HEADLESS = '1';
  try {
    const body = 'テスト';
    const fetch = makeFetch(withFooter(body));
    const result = await sendDiscordDm('百瀬', body, {
      home, token: 'test-token', resolve, noCopyKim: true,
      unattendedOverride: true,
      fetchImpl: fetch,
    });
    assert.equal(result.delivered, true);
  } finally {
    if (originalHeadless === undefined) delete process.env.CLAUDE_HEADLESS;
    else process.env.CLAUDE_HEADLESS = originalHeadless;
  }
});

test('overridePlaceholderで伏せ字入りでも送信できる', async () => {
  const body = '本文に[REDACTED]があります';
  const fetch = makeFetch(withFooter(body));
  const result = await sendDiscordDm('百瀬', body, {
    home, token: 'test-token', resolve, noCopyKim: true,
    overridePlaceholder: true,
    fetchImpl: fetch,
  });
  assert.equal(result.delivered, true);
  assert.equal(fetch.calls.length, 3);
});

test('readBackMessageは一致ならmatchを返す', async () => {
  const result = await readBackMessage('ch1', 'msg1', 'hello', {
    home, token: 'test-token',
    fetchImpl: async () => response({ json: { content: 'hello' } }),
  });
  assert.equal(result, 'match');
});

test('readBackMessageは不一致ならmismatchを返す', async () => {
  const result = await readBackMessage('ch1', 'msg1', 'hello', {
    home, token: 'test-token',
    fetchImpl: async () => response({ json: { content: 'different' } }),
  });
  assert.equal(result, 'mismatch');
});

test('CLIからexit 4で伏せ字検出を報告する', async () => {
  const originalError = console.error;
  const originalLog = console.log;
  console.error = () => {};
  console.log = () => {};
  try {
    const code = await main(['百瀬', '--body', '本文に[REDACTED]'], {
      home, token: 'test-token', resolve,
      fetchImpl: async () => { throw new Error('unexpected'); },
    });
    assert.equal(code, 4);
  } finally { console.error = originalError; console.log = originalLog; }
});

test('無人でもプレビュー・検査・金さん宛の記録・明示した社内定期通知は通し、伏せ字は止める', async () => {
  process.env.CLAUDE_HEADLESS = '1';
  try {
    const before = listItems(home).length;
    const fetchImpl = makeFetch(withFooter('定期連絡'));
    const options = { home, token: 'test', resolve, fetchImpl };
    assert.equal((await sendDiscordDm('百瀬', '本文', { ...options, dryRun: true })).dryRun, true);
    assert.equal(fetchImpl.calls.length, 0);
    assert.equal((await sendDiscordDm('百瀬', '本文', { ...options, checkOnly: true })).consistencyOk, true);
    assert.equal(fetchImpl.calls.length, 1);
    assert.equal(listItems(home).length, before);
    const local = await sendDiscordDm('kim', '記録', { ...options, resolve: async () => ({ id: '715210673642012733', label: 'kim' }) });
    assert.equal(local.delivered, 'session-inbox');
    assert.equal(listItems(home).length, before + 1);
    const optedIn = { ...options, internalOptIn: true };
    await assert.rejects(sendDiscordDm('百瀬', '[REDACTED]', optedIn), { code: 'PLACEHOLDER_IN_BODY' });
    assert.equal(fetchImpl.calls.length, 1);
    const result = await sendDiscordDm('百瀬', '定期連絡', optedIn);
    assert.equal(result.readBack, 'match');
    assert.equal(fetchImpl.calls.length, 4);
  } finally { delete process.env.CLAUDE_HEADLESS; }
});
