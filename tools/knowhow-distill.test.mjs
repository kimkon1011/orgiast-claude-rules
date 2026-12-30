import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { headings, run, mask, merge, parseArgs, restrictDoc } from './knowhow-distill.mjs';

const time = Date.parse('2026-05-12T02:00:00Z');
const chat = { accountID: 'a', id: 'x', lastActivity: time, title: '架空の星雲班' };
const message = { id: 'm', timestamp: time, text: '検品したら青い印を付けてください', isSender: true };
const item = { business: '営業', kind: '手順', statement: '検品後に青印を付ける', source: chat.title + ' 2026-05-12', confidence: '高' };
const summary = headings.join('\n\n') + '\n- ' + item.statement + '（' + item.source + '）';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowhow-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const calls = [];
  const read = name => fs.readFileSync(path.join(root, name), 'utf8');
  const f = {
    restricted: [], restrictDoc: async id => { f.restricted.push(id); },
    root, read, calls, state: () => JSON.parse(read('state.json')),
    chats: [chat], messages: [message], prompts: [], docs: [], cost: 0.01,
    answer: prompt => prompt.startsWith('次に') ? JSON.stringify([item]) : summary,
    now: () => time, hub: { kimOnlyPatterns: ['極秘'] },
    api: {
      getAccounts: async () => [{ accountID: 'a', network: '架空網' }],
      listChats: async () => ({ items: f.chats }),
      listMessages: async () => ({ items: f.messages }),
    },
    async execute(tool, args) {
      calls.push([tool, args]);
      const arg = flag => args[args.indexOf(flag) + 1];
      if (tool === 'llm-ask') {
        assert.ok(args.includes('--no-fallback'));
        const prompt = fs.readFileSync(arg('--prompt-file'), 'utf8');
        f.prompts.push(prompt);
        fs.writeFileSync(arg('--usage-file'), JSON.stringify({ in: 8, out: 4, usd: f.cost }) + '\n');
        return f.answer(prompt, arg('--provider'));
      }
      if (tool === 'gdoc-publish') {
        f.docs.push(fs.readFileSync(arg('--file'), 'utf8'));
        if (f.failPublish) throw new Error();
        const id = args.includes('--update') ? arg('--update') : 'test-' + f.docs.length;
        return 'https://docs.google.com/document/d/' + id + '/edit';
      }
      assert.equal(tool, 'kim-inbox');
      assert.equal(arg('--add'), 'info');
    },
  };
  return f;
}

test('空、ボットと期間外はAI不要、最終実行を記録', async t => {
  const f = fixture(t);
  f.messages = [{ ...message, text: ' ' }, { ...message, id: 'b', isSender: false, isBot: true },
    { ...message, timestamp: time - 4 * 86400000 }];
  assert.equal((await run({}, f)).messages, 0);
  assert.equal(JSON.parse(f.read('last-run.json')).skipped, 'empty');
  assert.deepEqual(f.calls, []);
});

test('自分の指示を含め、発言・送信者・題名から機密を伏せる', async t => {
  const f = fixture(t);
  const secret = '090-1234-5678 test@example.invalid https://example.invalid/a パスワード: qwerty 認証コード 5432 口座番号 7654321 架空市星町2-3-4';
  f.chats = [{ ...chat, title: chat.title + secret }];
  f.messages = [{ ...message, text: secret }, { ...message, id: 'n', isSender: false, senderName: secret }];
  assert.equal((await run({}, f)).messages, 2);
  assert.equal(f.prompts.length, 2);
  assert.match(f.prompts[0], /自分/);
  for (const s of [...f.prompts, mask(secret)]) {
    assert.doesNotMatch(s, /090|1234|example|qwerty|5432|7654321|2-3-4/);
    assert.match(s, /架空市星町/);
  }
});

test('40%ちょうどの短縮、見出し不足、長すぎる回答は未整理へ。正常な更新は通す', () => {
  const pad = (s,n) => s + 'あ'.repeat(n - s.length);
  const old = pad(summary, 1000);
  const first = merge(old, [item], pad(summary, 600));
  assert.ok(first.startsWith(old + '\n\n## 未整理'));
  assert.ok(first.endsWith('（' + item.source + '）\n'));
  assert.equal(merge(old, [item], pad(summary, 601)).trim(), pad(summary, 601));
  for (const bad of [pad('本文', 900), pad(summary, 12001)]) {
    const next = merge(first, [item], bad);
    assert.equal(next.trim(), first.trim());
  }
});

test('抽出失敗時は未読のまま、成功後は同時刻の別IDだけを読む。文書IDと履歴を保持', async t => {
  const f = fixture(t);
  const good = f.answer;
  f.answer = () => 'invalid';
  assert.equal((await run({}, f)).skipped, 'error');
  assert.deepEqual(f.state().cursors, {});
  assert.deepEqual(f.calls.map(([tool,args]) => tool === 'llm-ask' ? args[1] : tool), ['deepseek','groq','mistral','kim-inbox']);
  f.answer = good;
  assert.equal((await run({}, f)).docShared, 'test-1');
  assert.ok(!f.calls.at(-1)[1].includes('--private'));
  assert.deepEqual(f.restricted, ['test-1']);
  const count = f.calls.length;
  assert.equal((await run({}, f)).messages, 0);
  assert.equal(f.calls.length, count);
  f.messages.push({ ...message, id: 'second' });
  assert.equal((await run({}, f)).messages, 1);
  assert.ok(f.calls.at(-1)[1].includes('--update'));
  assert.ok(f.calls.at(-1)[1].includes('test-1'));
  assert.deepEqual(f.restricted, ['test-1', 'test-1']);
  const history = fs.readdirSync(path.join(f.root,'history'));
  assert.equal(f.read('history/' + history[0] + '/shared/sales.md').trim(), summary);
});

test('除外は取得前。正当な業務は処理し、dry-runは保存も外部コマンドもなし', async t => {
  const f = fixture(t);
  f.chats.unshift({ ...chat, id: 'y', title: '面接' });
  const ids = [];
  f.api.listMessages = async id => { ids.push(id); return [message]; };
  assert.equal((await run(parseArgs(['--dry-run','--limit-chats','1','--since-days','2']), f)).messages, 1);
  assert.deepEqual(ids, ['x']);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(fs.readdirSync(f.root), []);
});

test('予算到達後は抽出結果を保存。翌回はまとめ直しだけ、公開失敗はAIなしで再試行', async t => {
  const f = fixture(t);
  assert.equal((await run({ maxUsd: 0.01 }, f)).skipped, 'budget');
  assert.deepEqual(f.state().cursors, {});
  assert.equal(f.prompts.length, 1);
  f.failPublish = true;
  assert.equal((await run({}, f)).skipped, 'error');
  assert.equal(f.prompts.length, 2);
  f.failPublish = false;
  assert.equal((await run({}, f)).docShared, 'test-2');
  assert.equal(f.prompts.length, 2);
  assert.equal(f.state().daily['2026-05-12'], 0.02);
});

test('日額上限は失敗分も合算し日付が変われば再開', async t => {
  const f = fixture(t);
  f.cost = 1;
  f.answer = () => 'invalid';
  assert.equal((await run({}, f)).skipped, 'budget');
  assert.equal((await run({}, f)).costUsd, 0);
  f.now = () => time + 86400000;
  f.answer = () => '[]';
  assert.equal((await run({}, f)).messages, 1);
  assert.equal(f.prompts.length, 2);
});

test('古いページの専用語もチャット全体に反映し、共有文書に混ぜない', async t => {
  const f = fixture(t);
  f.api.listChats = async ({ cursor }) => cursor ? { items: [chat] } :
    { items: [{ ...chat, id: 'p', title: '架空月班' }], hasMore: true, oldestCursor: 'c' };
  f.api.listMessages = async (id, { cursor }) => id === 'x' ? [message] : cursor ?
    [{ ...message, id: 'p2', timestamp: time - 1, text: '極秘' }] :
    { items: [message], hasMore: true, oldestCursor: 'm' };
  f.answer = p => p.startsWith('次に') ? JSON.stringify([item]) :
    p.includes('架空月班') ? summary.replace(chat.title, '架空月班') : summary;
  const stats = await run({ noPublish: true }, f);
  assert.equal(stats.businessesUpdated, 2);
  assert.equal(f.docs.length, 0);
  assert.equal((await run({}, f)).docKimOnly, 'test-2');
  assert.doesNotMatch(f.docs[0], /架空月班/);
  assert.match(f.docs[1], /架空月班/);
  assert.match(f.docs[0], /最終更新.*\n\n# 目次/);
});

test('長文の各区切りは12000字以内。中断後に完了部分は課金し直さない', async t => {
  const f = fixture(t);
  f.messages = [{ ...message, text: 'あ'.repeat(15000) }];
  f.answer = () => '[]';
  assert.equal((await run({ maxUsd: 0.01 }, f)).skipped, 'budget');
  assert.deepEqual(f.state().cursors, {});
  assert.equal((await run({}, f)).skipped, false);
  assert.equal(f.prompts.length, 2);
  for (const p of f.prompts) assert.ok(p.slice(p.indexOf('2026-05-12')).length <= 12000);
  assert.equal((await run({}, f)).messages, 0);
});

test('認証情報、住所と電話の表記違いを伏せ、日付と通常の手順は残す', () => {
  const s = mask('架空市星町１丁目２番３号 +81 90 1234 5678 1234が認証コード パスワード: A!~?B');
  assert.doesNotMatch(s, /\d|A!|~\?B/);
  assert.equal(mask('2026-05-12 第2番目にパスワードを変更する'), '2026-05-12 第2番目にパスワードを変更する');
});

test('状態の破損時は文書を新規作成せず、元ファイルを残してinfoを積む', async t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.root, 'state.json'), '{');
  assert.equal((await run({}, f)).skipped, 'error');
  assert.equal(f.read('state.json'), '{');
  assert.deepEqual(f.calls.map(c => c[0]), ['kim-inbox']);
});

test('まとめ直し失敗の場合も位置を進めず、再開時は抽出を繰り返さない', async t => {
  const f = fixture(t);
  const answer = f.answer;
  f.answer = p => p.startsWith('次に') ? answer(p) : '';
  assert.equal((await run({}, f)).skipped, 'error');
  assert.deepEqual(f.state().cursors, {});
  f.answer = answer;
  assert.equal((await run({}, f)).businessesUpdated, 1);
  assert.equal(f.prompts.filter(p => p.startsWith('次に')).length, 1);
  assert.equal(Object.keys(f.state().cursors).length, 1);
});

test('発言をそのまま返す回答は再試行し、言い換えた手順は保存する', async t => {
  const f = fixture(t);
  const answer = f.answer;
  f.answer = (p, provider) => provider === 'deepseek' && p.startsWith('次に')
    ? JSON.stringify([{ ...item, statement: message.text }]) : answer(p);
  const stats = await run({}, f);
  assert.equal(stats.businessesUpdated, 1);
  assert.deepEqual(f.calls.slice(0, 2).map(c => c[1][1]), ['deepseek', 'groq']);
  assert.ok(f.docs[0].includes(item.statement));
  assert.ok(!f.docs[0].includes(message.text));
});

test('空ページは hasMore が真でカーソルがなくても正常終了する', async t => {
  const f = fixture(t);
  f.api.listMessages = async () => ({ items: [], hasMore: true });
  const stats = await run({}, f);
  assert.equal(stats.chats, 1);
  assert.equal(stats.skipped, 'empty');
  assert.deepEqual(f.state().partial, {});
  assert.deepEqual(f.calls, []);
});

test('活動日時なし・不正・期間外は取得せず、期間内のチャットだけを数える', async t => {
  const f = fixture(t);
  f.chats = [undefined, null, '', 'invalid', time - 4 * 86400000, new Date(time).toISOString()]
    .map((lastActivity, i) => ({ ...chat, id: String(i), lastActivity }));
  const ids = [];
  f.api.listMessages = async id => { ids.push(id); return [message]; };
  const stats = await run({ limitChats: 1 }, f);
  assert.deepEqual(ids, ['5']);
  assert.equal(stats.chats, 1);
  assert.equal(stats.messages, 1);
});

test('読み込み時に空の partial だけを除く', async t => {
  const f = fixture(t);
  f.chats = [];
  const from = { at: time, ids: [] };
  const keep = { from, blocks: { hash: [] } };
  fs.writeFileSync(path.join(f.root, 'state.json'), JSON.stringify({
    cursors: {}, pending: {}, daily: {}, docs: {}, dirty: {},
    partial: { empty: { from, blocks: {} }, keep },
  }));
  assert.equal((await run({}, f)).skipped, 'empty');
  assert.deepEqual(f.state().partial, { keep });
});

test('非空ページのカーソル欠落は件数を記録し、通知失敗時は600秒で一度だけ再試行する', async t => {
  const f = fixture(t);
  f.chats = ['a','b','c'].map(id => ({ ...chat, id }));
  f.api.listMessages = async () => ({ items: [message], hasMore: true });
  const attempts = [];
  f.execute = async (tool, args, timeout = 240000) => {
    attempts.push([tool, timeout, fs.readFileSync(args[args.indexOf('--body-file') + 1], 'utf8')]);
    if (attempts.length === 1) throw new Error('timeout');
  };
  const stats = await run({}, f);
  assert.deepEqual(stats.errors, ['メッセージ取得 3件']);
  assert.deepEqual(JSON.parse(f.read('last-run.json')).errors, stats.errors);
  const body = f.read('failure.txt');
  assert.match(body, /（メッセージ取得 3件）/);
  assert.deepEqual(attempts, [['kim-inbox', 240000, body], ['kim-inbox', 600000, body]]);
});

test('通知が2回とも失敗した場合は標準エラーに1行だけ出す', async t => {
  const f = fixture(t);
  f.api.getAccounts = async () => { throw new Error(); };
  const log = t.mock.method(console, 'error', () => {});
  let calls = 0;
  f.execute = async () => { calls++; throw new Error(); };
  assert.equal((await run({}, f)).skipped, 'error');
  assert.equal(calls, 2);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls[0].arguments, ['kim-inbox info failed']);
});

test('権限確認の失敗は文書更新失敗とし、次回は作成済みIDで更新する', async t => {
  const f = fixture(t);
  f.restrictDoc = async id => {
    f.restricted.push(id);
    if (f.restricted.length === 1) throw new Error();
  };
  const first = await run({}, f);
  assert.equal(first.skipped, 'error');
  assert.deepEqual(first.errors, ['文書更新 1件']);
  assert.equal(f.state().dirty.shared, true);
  assert.equal((await run({}, f)).skipped, 'empty');
  assert.deepEqual(f.restricted, ['test-1', 'test-1']);
  assert.ok(f.calls.at(-1)[1].includes('--update'));
  assert.deepEqual(f.state().dirty, {});
});

test('Drive の全ページから domain と anyone だけを外し、所有者以外が残れば失敗する', async () => {
  const owner = { type: 'user', role: 'owner', id: 'o' };
  for (const type of [null, 'user', 'group', 'domain', 'anyone']) {
    const calls = [];
    const extra = type ? [{ id: 'r', type, role: 'reader' }] : [];
    const pages = [
      { permissions: [owner, { id: 'd', type: 'domain' }, ...extra.filter(p => p.type === 'user' || p.type === 'group')], nextPageToken: 'next' },
      { permissions: [{ id: 'a', type: 'anyone' }] },
      { permissions: [owner, ...extra] },
    ];
    const check = restrictDoc('test-id', {
      getToken: async () => 'mock',
      api: async (token, url, { method }) => {
        assert.equal(token, 'mock');
        const u = new URL(url);
        assert.equal(u.searchParams.get('supportsAllDrives'), 'true');
        calls.push([method, u.pathname, u.searchParams.get('pageToken')]);
        return { json: async () => pages.shift() };
      },
    });
    if (type) await assert.rejects(check, /document permissions/);
    else await check;
    const base = '/drive/v3/files/test-id/permissions';
    assert.deepEqual(calls, [['GET', base, null], ['GET', base, 'next'],
      ['DELETE', base + '/d', null], ['DELETE', base + '/a', null], ['GET', base, null]]);
  }
});
