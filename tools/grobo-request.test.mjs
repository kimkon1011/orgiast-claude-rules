import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from './grobo-request.mjs';
import { readRequest } from './lib/grobo-request-store.mjs';

function fixture(t) {
  const reports = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-'));
  t.after(() => fs.rmSync(reports, { recursive: true, force: true }));
  const dir = path.join(reports, 'grobo-requests');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'request.txt');
  const text = 'ログイン画面の操作をお願いします。';
  fs.writeFileSync(file, text);
  const calls = [];
  const deps = {
    dir, seat: '011', now: Date.parse('2027-01-02T00:00:00Z'), config: { groboChat: '' },
    api: {
      listChats: async () => ({ items: [{ id: 'chat1', network: 'Grok Bot' }, { id: 'other', title: 'Grok Bot' }] }),
      sendMessage: async (id, body) => { calls.push(['send', id, body]); return { pendingMessageID: 'msg1' }; },
    },
    check: async (id, f) => calls.push(['check', id, f]),
    spawn: () => assert.fail('想定外の代理送信'),
  };
  const run = (...args) => main(args, deps);
  const send = (key = 'case1') => run('--send', '--case', key, '--body-file', file, '--from', '004');
  return { deps, calls, run, send, text, file, dir };
}

test('Beeper 送信前照合、記録、同一案件・同一本文の60分抑止と別案件の許可', async t => {
  const { deps, send, run, text, file, calls, dir } = fixture(t);
  const r = await send();
  assert.deepEqual(calls, [['check', 'chat1', file], ['send', 'chat1', text]]);
  assert.equal(r.messageID, 'msg1');
  assert.equal(r.route, 'beeper');
  assert.equal(r.status, 'sent');
  assert.equal(r.from, '004');
  assert.equal(r.reply, null);
  assert.deepEqual(readRequest(r.id, dir), r);
  assert.ok(!JSON.stringify(r).includes(text));
  deps.now += 3599999;
  assert.equal((await send()).duplicate, true);
  assert.equal(calls.length, 2);
  assert.notEqual((await send('case2')).id, r.id);
  deps.now++;
  assert.notEqual((await send()).id, r.id);
  fs.writeFileSync(file, '別の依頼です');
  await send();
  assert.equal((await run('--list')).length, 4);
});

test('同時起動で送信が重ならない', async t => {
  const { send, calls } = fixture(t);
  const results = await Promise.allSettled([send(), send()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(calls.filter(([kind]) => kind === 'send').length, 1);
});

test('チャット0件・複数・ページ欠落ならどちらの経路でも送らない', async t => {
  const { deps, send, calls } = fixture(t);
  for (const page of [{ items: [] }, { items: [], hasMore: true },
    { items: [{ accountID: 'Grok Bot', id: 'second' }] }]) {
    deps.api.listChats = async ({ cursor }) => cursor ? page :
      page.items.length ? { items: [{ id: 'first', network: 'Grok Bot' }], hasMore: true, oldestCursor: 'p2' } : page;
    await assert.rejects(send(), /特定|不完全/);
  }
  assert.deepEqual(calls, []);
});

function offlineFixture(t) {
  const f = fixture(t);
  f.deps.api.listChats = async () => { throw Object.assign(new Error(), { code: 'BEEPER_DOWN' }); };
  return f;
}

test('非ハブ席の不通時は fleet-mail を呼ばず gb-reports に依頼を一度だけ書く', async t => {
  const { send, dir, text, calls } = offlineFixture(t);
  const r = await send();
  assert.equal(r.route, 'fuwa-file');
  assert.equal(r.status, 'relayed');
  assert.equal(r.relayFile, 'order-fuwa-from-004-20270102-0900-grobo-case1.md');
  const body = fs.readFileSync(path.join(path.dirname(dir), r.relayFile), 'utf8');
  assert.match(body, /ふわへ：.*Grok Bot.*同じ依頼/);
  assert.ok(body.endsWith('---\n\n' + text + '\n'));
  assert.equal((await send()).duplicate, true);
  assert.deepEqual(calls, []);
});

test('同じ分の同一案件でも別本文は別ファイルで受け付ける', async t => {
  const { send, dir, file, text } = offlineFixture(t);
  const first = await send();
  fs.writeFileSync(file, '別の操作です');
  const second = await send();
  assert.notEqual(first.relayFile, second.relayFile);
  assert.ok(fs.readFileSync(path.join(path.dirname(dir), first.relayFile), 'utf8').endsWith(text + '\n'));
});

test('本文中に返答例があっても送信時刻だけの追記なら relayed のまま', async t => {
  const { send, run, dir, file } = offlineFixture(t);
  fs.appendFileSync(file, '\n返答: done 記入例');
  const r = await send();
  fs.appendFileSync(path.join(path.dirname(dir), r.relayFile), '送信: 2027-01-02T00:01:00Z\n');
  assert.deepEqual(await run('--check-reply', r.id), r);
});

for (const status of ['stopped', 'done']) {
  test('ふわの追記を読み取り保存する ' + status, async t => {
    const { send, run, dir } = offlineFixture(t);
    const r = await send();
    fs.appendFileSync(path.join(path.dirname(dir), r.relayFile), '返答: ' + status + ' 端末認証\r\n');
    const result = await run('--check-reply', r.id);
    assert.equal(result.status, status);
    assert.equal(result.reply.note, '端末認証');
    assert.deepEqual(readRequest(r.id, dir), result);
  });
}

test('ハブ席の不通時は000へ緊急の代理送信。CLIの受付IDを確認し一時本文は残さない', async t => {
  const { deps, send, run, text, dir } = fixture(t);
  deps.seat = 'kim-PC';
  deps.api.listChats = async () => { throw Object.assign(new Error('offline'), { code: 'BEEPER_DOWN' }); };
  let file, prompt;
  deps.spawn = (cmd, args) => {
    assert.equal(cmd, process.execPath);
    assert.match(args[0], /fleet-mail\.mjs$/);
    assert.deepEqual(args.slice(1, 9), ['--send', '--to', 'kim-PC', '--kind', 'prompt', '--priority', 'urgent', '--kim-pc-only-resource']);
    assert.equal(args.at(-3), '[作業依頼] グロボ依頼の代理送信 case1');
    file = args.at(-1);
    prompt = fs.readFileSync(file, 'utf8');
    return { status: 0, stdout: '送信済み: mail-123-abc\n' };
  };
  const r = await send();
  assert.ok(prompt.startsWith('次の本文を Grok Bot チャットへ送り、messageID と返答を gb-reports/grobo-requests/' + r.id + '.json に書く'));
  assert.ok(prompt.endsWith(text));
  assert.equal(fs.existsSync(file), false);
  assert.equal(r.status, 'relayed');
  assert.equal(r.route, 'fleet-mail');
  assert.equal(r.fleetMailId, 'mail-123-abc');
  assert.deepEqual(readRequest(r.id, dir), r);
  assert.deepEqual(await run('--check-reply', r.id), r);
  assert.equal((await send()).duplicate, true);
  deps.config.groboChat = 'fixed';
  deps.api.sendMessage = deps.api.listChats;
  deps.spawn = () => ({ status: 0, stdout: '' });
  await assert.rejects(send('case2'), /受付/);
  assert.deepEqual(await run('--list', '--open'), [r]);
});

test('照合不合格・承認拒否・送達不明を代理送信で迂回しない', async t => {
  const { deps, send, calls } = fixture(t);
  const check = deps.check;
  deps.check = async () => { throw new Error('照合失敗'); };
  await assert.rejects(send(), /照合失敗/);
  assert.equal(calls.length, 0);
  deps.check = check;
  deps.api.sendMessage = async () => { throw Object.assign(new Error('拒否'), { status: 403 }); };
  await assert.rejects(send(), /拒否/);
  deps.api.sendMessage = async () => { throw Object.assign(new Error(), { code: 'BEEPER_ERROR', status: 0 }); };
  deps.api.listMessages = async () => ({ items: [] });
  await assert.rejects(send(), /送達未確認/);
  await assert.rejects(send(), /送信中/);
});

test('送信後の対象返信だけを200文字で記録し、停止・完了の記録を上書きしない', async t => {
  const { deps, run, send, dir } = fixture(t);
  deps.config.groboChat = 'fixed';
  deps.api.listChats = () => assert.fail('設定済み');
  const r = await send();
  const incoming = { isSender: false, id: 'reply', text: 'あ'.repeat(201), timestamp: deps.now + 500 };
  const items = [{ ...incoming, timestamp: deps.now - 10 }, { ...incoming, chatID: 'other' },
    { ...incoming, isSender: true, timestamp: deps.now + 100 }, { ...incoming, replyToMessageID: 'other' }];
  deps.api.listMessages = async () => ({ items });
  assert.equal((await run('--check-reply', r.id)).status, 'sent');
  items.push({ ...incoming, replyToMessageID: 'msg1' });
  const reply = await run('--check-reply', r.id);
  assert.equal(reply.status, 'replied');
  assert.deepEqual(reply.reply, { text: 'あ'.repeat(200), messageID: 'reply' });
  assert.deepEqual(await run('--list', '--open'), []);
  await run('--record-reply', r.id, '--status', 'stopped', '--note', '端末認証で停止');
  assert.equal((await run('--check-reply', r.id)).status, 'stopped');
  assert.equal(readRequest(r.id, dir).reply.note, '端末認証で停止');
  await run('--record-reply', r.id, '--status', 'done', '--note', '端末で認証完了');
  assert.equal(readRequest(r.id, dir).status, 'done');
  await assert.rejects(run('--check-reply', '../other'), /不正/);
});

test('秘密を含む本文・メモを拒否し、返答の秘密も保存しない', async t => {
  const { deps, send, run, file, dir } = fixture(t);
  const r = await send();
  const secret = '暗証番号：1234';
  fs.writeFileSync(file, secret);
  await assert.rejects(send(), /秘密/);
  await assert.rejects(run('--record-reply', r.id, '--status', 'stopped', '--note', secret), /秘密/);
  deps.api.listMessages = async () => ({ items: [{ id: 'reply', timestamp: deps.now + 1000, isSender: false, text: 'token=private-value' }] });
  await run('--check-reply', r.id);
  assert.equal(readRequest(r.id, dir).reply.text, '[非表示]');
});

test('送信時の接続失敗は代理に回し、応答だけ失われた場合は履歴で回収する', async t => {
  const { deps, send, text } = fixture(t);
  deps.config.groboChat = 'fixed';
  deps.api.sendMessage = async () => { throw Object.assign(new Error(), { code: 'BEEPER_DOWN' }); };
  assert.equal((await send('20270102')).route, 'fuwa-file');
  deps.api.sendMessage = async () => { throw Object.assign(new Error(), { code: 'BEEPER_ERROR', status: 0 }); };
  deps.api.listMessages = async () => ({ items: [{ isSender: true, id: 'found', timestamp: deps.now, text }] });
  assert.equal((await send()).messageID, 'found');
});

test('既定の設定で宛先が空でない', async t => {
  const config = JSON.parse(fs.readFileSync(new URL('../config/grobo-request.json', import.meta.url), 'utf8'));
  assert.notEqual(config.groboChat, '');
  assert.equal(config.groboChat, '!wrinhfRUHrfLAwlhg7wV:beeper.local');
});
