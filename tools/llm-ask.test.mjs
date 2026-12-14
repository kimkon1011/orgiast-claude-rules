import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OPENROUTER_GEMINI_MODEL } from './llm-ask.mjs';

const execute = promisify(execFile);
process.env.ORGIAST_LLM_STRICT_CATEGORY = '0';

test('カテゴリ未解決時は exit 2 になり no_category を記録する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-no-category-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', 'test'], {
    env: { ...process.env, ORGIAST_HOME: dir, ORGIAST_LLM_STRICT_CATEGORY: '1', GROQ_API_KEY: 'test-only' },
  }), error => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /\[category\] --category が必要です/);
    return true;
  });
  const row = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'executor-usage.jsonl'), 'utf8').trim());
  assert.equal(row.status, 'no_category');
  assert.equal(row.categorySource, 'none');
});

test('--lane fuwa でふわキュー投入して exit 0 になる', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-fuwa-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { stdout } = await execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'openrouter', '--category', 'digest', '--lane', 'fuwa', '要約'], {
    env: { ...process.env, ORGIAST_HOME: dir, ORGIAST_LLM_STRICT_CATEGORY: '1' },
  });
  assert.match(stdout.trim(), /^\[fuwa-queued\] fuwa-/);
  const queued = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'fuwa-queue.jsonl'), 'utf8').trim());
  assert.equal(queued.category, 'digest');
  assert.equal(queued.status, 'queued');
  const usage = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'executor-usage.jsonl'), 'utf8').trim());
  assert.equal(usage.lane, 'fuwa');
  assert.equal(usage.categorySource, 'flag');
});

test('--category digest だけではキューへ入らず従量で実行される', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-no-fuwa-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }));`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-fallback', '--category', 'digest', '要約'], {
    env: { ...process.env, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' },
  });
  assert.equal(stdout.trim(), 'ok');
  assert.doesNotMatch(stderr, /\[fuwa-queued\]/);
  const usage = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'executor-usage.jsonl'), 'utf8').trim());
  assert.equal(usage.lane, 'metered_fuwa_candidate');
});

test('ORGIAST_JOB=line-digest の推定カテゴリではキューへ入らず従量で実行される', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-inferred-fuwa-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }));`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-fallback', '要約'], {
    env: { ...process.env, ORGIAST_HOME: dir, ORGIAST_JOB: 'line-digest', ORGIAST_LLM_STRICT_CATEGORY: '1', GROQ_API_KEY: 'test-only' },
  });
  assert.equal(stdout.trim(), 'ok');
  assert.doesNotMatch(stderr, /\[fuwa-queued\]/);
  assert.equal(fs.existsSync(path.join(dir, '.claude', 'fuwa-queue.jsonl')), false);
  const usage = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'executor-usage.jsonl'), 'utf8').trim());
  assert.equal(usage.category, 'digest');
  assert.equal(usage.categorySource, 'job');
  assert.equal(usage.lane, 'metered_fuwa_candidate');
});

test('--allow-metered は10文字以上の理由が無いと exit 2 になる', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-metered-reason-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'openrouter', '--category', 'digest', '--lane', 'fuwa', '--allow-metered', '--metered-reason', '短い', '要約'], {
    env: { ...process.env, ORGIAST_HOME: dir, ORGIAST_LLM_STRICT_CATEGORY: '1' },
  }), error => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /10文字以上/);
    return true;
  });
});
test('hook 由来の ORDER_ID は via hook とともに台帳へ残る', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-hook-order-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ledger = path.join(dir, 'executor-usage.jsonl');
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }));`);
  await execute(process.execPath, [
    '--import', pathToFileURL(mock).href,
    fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)),
    '--provider', 'groq', '--no-fallback', '--usage-file', ledger, 'test',
  ], {
    env: {
      ...process.env,
      ORGIAST_HOME: dir,
      GROQ_API_KEY: 'test-only',
      ORDER_ID: 'order-123',
      ORDER_VIA_HOOK: '1',
    },
  });
  const row = JSON.parse(fs.readFileSync(ledger, 'utf8').trim());
  assert.equal(row.order, 'order-123');
  assert.equal(row.via, 'hook');
});

test('LLM CLI reads a long UTF-8 prompt file verbatim without interpreting its contents as arguments', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-file-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const prompt = JSON.stringify({ text: '明日12時 --provider wrong "引用"\n'.repeat(2000) });
  const promptFile = path.join(dir, 'prompt with spaces.json');
  fs.writeFileSync(promptFile, prompt);
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.parse(init.body).messages.at(-1).content } }], usage: {} }));`);
  const { stdout } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-fallback', '--no-persist', '--prompt-file', promptFile], { env: { ...process.env, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' }, maxBuffer: 1024 * 1024 });
  assert.equal(stdout.trimEnd(), prompt);
  assert.equal(fs.existsSync(path.join(dir, '.claude')), false);
});

test('CLI pins Gemini despite extraction routing and falls back when it hangs', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-timeout-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `
    globalThis.fetch = async (url, init) => {
      console.error('FETCH ' + new URL(url).hostname);
      if (url.includes('generativelanguage')) return new Promise(() => {});
      const prompt = JSON.parse(init.body).messages.at(-1).content;
      return new Response(JSON.stringify({ choices: [{ message: { content: prompt } }] }));
    };
  `);
  const base = ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'gemini', '--category', 'extraction', '--prefer-provider', '--per-provider-timeout-ms', '40', '--no-persist', 'exact prompt'];
  const options = { timeout: 10000, env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: 'test-only', GROQ_API_KEY: 'test-only' } };
  const { stdout, stderr } = await execute(process.execPath, base, options);
  assert.equal(stdout.trim(), 'exact prompt');
  const calls = stderr.split(/\r?\n/).filter(line => line.startsWith('FETCH '));
  assert.deepEqual(calls, ['FETCH generativelanguage.googleapis.com', 'FETCH api.groq.com']);
  assert.match(stderr, /timeout after 40ms/);
  assert.equal(fs.existsSync(path.join(dir, '.claude')), false);
  await assert.rejects(execute(process.execPath, [...base, '--no-fallback'], options), error => {
    assert.match(error.stderr, /timeout after 40ms/);
    assert.doesNotMatch(error.stderr, /FETCH api.groq.com/);
    return error.code === 1;
  });
});

test('CLI rejects invalid per-provider timeout values before making requests', async () => {
  for (const value of ['0', '-1', '1.2', 'NaN', '2147483648', undefined]) {
    await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'gemini', '--per-provider-timeout-ms', ...(value === undefined ? [] : [value])]), error => {
      assert.match(error.stderr, /requires a positive timer-safe integer/);
      return error.code === 2;
    });
  }
});

test('transcript は明示 DeepSeek と prefer-provider より優先して次候補へ回す', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-transcript-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => {
    if (url.includes('deepseek') || JSON.parse(init.body).model.startsWith('deepseek/')) throw new Error('forbidden DeepSeek');
    console.error('FETCH ' + new URL(url).hostname);
    return new Response(JSON.stringify({ choices: [{ message: { content: '議事録' } }] }));
  };`);
  for (const extra of [[], ['--prefer-provider']]) {
    const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'deepseek', '--category', 'transcript', '--no-persist', ...extra, '要約'], { env: { ...process.env, ORGIAST_HOME: dir, OPENROUTER_API_KEY: 'test-only', GROQ_API_KEY: 'test-only' } });
    assert.equal(stdout.trim(), '議事録');
    assert.match(stderr, /話者・発言.*DeepSeek.*除外/);
    assert.deepEqual(stderr.split('\n').filter(x => x.startsWith('FETCH ')), ['FETCH api.groq.com']);
  }
});

test('DeepSeek Flash は推論なしで送信し、Proの推論設定には触れない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-deepseek-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => new Response(JSON.stringify({ choices: [{ message: { content: init.body } }] }));`);
  for (const model of ['deepseek-flash', 'deepseek-v4-pro']) {
    const { stdout } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'deepseek', '--model', model, '--no-fallback', '--no-persist', '確認'], { env: { ...process.env, ORGIAST_HOME: dir, OPENROUTER_API_KEY: 'test-only' } });
    const body = JSON.parse(stdout);
    assert.equal(body.model, model === 'deepseek-flash' ? 'deepseek/deepseek-v4-flash' : 'deepseek/deepseek-v4-pro');
    assert.deepEqual(body.reasoning, model === 'deepseek-flash' ? { enabled: false } : undefined);
    assert.equal(body.thinking, undefined);
  }
});

test('Gemini は --max が小さくても思考トークン分の下限を確保し、他プロバイダの --max は変えない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-gemini-max-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => { console.error('MAX ' + new URL(url).hostname + ' ' + JSON.parse(init.body).max_tokens); return new Response(JSON.stringify({ choices: [{ message: { content: 'PONG' } }], usage: {} })); };`);
  const run = async provider => (await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', provider, '--no-fallback', '--no-persist', '--max', '10', 'Reply with exactly: PONG'], { env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: 'test-only', GROQ_API_KEY: 'test-only' }, timeout: 10000 })).stderr;
  const sent = provider => run(provider).then(err => Number(err.match(/MAX \S+ (\d+)/)[1]));
  assert.ok(await sent('gemini') >= 256, 'gemini max_tokens が思考分の下限を満たさない');
  assert.equal(await sent('groq'), 10);
});

test('missing Gemini key routes explicit Gemini request through OpenRouter Gemini', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-gemini-openrouter-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => { const body = JSON.parse(init.body); console.error('REQUEST ' + new URL(url).hostname + ' ' + body.model); return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: {} })); };`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'gemini', '--no-fallback', '--no-persist', '確認'], { env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), 'OK');
  assert.ok(stderr.includes(`[routing] gemini 鍵なし → openrouter/${OPENROUTER_GEMINI_MODEL}`));
  assert.ok(stderr.includes(`REQUEST openrouter.ai ${OPENROUTER_GEMINI_MODEL}`));
});

test('fallback chain replaces keyless Gemini candidate with OpenRouter Gemini', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-gemini-fallback-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => { const model = JSON.parse(init.body).model; console.error('MODEL ' + model); return model === ${JSON.stringify(OPENROUTER_GEMINI_MODEL)} ? new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: {} })) : new Response('unavailable', { status: 400 }); };`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-persist', '確認'], { env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), 'OK');
  assert.ok(stderr.includes(`MODEL ${OPENROUTER_GEMINI_MODEL}`));
  assert.ok(stderr.includes(`[openrouter:${OPENROUTER_GEMINI_MODEL}]`));
});

test('finish_reason=length で [truncated] 警告を stderr に出力する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-trunc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => new Response(JSON.stringify({ choices: [{ message: { content: '短い' }, finish_reason: 'length' }], usage: { completion_tokens: 10 } }));`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-fallback', '--no-persist', 'test'], { env: { ...process.env, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), '短い');
  assert.match(stderr, /\[truncated\]/);
  assert.match(stderr, /finish_reason=length/);
  assert.match(stderr, /out=10tok/);
});

test('finish_reason=stop では [truncated] 警告を出力しない', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-notrunc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => new Response(JSON.stringify({ choices: [{ message: { content: '全文' }, finish_reason: 'stop' }], usage: {} }));`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-fallback', '--no-persist', 'test'], { env: { ...process.env, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), '全文');
  assert.doesNotMatch(stderr, /\[truncated\]/);
});

test('print-key-status reports native Gemini key status without OpenRouter substitution', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-key-status-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'gemini', '--print-key-status'], { env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'test-only' } }), error => {
    assert.equal(error.stdout.trim(), 'GEMINI_API_KEY: 未設定');
    assert.doesNotMatch(error.stderr, /\[routing\]/);
    return error.code === 2;
  });
});
