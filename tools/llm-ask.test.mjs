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
  const { stdout } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'groq', '--no-fallback', '--no-persist', '--prompt-file', promptFile], { env: { ...process.env, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' }, maxBuffer: 1024 * 1024 });
  assert.equal(stdout.trimEnd(), prompt);
  assert.equal(fs.existsSync(path.join(dir, '.claude')), false);
});

test('CLI pins Gemini for classification and falls back when it hangs', async t => {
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
  const base = ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'gemini', '--model', 'gemini-fixture', '--category', 'classification', '--prefer-provider', '--per-provider-timeout-ms', '40', '--no-persist', 'exact prompt'];
  const options = { timeout: 10000, env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: 'test-only', GROQ_API_KEY: 'test-only' } };
  const { stdout, stderr } = await execute(process.execPath, base, options);
  assert.equal(stdout.trim(), 'exact prompt');
  const calls = stderr.split(/\r?\n/).filter(line => line.startsWith('FETCH '));
  assert.deepEqual(calls, ['FETCH generativelanguage.googleapis.com', 'FETCH api.groq.com']);
  assert.match(stderr, /timeout after 40ms/);
  assert.equal(fs.existsSync(path.join(dir, '.claude', 'executor-usage.jsonl')), false);
  await assert.rejects(execute(process.execPath, [...base, '--no-fallback'], options), error => {
    assert.match(error.stderr, /timeout after 40ms/);
    assert.doesNotMatch(error.stderr, /FETCH api.groq.com/);
    return error.code === 1;
  });
});

test('CLI rejects invalid per-provider timeout values before making requests', async () => {
  for (const value of ['0', '-1', '1.2', 'NaN', '2147483648', undefined]) {
    await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'health_probe', '--provider', 'gemini', '--per-provider-timeout-ms', ...(value === undefined ? [] : [value])]), error => {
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
    const { stdout } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'deepseek', '--model', model, '--no-fallback', '--no-persist', '確認'], { env: { ...process.env, ORGIAST_HOME: dir, OPENROUTER_API_KEY: 'test-only' } });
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
  const run = async provider => (await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'health_probe', '--provider', provider, '--no-fallback', '--no-persist', '--max', '10', 'Reply with exactly: PONG'], { env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: 'test-only', GROQ_API_KEY: 'test-only' }, timeout: 10000 })).stderr;
  const sent = provider => run(provider).then(err => Number(err.match(/MAX \S+ (\d+)/)[1]));
  assert.ok(await sent('gemini') >= 256, 'gemini max_tokens が思考分の下限を満たさない');
  assert.equal(await sent('groq'), 10);
});

test('missing Gemini key routes explicit Gemini request through OpenRouter Gemini', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-gemini-openrouter-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'lane-suspend.json'), JSON.stringify({ 'gemini/gemini-3.6-flash': { status: 'active' } }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => { const body = JSON.parse(init.body); console.error('REQUEST ' + new URL(url).hostname + ' ' + body.model); return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: {} })); };`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'gemini', '--no-fallback', '--no-persist', '確認'], { env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), 'OK');
  assert.ok(stderr.includes(`[routing] gemini 鍵なし → openrouter/${OPENROUTER_GEMINI_MODEL}`));
  assert.ok(stderr.includes(`REQUEST openrouter.ai ${OPENROUTER_GEMINI_MODEL}`));
});

test('fallback chain replaces keyless Gemini candidate with OpenRouter Gemini', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-gemini-fallback-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'lane-suspend.json'), JSON.stringify({ 'gemini/gemini-3.6-flash': { status: 'active' } }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => { const model = JSON.parse(init.body).model; console.error('MODEL ' + model); return model === ${JSON.stringify(OPENROUTER_GEMINI_MODEL)} ? new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: {} })) : new Response('unavailable', { status: 400 }); };`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'groq', '--no-persist', '確認'], { env: { ...process.env, ORGIAST_HOME: dir, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), 'OK');
  assert.ok(stderr.includes(`MODEL ${OPENROUTER_GEMINI_MODEL}`));
  assert.ok(stderr.includes(`[openrouter:${OPENROUTER_GEMINI_MODEL}]`));
});

test('finish_reason=length で [truncated] 警告を stderr に出力する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-trunc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => new Response(JSON.stringify({ choices: [{ message: { content: '短い' }, finish_reason: 'length' }], usage: { completion_tokens: 10 } }));`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'groq', '--no-fallback', '--no-persist', 'test'], { env: { ...process.env, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' } });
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
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'groq', '--no-fallback', '--no-persist', 'test'], { env: { ...process.env, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' } });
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

test('CLI category sources and unknown-category enforcement reach the actual ledger (including Gemini)', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-category-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));`);
  const base = ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url))];
  for (const [i, row] of [
    { flags: ['--category', 'classification'], category: 'classification', source: 'flag' },
    { env: { ORGIAST_LLM_CATEGORY: 'classification' }, category: 'classification', source: 'env' },
    { prompt: 'Reply with exactly: ok', category: 'health_probe', source: 'probe' },
    { env: { ORGIAST_CALLER: 'gtasks-loop.mjs' }, category: 'classification', source: 'caller-default' },
    { category: '', source: 'none' },
  ].entries()) {
    const ledger = path.join(dir, `usage-${i}.jsonl`);
    const options = { env: { ...process.env, ORGIAST_HOME: dir, ORGIAST_LLM_CATEGORY: '', ORGIAST_CALLER: 'unknown.mjs', ORGIAST_LLM_REQUIRE_CATEGORY: '', GEMINI_API_KEY: 'fixture', ...row.env } };
    const { stderr } = await execute(process.execPath, [...base, '--provider', 'gemini', '--model', 'gemini-fixture', '--prefer-provider', '--no-fallback', '--usage-file', ledger, ...(row.flags || []), row.prompt || 'test'], options);
    const record = JSON.parse(fs.readFileSync(ledger, 'utf8').trim());
    assert.equal(record.category, row.category); assert.equal(record.categorySource, row.source); assert.equal(record.caller, 'llm-ask');
    assert.ok(record.cwd); assert.ok(record.callerScript);
    if (!row.category) assert.match(stderr, /\[category-required\]/);
  }
  await assert.rejects(execute(process.execPath, [...base, '--provider', 'gemini', '--no-persist', 'test'], { env: { ...process.env, ORGIAST_HOME: dir, ORGIAST_CALLER: 'unknown.mjs', ORGIAST_LLM_CATEGORY: '', ORGIAST_LLM_REQUIRE_CATEGORY: '1' } }), e => e.code === 2 && /--category は必須/.test(e.stderr));
});

test('fuwa overrides explicit metered provider even with no-fallback, and defers with zero paid requests', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-fuwa-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module'; cp.spawn = () => { throw new Error('fixture codex unavailable'); }; syncBuiltinESMExports(); globalThis.fetch = async url => { console.error('FETCH ' + new URL(url).hostname); return new Response('unavailable', { status: 400 }); };`);
  for (const category of ['digest', 'jp_reply_draft']) {
    const ledger = path.join(dir, `${category}.jsonl`);
    await assert.rejects(execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'openrouter', '--category', category, '--prefer-provider', '--no-fallback', '--no-persist', '--usage-file', ledger, 'test'], { env: { ...process.env, ORGIAST_HOME: dir, ORGIAST_CALLER: 'caller.mjs', GROQ_API_KEY: 'fixture', ZAI_API_KEY: 'fixture', CEREBRAS_API_KEY: 'fixture', GSK_PROXY_KEY: 'fixture', OPENROUTER_API_KEY: 'fixture' } }), error => {
      assert.equal(error.code, 75); assert.match(error.stderr, /従量プロバイダを使いません/);
      const calls = error.stderr.split('\n').filter(x => x.startsWith('FETCH'));
      assert.deepEqual(calls, ['FETCH api.groq.com', 'FETCH api.z.ai', 'FETCH api.cerebras.ai', 'FETCH www.genspark.ai']);
      return true;
    });
    const requests = fs.readFileSync(path.join(dir, 'gb-reports', 'fuwa-lane', 'requests-000.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.ok(requests.some(row => row.category === category && row.job === 'bg:caller' && row.prompt === 'test'));
    const rows = fs.readFileSync(ledger, 'utf8').trim().split('\n').map(JSON.parse);
    assert.ok(rows.length); assert.ok(rows.every(row => row.category === category && row.provider !== 'openrouter'));
  }
});

test('CLI rejects explicit non-X grok before requesting credentials or network', async () => {
  for (const category of ['general', 'health_probe', 'digest', 'web_research']) {
    for (const providerArgs of [['--provider', 'grok'], ['--provider', 'openrouter', '--model', 'x-ai/grok-4.6']]) {
      await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), ...providerArgs, '--category', category, '--no-persist', 'test'], {
        env: { ...process.env, ORGIAST_LLM_CATEGORY: '', ORGIAST_CALLER: 'unknown.mjs', ORGIAST_LLM_REQUIRE_CATEGORY: '' },
      }), e => e.code === 2 && /X 関連カテゴリ/.test(e.stderr));
    }
  }
});

test('CLI default fallback excludes grok even for empty/general category', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-no-x-fallback-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => {
    console.error('FETCH ' + new URL(url).hostname);
    return new Response('fixture unavailable', { status: 400 });
  };`);
  for (const category of ['general', 'classification']) {
    await assert.rejects(execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)),
      '--provider', 'groq', '--prefer-provider', ...(category ? ['--category', category] : []), '--no-persist', 'test'], {
      env: { ...process.env, ORGIAST_HOME: dir, ORGIAST_LLM_CATEGORY: '', ORGIAST_CALLER: 'unknown.mjs', ORGIAST_LLM_REQUIRE_CATEGORY: '',
        GROQ_API_KEY: 'fixture', XAI_API_KEY: 'fixture', OPENROUTER_API_KEY: 'fixture' },
    }), error => {
      assert.equal(error.code, 1);
      const calls = error.stderr.split('\n').filter(x => x.startsWith('FETCH '));
      assert.ok(calls.includes('FETCH api.groq.com'));
      assert.ok(calls.includes('FETCH openrouter.ai'));
      assert.ok(!calls.includes('FETCH api.x.ai'));
      return true;
    });
  }
});

test('explicit Codex CLI returns only final message and records provider/model/category', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-codex-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs'), ledger = path.join(dir, 'usage.jsonl');
  fs.writeFileSync(mock, `import fs from 'node:fs'; import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module'; import { EventEmitter } from 'node:events'; import { Writable } from 'node:stream';
    cp.spawn = (cmd, args) => { const child = new EventEmitter(); child.kill = () => {}; child.stdin = new Writable({ write(chunk, _, cb) { cb(); }, final(cb) { cb(); fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], 'final answer'); queueMicrotask(() => child.emit('close', 0)); } }); return child; }; syncBuiltinESMExports();
    globalThis.fetch = () => { throw new Error('must not fetch'); };`);
  const result = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'codex', '--category', 'digest', '--prefer-provider', '--no-fallback', '--no-persist', '--usage-file', ledger, '--system', 'system', 'prompt'], { env: { ...process.env, ORGIAST_HOME: dir } });
  assert.equal(result.stdout.trim(), 'final answer');
  const row = JSON.parse(fs.readFileSync(ledger, 'utf8').trim());
  assert.equal(row.provider, 'codex'); assert.equal(row.model, 'codex-cli/default'); assert.equal(row.category, 'digest');
});
