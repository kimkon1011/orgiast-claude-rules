import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLlm, REPLY_CHAIN, IMAGE_REPLY_CHAIN } from './autoreply-llm.mjs';

function homeWithKeys() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'autoreply-llm-'));
  fs.mkdirSync(path.join(home, '.claude'));
  for (const [file, key] of [['groq.env', 'GROQ_API_KEY'], ['openrouter.env', 'OPENROUTER_API_KEY'], ['gemini.env', 'GEMINI_API_KEY'], ['genspark-proxy.env', 'GSK_PROXY_KEY']]) {
    fs.writeFileSync(path.join(home, '.claude', file), `${key}=test\n`);
  }
  return home;
}

test('draft queues text and images without fetch/spawn and returns the same request result', async t => {
  const home = homeWithKeys();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'queue');
  let calls = 0;
  const forbidden = () => { calls++; throw Error('unexpected provider'); };
  const llm = createLlm({ home, env: { ORGIAST_FUWA_DIR: dir, DISCORD_AUTOREPLY_PROVIDER: 'gemini' }, fetchImpl: forbidden, spawnImpl: forbidden });
  for (const input of [{ question: '確認' }, { images: [{ dataUrl: 'data:image/png;base64,aW1hZ2U=' }] }]) {
    const args = { category: 'jp_reply_draft', system: 'sys', input };
    for (let i = 0; i < 2; i++) await assert.rejects(llm(args), e => e.code === 'FUWA_PENDING' && e.exitCode === 75);
    const request = fs.readFileSync(path.join(dir, 'requests-000.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).at(-1);
    assert.ok(request.prompt.includes(JSON.stringify(input).replaceAll('"', '\\"')));
    fs.appendFileSync(path.join(dir, 'results-000.jsonl'), JSON.stringify({ id: request.id, result: 'ふわ返信' }) + '\n');
    assert.equal(await llm(args), 'ふわ返信');
  }
  assert.equal(calls, 0);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(r => r.status), ['queued', 'queued', 'ok', 'queued', 'queued', 'ok']);
  assert.ok(rows.every(r => r.provider === 'fuwa' && r.requestedProvider === 'gemini'));
});

test('legacy draft keeps the existing provider chain', async t => {
  const home = homeWithKeys();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  let calls = 0;
  const llm = createLlm({ home, env: { ORGIAST_JP_REPLY_DRAFT_LANE: 'legacy' }, fetchImpl: async url => {
    calls++; assert.match(url, /groq/); return Response.json({ choices: [{ message: { content: 'legacy' } }] });
  } });
  assert.equal(await llm({ category: 'jp_reply_draft', system: 'sys', input: {} }), 'legacy');
  assert.equal(calls, 1);
});

test('REPLY_CHAIN は gpt-oss → OpenRouter deepseek → gemini → kimi', () => {
  assert.deepEqual(REPLY_CHAIN.map((item) => `${item.provider}:${item.model}`), [
    'groq:openai/gpt-oss-120b',
    'openrouter:openai/gpt-oss-120b',
    'deepseek:deepseek-v4-flash',
    'gemini:gemini-3.6-flash',
    'kimi:kimi-k3',
    'genspark:gpt-5.6-luna',
  ]);
  assert.deepEqual(IMAGE_REPLY_CHAIN.map((item) => `${item.provider}:${item.model}`), [
    'deepseek:deepseek/deepseek-v4.1-flash',
  ]);
});

test('groq が402でも前払いgensparkを使い従量へ流さない', async () => {
  const home = homeWithKeys();
  const calls = [];
  const llm = createLlm({
    home, sleepImpl: async () => {}, spawnImpl: () => { throw new Error('fixture unavailable'); },
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url: String(url), model: body.model });
      if (/googleapis/.test(url) || /api\.deepseek\.com/.test(url)) return new Response('no balance', { status: 402 });
      if (/groq/.test(url)) return new Response('no balance', { status: 402 });
      if (/genspark/.test(url)) return new Response(JSON.stringify({ choices: [{ message: { content: '日本語の返信です' } }] }), { status: 200 });
      if (/kimi/.test(body.model)) return new Response(JSON.stringify({ choices: [{ message: { content: 'kimi' } }] }), { status: 200 });
      return new Response('no', { status: 402 });
    },
  });
  assert.equal(await llm({ category: 'jp_reply', system: 'sys', input: { question: '質問' } }), '日本語の返信です');
  assert.match(calls[0].url, /groq/);
  assert.equal(calls.some((call) => /kimi/.test(call.model)), false);
  assert.ok(calls.some((call) => /genspark/.test(call.url)));
  assert.equal(calls.some((call) => /openrouter|googleapis/.test(call.url)), false);
  fs.rmSync(home, { recursive: true, force: true });
});

test('非従量が全滅したらdeepseek・kimiへ流さず保留', async () => {
  const home = homeWithKeys();
  const calls = [];
  const llm = createLlm({
    home, sleepImpl: async () => {}, spawnImpl: () => { throw new Error('fixture unavailable'); },
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url: String(url), model: body.model });
      if (/googleapis/.test(url) || /api\.deepseek\.com/.test(url) || /groq/.test(url)) return new Response('no balance', { status: 402 });
      if (body.model === 'openai/gpt-oss-120b') return new Response('no balance', { status: 402 });
      if (/deepseek-v4-flash/.test(body.model)) return new Response(JSON.stringify({ choices: [{ message: { content: 'deepseek返信' } }] }), { status: 200 });
      if (/kimi/.test(body.model)) return new Response(JSON.stringify({ choices: [{ message: { content: 'kimi' } }] }), { status: 200 });
      return new Response('no', { status: 402 });
    },
  });
  await assert.rejects(llm({ category: 'jp_reply', system: 'sys', input: { question: '質問' } }), error => error.exitCode === 75);
  assert.deepEqual(calls.map(call => new URL(call.url).hostname), ['api.groq.com', 'www.genspark.ai']);
  fs.rmSync(home, { recursive: true, force: true });
});

test('legacy image reply draft uses extraction and preserves image payload', async t => {
  const home = homeWithKeys(); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  let requests = 0;
  const llm = createLlm({ home, env: { ORGIAST_JP_REPLY_DRAFT_LANE: 'legacy' }, spawnImpl: () => { throw new Error('must not spawn'); }, fetchImpl: async (url, init) => {
    requests++;
    assert.match(url, /openrouter/);
    assert.equal(JSON.parse(init.body).model, 'deepseek/deepseek-v4.1-flash');
    assert.equal(JSON.parse(init.body).messages.at(-1).content[1].type, 'image_url');
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OCR' } }] }));
  } });
  assert.equal(await llm({ category: 'jp_reply_draft', system: 'test', input: { images: [{ dataUrl: 'data:image/png;base64,aW1hZ2U=' }] } }), 'OCR');
  assert.equal(requests, 1);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows[0].category, 'extraction');
  assert.equal(rows[0].lane, 'fuwa-fallback');
});

test('複数の学習対象を1回で分類し、欠落の個別呼び出しをしない', async t => {
  const home = homeWithKeys();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  let calls = 0;
  const llm = createLlm({ home, env: {}, fetchImpl: async (_url, init) => {
    calls++;
    assert.match(JSON.parse(init.body).messages.at(-1).content, /one.*two.*three/);
    return Response.json({ choices: [{ message: { content: '[{"id":0,"result":"ok"},{"id":2,"result":"ok"}]' } }] });
  } });
  assert.deepEqual(await llm.classifyBatch({ system: '分類', inputs: ['one', 'two', 'three'] }),
    [{ id: 0, result: 'ok' }, { id: 1, error: 'missing_or_invalid_result' }, { id: 2, result: 'ok' }]);
  assert.equal(calls, 1);
  const [row] = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(row.items, 3);
  assert.equal(row.origin, 'discord-autoreply');
});
