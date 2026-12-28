import { withTema } from './test-fixtures/tema-record.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, parseArgs, buildMessages, loadSecrets, resolveGroup, assertSendableText, assertPushSucceeded, strToUUID, normalizeGroupName, applyLineHandbackGuard } from './line-group-send.mjs';

const premiseLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-check-line-send-'));
process.env.PREMISE_LOG_DIR = premiseLogDir;
process.on('exit', () => fs.rmSync(premiseLogDir, { recursive: true, force: true }));

async function runPremiseLine(t, { premiseReadMessages, premiseReadSource }) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'line-premise-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'body.txt');
  fs.writeFileSync(file, withTema('発送は予定どおり進めます。'));
  const prompts = [], logged = [];
  await main(['--group', 'C1', '--text-file', file, '--skip-context-check', '--premise-source', 'source-chat'], {
    home,
    loadSecrets: async () => ({ LINE_CHANNEL_ACCESS_TOKEN: 'fixture' }),
    resolveGroup: async () => 'C1',
    preSendCheck: async () => ({ ok: true, findings: [] }),
    consistencyCheck: async () => ({ ok: true, input: { scheduledSends: [] } }),
    cleanup: async () => ({ ok: true }),
    now: new Date('2026-12-14T12:00:00Z'),
    premiseReadMessages,
    premiseReadSource,
    premiseJudge: async (_provider, _system, prompt) => { prompts.push(prompt); return '{"verdict":"PASS"}'; },
    premiseLogger: result => logged.push(result),
    fetchImpl: async (url, init = {}) => {
      if (url.endsWith('/summary')) return Response.json({ groupName: 'fixture' });
      if (init.method === 'POST') return Response.json({ sentMessages: [{ id: 'm1' }] });
      throw new Error(`unexpected fetch: ${url}`);
    },
  });
  return { prompts, logged };
}

test('LINE前提照合は premiseReadSource の追加チャット内容をプロンプトへ入れる', async t => {
  const { prompts } = await runPremiseLine(t, {
    premiseReadMessages: async () => ({ items: [{ timestamp: '2026-12-14T10:00:00Z', senderName: '主担当', text: '主スレッド' }] }),
    premiseReadSource: async (chatID, options) => {
      assert.equal(chatID, 'source-chat');
      assert.deepEqual(options, { limit: 60 });
      return { items: [{ timestamp: '2026-12-14T10:01:00Z', senderName: '倉庫', text: '追加チャットの最新情報' }] };
    },
  });
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /追加チャットの最新情報/);
});

test('LINE前提照合は追加チャットだけ失敗しても judge を呼ぶ', async t => {
  const { prompts, logged } = await runPremiseLine(t, {
    premiseReadMessages: async () => ({ items: [{ timestamp: '2026-12-14T10:00:00Z', senderName: '主担当', text: '主スレッド' }] }),
    premiseReadSource: async () => { throw new Error('source failed'); },
  });
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /source-chatの直近:\n（読み込み失敗）/);
  assert.equal(logged[0].unmeasured, false);
});

test('LINE前提照合は主スレッド失敗を従来どおり unmeasured にする', async t => {
  const { prompts, logged } = await runPremiseLine(t, {
    premiseReadMessages: async () => { throw new Error('main failed'); },
    premiseReadSource: async () => ({ items: [{ timestamp: '2026-12-14T10:01:00Z', senderName: '倉庫', text: '追加情報' }] }),
  });
  assert.equal(prompts.length, 0);
  assert.equal(logged[0].unmeasured, true);
});

test('LINE送信直前の未読画像はskip-context-checkでも送信停止', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'line-presend-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'body.txt'); fs.writeFileSync(file, withTema('本日の発送が完了しました。追跡番号は後ほど共有します。'));
  fs.mkdirSync(path.join(home, '.claude')); fs.writeFileSync(path.join(home, '.claude', 'line-send.env'), 'SUPABASE_URL=https://fixture.invalid\nSUPABASE_SERVICE_ROLE_KEY=fixture\nLINE_CHANNEL_ACCESS_TOKEN=fixture');
  let posts = 0;
  await assert.rejects(() => main(['--group','C10930732da844f79c6032a40705a4d73','--text-file',file,'--skip-context-check'], {
    home, loadSecrets: async () => ({ LINE_CHANNEL_ACCESS_TOKEN: 'fixture' }), resolveGroup: async () => 'C10930732da844f79c6032a40705a4d73',
    fetchImpl: async (url, init = {}) => {
      if (init.method === 'POST') posts++;
      if (url.endsWith('/summary')) return Response.json({ groupName: 'fixture' });
      return Response.json([{ id: 'm', created_at: new Date().toISOString(), direction: 'inbound', body: '', attachments: [{ type: 'img' }] }]);
    },
  }), { code: 'PRE_SEND_REPLY_BLOCKED' });
  assert.equal(posts, 0);
});

test('LINE送信前整合性チェックへ相手スレッド照合直前のdraftReadAtを渡す', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'line-draft-read-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'body.txt'); fs.writeFileSync(file, withTema('本文です。'));
  let checkedInput;
  await main(['--group','C1','--text-file',file,'--skip-context-check'], {
    home,
    loadSecrets: async () => ({ LINE_CHANNEL_ACCESS_TOKEN: 'fixture' }),
    resolveGroup: async () => 'C1',
    preSendCheck: async () => ({ ok: true, findings: [] }),
    consistencyCheck: async input => { checkedInput = input; return { ok: true, input: { scheduledSends: [] } }; },
    cleanup: async () => ({ ok: true }),
    fetchImpl: async url => url.endsWith('/summary')
      ? Response.json({ groupName: 'fixture' })
      : Response.json({ sentMessages: [{ id: 'm1' }] }),
  });
  assert.equal(checkedInput.channel, 'line');
  assert.equal(Number.isFinite(Date.parse(checkedInput.draftReadAt)), true);
});

test('LINE入口は空約束を止め、具体期限つき約束を通す', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'line-empty-promise-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const deps = { home, loadSecrets: async () => ({ LINE_CHANNEL_ACCESS_TOKEN: 'fixture' }), resolveGroup: async () => 'C1',
    routesConfig: { aiChats: [] }, fetchImpl: async url => url.endsWith('/summary') ? Response.json({ groupName: 'fixture' }) : Response.json({ sentMessages: [{ id: 'm1' }] }) };
  const file = path.join(home, 'body.txt');
  fs.writeFileSync(file, 'ありがとうございます。届け先の住所は確認してすぐこちらから返します。（AIが代理で送信しています）');
  await assert.rejects(() => main(['--group', 'C1', '--text-file', file, '--dry-run'], deps),
    error => error.code === 'HUMAN_ASK_BLOCKED' && error.result.violations.some(item => item.code === 'EMPTY_PROMISE'));
  fs.writeFileSync(file, withTema('届け先は本社（栃木県鹿沼市上野町281-4）でお願いします。12月12日15時までに作業届の控えをお送りします。'));
  await assert.doesNotReject(() => main(['--group', 'C1', '--text-file', file, '--dry-run'], deps));
});

test('assertSendableText: 文字化けとプレースホルダ残りは送らない', () => {
  assert.doesNotThrow(() => assertSendableText('皆さん、お疲れさまです。'));
  assert.throws(() => assertSendableText('Ã§Ã£Ã¤Ã¥Ã¦'), /文字化け/);
  assert.throws(() => assertSendableText('料金は XX 円です'), /プレースホルダ/);
  assert.throws(() => assertSendableText('https://claude-pc.tailc5d751.ts.net/secretary/book'), /空き日程URL/);
  assert.doesNotThrow(() => assertSendableText('11月20日 10:00はいかがでしょうか。'));
});

test('parseArgs: グループと本文・画像を受け取る', () => {
  const o = parseArgs(['--group', '株式会社ラハイナ', '--text-file', 'a.txt', '--image', '1.jpg', '--image', '2.jpg', '--dry-run']);
  assert.equal(o.group, '株式会社ラハイナ');
  assert.deepEqual(o.images, ['1.jpg', '2.jpg']);
  assert.equal(o.dryRun, true);
});

test('parseArgs: --skip-context-check を受け取りデフォルトfalse', () => {
  const o1 = parseArgs(['--group', 'x', '--text-file', 'a.txt']);
  assert.equal(o1.skipContextCheck, false);
  const o2 = parseArgs(['--group', 'x', '--text-file', 'a.txt', '--skip-context-check']);
  assert.equal(o2.skipContextCheck, true);
});

test('parseArgs: グループ無し・本文も画像も無しは使い方エラー', () => {
  assert.throws(() => parseArgs(['--text-file', 'a.txt']), /使い方/);
  assert.throws(() => parseArgs(['--group', 'x']), /使い方/);
  assert.throws(() => parseArgs(['--group', 'x', '--bogus']), /不明なオプション/);
});

test('buildMessages: 本文が先頭・1回の push は最大5件', () => {
  const chunks = buildMessages('本文', ['u1', 'u2', 'u3', 'u4', 'u5']);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].length, 5);
  assert.deepEqual(chunks[0][0], { type: 'text', text: '本文' });
  assert.equal(chunks[1][0].originalContentUrl, 'u5');
  assert.equal(buildMessages('', ['u1']).flat()[0].type, 'image');
});

test('assertPushSucceeded: 429 は stderr に Beeper 代替経路を案内する', (t) => {
  const originalError = console.error;
  const errors = [];
  t.after(() => { console.error = originalError; });
  console.error = (message) => errors.push(message);

  assert.throws(
    () => assertPushSucceeded({ ok: false, status: 429 }, '{"message":"Monthly limit exceeded"}'),
    /push 失敗 429/,
  );
  assert.match(errors.join('\n'), /Beeper/);
  assert.match(errors.join('\n'), /beeper-send\.mjs/);
});

test('loadSecrets: env と line-send.env が揃えば Vercel に行かない', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lgs-'));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'line-send.env'), 'SUPABASE_URL=https://x.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=k\n');
  const s = await loadSecrets({ env: { LINE_CHANNEL_ACCESS_TOKEN: 't' }, home });
  assert.equal(s.LINE_CHANNEL_ACCESS_TOKEN, 't');
  assert.equal(s.SUPABASE_URL, 'https://x.supabase.co');
});

test('strToUUID: 任意文字列を決定論的UUID(v5)に変換する', () => {
  const uuid = strToUUID('lahaina-gmail-password-20261102');
  assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  // v5: 13文字目が 5、20文字目が 8 または 9 または a または b
  assert.equal(uuid[14], '5');
  // 決定論的: 同じ入力→同じ出力
  assert.equal(strToUUID('lahaina-gmail-password-20261102'), uuid);
  // 異なる入力→異なる出力
  assert.notEqual(strToUUID('key-a'), strToUUID('key-b'));
  // 空文字列も処理できる
  assert.match(strToUUID(''), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

test('resolveGroup: groupId はそのまま、名前は Supabase 無しならエラー', async () => {
  const id = 'C812a1d8216456feca9043b9f8d3bd35d';
  assert.equal(await resolveGroup({}, id), id);
  await assert.rejects(() => resolveGroup({}, '株式会社ラハイナ'), /SUPABASE_URL/);
});

test('resolveGroup: ×/✕ と空白の表記ゆれを正規化して実名に解決する', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const urls = [];
  const errors = [];
  t.after(() => { globalThis.fetch = originalFetch; console.error = originalError; });
  console.error = (message) => errors.push(message);
  globalThis.fetch = async (url) => {
    urls.push(url);
    return { json: async () => urls.length === 1 ? [] : [
      { external_thread_id: 'C123', subject: 'LINE: 山之内さん✕オージャスト' },
      { external_thread_id: 'C123', subject: 'LINE: 山之内さん✕オージャスト' },
    ] };
  };

  assert.equal(normalizeGroupName('山之内 さん × オージャスト'), normalizeGroupName('山之内さん✕オージャスト'));
  assert.equal(await resolveGroup({ SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'key' }, '山之内 さん × オージャスト'), 'C123');
  assert.match(urls[0], /subject=eq\./);
  assert.match(urls[1], /limit=500/);
  assert.deepEqual(errors, ['グループ名を『山之内さん✕オージャスト』に解決しました']);
});

test('resolveGroup: 見つからない場合は部分一致候補を最大5件提示する', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = async () => ({ json: async () => ++calls === 1 ? [] :
    Array.from({ length: 7 }, (_, i) => ({ external_thread_id: `C${i}`, subject: `LINE: 山之内さん✕候補${i + 1}` })) });

  await assert.rejects(
    () => resolveGroup({ SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'key' }, '山之内さん'),
    (error) => {
      assert.match(error.message, /もしかして: 山之内さん✕候補1、山之内さん✕候補2、山之内さん✕候補3、山之内さん✕候補4、山之内さん✕候補5/);
      assert.doesNotMatch(error.message, /候補6/);
      return true;
    },
  );
});

test('送信前ガード: 差し戻し文面は止め、HUMAN-ONLY はタグを外して通す', () => {
  assert.throws(
    () => applyLineHandbackGuard(withTema('仮押さえ先の確認をお願いします。'), { env: {} }),
    (error) => error.code === 'HANDBACK_BLOCKED',
  );
  assert.equal(
    applyLineHandbackGuard(withTema('[HUMAN-ONLY: 現地作業] 11/29 9:00に現場で鍵の受け取りをお願いします。'), { env: {} }),
    '11/29 9:00に現場で鍵の受け取りをお願いします。',
  );
  assert.equal(applyLineHandbackGuard('皆さん、お疲れさまです。', { env: {} }), '皆さん、お疲れさまです。');
  assert.equal(applyLineHandbackGuard('確認をお願いします', { env: { ORGIAST_HANDBACK_GUARD: '0' } }), '確認をお願いします');
});
