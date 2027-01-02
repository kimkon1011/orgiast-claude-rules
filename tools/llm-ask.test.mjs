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
// Child processes must not inherit the supervising order/job's identity or limits.
const callerEnv = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^(ORDER_|ORGIAST_JOB(?:_|$))/i.test(key)));

test('classification の1日上限到達は台帳へ daily rate_capped を記録して exit 75', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-daily-cap-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const claudeDir = path.join(home, '.claude');
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(path.join(claudeDir, 'llm-daily-cap.json'), JSON.stringify({ classification: [Date.now()] }));
  await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)),
    '--provider', 'groq', '--prefer-provider', '--no-fallback', '--category', 'classification', 'test'], {
    env: { ...callerEnv, HOME: home, USERPROFILE: home, ORGIAST_HOME: '', GROQ_API_KEY: 'fixture',
      ORGIAST_LLM_CAP_CLASSIFICATION_PER_DAY: '1', ORGIAST_LLM_CAP_CLASSIFICATION_PER_HOUR: '0', ORGIAST_LLM_RUN_CAP: '0' },
  }), error => {
    assert.equal(error.code, 75);
    assert.match(error.stderr, /1日（24時間）あたり上限 1 回/);
    return true;
  });
  const rows = fs.readFileSync(path.join(claudeDir, 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.deepEqual({ status: rows[0].status, capScope: rows[0].capScope, cap: rows[0].cap, used: rows[0].used },
    { status: 'rate_capped', capScope: 'daily', cap: 1, used: 1 });
});

test('jp_reply_draft uses only fuwa, retrieves queued results, and supports legacy without changing jp_reply', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reply-fuwa-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const queue = path.join(dir, 'queue'), mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module';
    cp.spawn = () => { console.error('EXTERNAL spawn'); throw Error('spawn forbidden'); }; syncBuiltinESMExports();
    globalThis.fetch = async () => { console.error('EXTERNAL fetch'); return Response.json({choices:[{message:{content:'legacy reply'}}]}); };`);
  const env = { ...callerEnv, ORGIAST_HOME: dir, ORGIAST_FUWA_DIR: queue,
    ORGIAST_JP_REPLY_DRAFT_LANE: '', ORGIAST_CALLER: 'fixture.mjs', GROQ_API_KEY: 'fixture', GEMINI_API_KEY: 'fixture' };
  const base = ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url))];
  const run = (category, flags, overrides = {}) => execute(process.execPath, [...base, '--category', category, ...flags, '固定入力'], { env: { ...env, ...overrides }, timeout: 15000 });
  const flags = ['--provider', 'gemini', '--no-fallback', '--prefer-provider', '--model', 'ignored-model'];
  const rows = () => fs.readFileSync(path.join(dir, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  await assert.rejects(run('jp_reply_draft', flags), e => {
    assert.equal(e.code, 75); assert.equal(e.stdout, '');
    assert.match(e.stderr, /\[fuwa\] jp_reply_draft をふわへ依頼済み（結果待ち）/);
    assert.doesNotMatch(e.stderr, /EXTERNAL/); return true;
  });
  assert.equal(rows().length, 1);
  assert.deepEqual([rows()[0].provider, rows()[0].status, rows()[0].requestedProvider], ['fuwa', 'queued', 'gemini']);
  const [request] = fs.readFileSync(path.join(queue, 'requests-000.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  fs.writeFileSync(path.join(queue, 'results-000.jsonl'), JSON.stringify({ id: request.id, result: 'ふわの返信本文' }) + '\n');
  // Even forbidden/unknown model/provider flags must not escape the draft queue.
  for (const options of [flags, [], ['--provider', 'codex'], ['--provider', 'grok'], ['--provider', 'unknown', '--model', 'fable']]) {
    const result = await run('jp_reply_draft', options);
    assert.equal(result.stdout.trim(), 'ふわの返信本文'); assert.doesNotMatch(result.stderr, /EXTERNAL/);
    assert.equal(rows().at(-1).status, 'ok'); assert.equal(rows().at(-1).provider, 'fuwa');
  }
  assert.equal(fs.readFileSync(path.join(queue, 'requests-000.jsonl'), 'utf8').trim().split('\n').length, 1);
  for (const [category, lane] of [['jp_reply_draft', 'legacy'], ['jp_reply', '']]) {
    const result = await run(category, ['--provider', 'groq', '--no-fallback'], { ORGIAST_JP_REPLY_DRAFT_LANE: lane });
    assert.equal(result.stdout.trim(), 'legacy reply'); assert.match(result.stderr, /EXTERNAL fetch/);
    assert.equal(rows().at(-1).provider, 'groq');
  }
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
      ...callerEnv,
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
  const { stdout } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'groq', '--no-fallback', '--no-persist', '--prompt-file', promptFile], { env: { ...callerEnv, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' }, maxBuffer: 1024 * 1024 });
  assert.equal(stdout.trimEnd(), prompt);
  assert.equal(fs.existsSync(path.join(dir, '.claude')), false);
});

test('CLI pins Gemini for classification and falls back when it hangs', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-timeout-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `
    import { mock } from 'node:test';
    import assert from 'node:assert/strict';
    // Keep CI filesystem delays out of the provider clock. Exercise the real
    // CLI deadline and AbortSignal at both sides of the 500 ms boundary.
    mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
    globalThis.fetch = async (url, init) => {
      console.error('FETCH ' + new URL(url).hostname);
      if (url.includes('generativelanguage')) {
        init.signal.addEventListener('abort', () => console.error('ABORT Gemini'));
        queueMicrotask(() => {
          mock.timers.tick(499);
          assert.equal(init.signal.aborted, false);
          mock.timers.tick(1);
          assert.equal(init.signal.aborted, true);
        });
        return new Promise(() => {});
      }
      const prompt = JSON.parse(init.body).messages.at(-1).content;
      return new Response(JSON.stringify({ choices: [{ message: { content: prompt } }] }));
    };
  `);
  const base = ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'gemini', '--model', 'gemini-fixture', '--category', 'classification', '--prefer-provider', '--per-provider-timeout-ms', '500', '--no-persist', 'exact prompt'];
  const options = { timeout: 10000, env: { ...callerEnv, ORGIAST_HOME: dir, GEMINI_API_KEY: 'test-only', GROQ_API_KEY: 'test-only' } };
  const { stdout, stderr } = await execute(process.execPath, base, options);
  assert.equal(stdout.trim(), 'exact prompt');
  const calls = stderr.split(/\r?\n/).filter(line => line.startsWith('FETCH ') || line === 'ABORT Gemini');
  assert.deepEqual(calls, ['FETCH generativelanguage.googleapis.com', 'ABORT Gemini', 'FETCH api.groq.com']);
  assert.match(stderr, /gemini:gemini-fixture timeout after 500ms/);
  assert.equal(fs.existsSync(path.join(dir, '.claude', 'executor-usage.jsonl')), false);
  await assert.rejects(execute(process.execPath, [...base, '--no-fallback'], options), error => {
    assert.match(error.stderr, /gemini:gemini-fixture timeout after 500ms/);
    assert.match(error.stderr, /ABORT Gemini/);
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
    const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'deepseek', '--category', 'transcript', '--no-persist', ...extra, '要約'], { env: { ...callerEnv, ORGIAST_HOME: dir, OPENROUTER_API_KEY: 'test-only', GROQ_API_KEY: 'test-only' } });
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
    const { stdout } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'deepseek', '--model', model, '--no-fallback', '--no-persist', '確認'], { env: { ...callerEnv, ORGIAST_HOME: dir, OPENROUTER_API_KEY: 'test-only' } });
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
  const run = async provider => (await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'health_probe', '--provider', provider, '--no-fallback', '--no-persist', '--max', '10', 'Reply with exactly: PONG'], { env: { ...callerEnv, ORGIAST_HOME: dir, GEMINI_API_KEY: 'test-only', GROQ_API_KEY: 'test-only' }, timeout: 10000 })).stderr;
  const sent = provider => run(provider).then(err => Number(err.match(/MAX \S+ (\d+)/)[1]));
  assert.ok(await sent('gemini') >= 256, 'gemini max_tokens が思考分の下限を満たさない');
  assert.equal(await sent('groq'), 10);
});

test('OpenRouter gpt-oss health probe accepts empty length but rejects unusable responses and HTTP errors', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-openrouter-probe-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mock = path.join(home, 'mock.mjs');
  fs.writeFileSync(mock, `import assert from 'node:assert/strict';
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      assert.equal(new URL(url).hostname, 'openrouter.ai');
      assert.equal(body.model, 'openai/gpt-oss-120b');
      assert.ok(body.max_tokens >= 256);
      assert.deepEqual(body.reasoning, { effort: 'low' });
      console.error('MOCK_API_CALL');
      const status = Number(process.env.FIXTURE_HTTP_STATUS);
      return Response.json({ provider: 'BaseTen', choices: [{ message: { content: '' },
        finish_reason: process.env.FIXTURE_FINISH_REASON }], usage: { completion_tokens: 256 } }, { status });
    };`);
  const args = ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)),
    '--provider', 'openrouter', '--category', 'health_probe',
    '--max', '64', '--no-fallback', 'Reply with exactly: PONG'];
  const ledger = path.join(home, 'usage.jsonl');
  const run = (status, finishReason) => execute(process.execPath, [...args, '--no-persist', '--usage-file', ledger], { env: {
    ...process.env, ORGIAST_HOME: home, OPENROUTER_API_KEY: 'test-only',
    FIXTURE_HTTP_STATUS: String(status), FIXTURE_FINISH_REASON: finishReason,
  }, timeout: 10000 });

  const { stderr } = await run(200, 'length');
  assert.match(stderr, /\[probe-reachable\] finish_reason=length/);
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).status, 'ok');
  for (const [status, finishReason, failure] of [[200, 'stop', /PONG 応答がありません/],
    ...[401, 402, 404].map(status => [status, 'length', new RegExp(`HTTP${status}`)])]) {
    await assert.rejects(run(status, finishReason), error => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, failure);
      assert.doesNotMatch(error.stderr, /\[probe-reachable\]/);
      assert.equal(error.stderr.match(/MOCK_API_CALL/g)?.length, 1);
      return true;
    });
  }

  const options = { env: {
    ...process.env, ORGIAST_HOME: home, OPENROUTER_API_KEY: 'test-only',
    ORGIAST_HEALTH_PROBE_CYCLE: '0', ORGIAST_HEALTH_PROBE_DAILY_CAP: '100',
    ORGIAST_HEALTH_PROBE_SHARE_MIN: '120', ORGIAST_LLM_RUN_CAP: '0',
    FIXTURE_HTTP_STATUS: '200', FIXTURE_FINISH_REASON: 'length',
  }, timeout: 10000 };
  const measured = await execute(process.execPath, args, options);
  assert.match(measured.stderr, /MOCK_API_CALL/);
  const shared = await execute(process.execPath, args, options);
  assert.match(shared.stderr, /\[probe-shared\]/);
  assert.doesNotMatch(shared.stderr, /MOCK_API_CALL/);
  assert.match(shared.stdout, /finish_reason=length.*本文なし/);
});

test('missing Gemini key routes explicit Gemini request through OpenRouter Gemini', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-gemini-openrouter-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'lane-suspend.json'), JSON.stringify({ 'gemini/gemini-3.6-flash': { status: 'active' } }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => { const body = JSON.parse(init.body); console.error('REQUEST ' + new URL(url).hostname + ' ' + body.model); return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: {} })); };`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'gemini', '--no-fallback', '--no-persist', '確認'], { env: { ...callerEnv, ORGIAST_HOME: dir, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), 'OK');
  assert.ok(stderr.includes(`[routing] gemini 鍵なし → openrouter/${OPENROUTER_GEMINI_MODEL}`));
  assert.ok(stderr.includes(`REQUEST openrouter.ai ${OPENROUTER_GEMINI_MODEL}`));
});

test('default fallback skips Gemini and Grok and reaches Kimi via OpenRouter', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-gemini-fallback-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'lane-suspend.json'), JSON.stringify({ 'gemini/gemini-3.6-flash': { status: 'active' } }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => { const model = JSON.parse(init.body).model; console.error('MODEL ' + model); return model === 'moonshotai/kimi-k3' ? new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }], usage: {} })) : new Response('unavailable', { status: 400 }); };`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'groq', '--no-persist', '確認'], { env: { ...callerEnv, ORGIAST_HOME: dir, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), 'OK');
  assert.doesNotMatch(stderr, /^MODEL .*?(gemini|grok)/im);
  assert.match(stderr, /^MODEL moonshotai\/kimi-k3$/m);
  assert.ok(stderr.includes('[openrouter:moonshotai/kimi-k3]'));
});

test('finish_reason=length で [truncated] 警告を stderr に出力する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-trunc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => new Response(JSON.stringify({ choices: [{ message: { content: '短い' }, finish_reason: 'length' }], usage: { completion_tokens: 10 } }));`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'groq', '--no-fallback', '--no-persist', 'test'], { env: { ...callerEnv, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' } });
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
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'other', '--provider', 'groq', '--no-fallback', '--no-persist', 'test'], { env: { ...callerEnv, ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' } });
  assert.equal(stdout.trim(), '全文');
  assert.doesNotMatch(stderr, /\[truncated\]/);
});

test('print-key-status reports native Gemini key status without OpenRouter substitution', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-key-status-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'gemini', '--print-key-status'], { env: { ...callerEnv, ORGIAST_HOME: dir, GEMINI_API_KEY: '', OPENROUTER_API_KEY: 'test-only' } }), error => {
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
    const options = { env: { ...callerEnv, ORGIAST_HOME: dir, ORGIAST_LLM_CATEGORY: '', ORGIAST_CALLER: 'unknown.mjs', ORGIAST_LLM_REQUIRE_CATEGORY: '', GEMINI_API_KEY: 'fixture', ...row.env } };
    const { stderr } = await execute(process.execPath, [...base, '--provider', 'gemini', '--model', 'gemini-fixture', '--prefer-provider', '--no-fallback', '--usage-file', ledger, ...(row.flags || []), row.prompt || 'test'], options);
    const record = JSON.parse(fs.readFileSync(ledger, 'utf8').trim());
    assert.equal(record.category, row.category); assert.equal(record.categorySource, row.source); assert.equal(record.caller, 'llm-ask');
    assert.ok(record.cwd); assert.ok(record.callerScript);
    if (!row.category) assert.match(stderr, /\[category-required\]/);
  }
  await assert.rejects(execute(process.execPath, [...base, '--provider', 'gemini', '--no-persist', 'test'], { env: { ...callerEnv, ORGIAST_HOME: dir, ORGIAST_CALLER: 'unknown.mjs', ORGIAST_LLM_CATEGORY: '', ORGIAST_LLM_REQUIRE_CATEGORY: '1' } }), e => e.code === 2 && /--category は必須/.test(e.stderr));
});

test('fuwa overrides explicit metered provider even with no-fallback, and defers with zero paid requests', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-fuwa-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module'; cp.spawn = () => { throw new Error('fixture codex unavailable'); }; syncBuiltinESMExports(); globalThis.fetch = async url => { console.error('FETCH ' + new URL(url).hostname); return new Response('unavailable', { status: 400 }); };`);
  const queue = path.join(dir, 'gb-reports', 'fuwa-lane');
  const env = {
    ...process.env,
    ORGIAST_HOME: dir, ORGIAST_FUWA_DIR: queue, ORGIAST_CALLER: 'caller.mjs',
    ORGIAST_JOB: '', ORDER_ID: '', ORDER_VIA_HOOK: '',
    GROQ_API_KEY: 'fixture', ZAI_API_KEY: 'fixture', CEREBRAS_API_KEY: 'fixture',
    GSK_PROXY_KEY: 'fixture', OPENROUTER_API_KEY: 'fixture',
  };
  for (const category of ['digest', 'jp_reply_draft']) {
    const ledger = path.join(dir, `${category}.jsonl`);
    await assert.rejects(execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'openrouter', '--category', category, '--prefer-provider', '--no-fallback', '--no-persist', '--usage-file', ledger, 'test'], { env: { ...env, ORGIAST_JP_REPLY_DRAFT_LANE: '' } }), error => {
      assert.equal(error.code, 75); assert.match(error.stderr, category === 'jp_reply_draft' ? /ふわへ依頼済み（結果待ち）/ : /従量プロバイダを使いません/);
      const calls = error.stderr.split('\n').filter(x => x.startsWith('FETCH'));
      assert.deepEqual(calls, category === 'jp_reply_draft' ? [] : ['FETCH api.groq.com', 'FETCH api.z.ai', 'FETCH api.cerebras.ai', 'FETCH www.genspark.ai']);
      return true;
    });
    const requests = fs.readFileSync(path.join(queue, 'requests-000.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.ok(requests.some(row => row.category === category && row.job === 'bg:caller' && row.prompt === 'test'));
    const rows = fs.readFileSync(ledger, 'utf8').trim().split('\n').map(JSON.parse);
    assert.ok(rows.length); assert.ok(rows.every(row => row.category === category && row.provider !== 'openrouter'));
  }
});

test('CLI rejects explicit non-X grok before requesting credentials or network', async () => {
  for (const category of ['general', 'health_probe', 'digest', 'web_research']) {
    for (const providerArgs of [['--provider', 'grok'], ['--provider', 'openrouter', '--model', 'x-ai/grok-4.6']]) {
      await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), ...providerArgs, '--category', category, '--no-persist', 'test'], {
        env: { ...callerEnv, ORGIAST_LLM_CATEGORY: '', ORGIAST_CALLER: 'unknown.mjs', ORGIAST_LLM_REQUIRE_CATEGORY: '' },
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
      env: { ...callerEnv, ORGIAST_HOME: dir, ORGIAST_LLM_CATEGORY: '', ORGIAST_CALLER: 'unknown.mjs', ORGIAST_LLM_REQUIRE_CATEGORY: '',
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
  const result = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'codex', '--category', 'digest', '--prefer-provider', '--no-fallback', '--no-persist', '--usage-file', ledger, '--system', 'system', 'prompt'], { env: { ...callerEnv, ORGIAST_HOME: dir } });
  assert.equal(result.stdout.trim(), 'final answer');
  const row = JSON.parse(fs.readFileSync(ledger, 'utf8').trim());
  assert.equal(row.provider, 'codex'); assert.equal(row.model, 'codex-cli/default'); assert.equal(row.category, 'digest');
});
import { decideProbe, recordProbeResult } from './lib/health-probe-budget.mjs';

function probeCliFixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-probe-cli-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, '.claude', 'health-probe-budget.json');
  const ledger = path.join(home, '.claude', 'executor-usage.jsonl');
  const mock = path.join(home, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async () => { console.error('MOCK_API_CALL'); return new Response(JSON.stringify({choices:[{message:{content:'PONG'}}],usage:{}})); };`);
  const env = { ...callerEnv, ORGIAST_HOME: home, GROQ_API_KEY: 'test-only', ORGIAST_JOB: '', ORGIAST_JOB_RUN: '', ORGIAST_LLM_RUN_CAP: '0', ORGIAST_HEALTH_PROBE_DAILY_CAP: '100', ORGIAST_HEALTH_PROBE_SHARE_MIN: '120', ORGIAST_HEALTH_PROBE_CYCLE: '0', ORGIAST_ORDER_SUMMARY_FILE: '' };
  const run = async (extra = [], overrides = {}, { noFallback = true } = {}) => {
    try { return { code: 0, ...await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--prefer-provider', ...(noFallback ? ['--no-fallback'] : []), '--category', 'health_probe', 'PONG', ...extra], { env: { ...env, ...overrides }, timeout: 10000 }) }; }
    catch (error) { return error; }
  };
  return { home, file, ledger, env, run };
}

test('health_probe shares success without API, ledger or rate-cap writes and preserves timestamp', async t => {
  const f = probeCliFixture(t), at = Date.now() - 60000;
  recordProbeResult({ provider: 'groq', file: f.file, now: at, ok: true, text: '' });
  const r = await f.run();
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'PONG');
  assert.match(r.stderr, /\[probe-shared\] groq/);
  assert.doesNotMatch(r.stderr, /MOCK_API_CALL/);
  assert.equal(fs.existsSync(f.ledger), false);
  assert.equal(fs.existsSync(path.join(f.home, '.claude', 'llm-rate-cap.json')), false);
  assert.equal(JSON.parse(fs.readFileSync(f.file)).last.groq.at, at);
});

test('health_probe retries a cached failure and shares the recovered result', async t => {
  const f = probeCliFixture(t);
  recordProbeResult({ provider: 'groq', file: f.file, ok: false, error: 'cached error' });
  const retry = await f.run();
  assert.equal(retry.code, 0, retry.stderr);
  assert.match(retry.stderr, /MOCK_API_CALL/);
  assert.doesNotMatch(retry.stderr, /\[probe-shared\]/);
  const state = JSON.parse(fs.readFileSync(f.file));
  assert.equal(state.count, 1);
  assert.equal(state.last.groq.ok, true);
  const ledger = fs.readFileSync(f.ledger, 'utf8');
  const shared = await f.run();
  assert.equal(shared.code, 0, shared.stderr);
  assert.equal(shared.stdout.trim(), 'PONG');
  assert.match(shared.stderr, /\[probe-shared\]/);
  assert.doesNotMatch(shared.stderr, /MOCK_API_CALL/);
  assert.equal(fs.readFileSync(f.ledger, 'utf8'), ledger);
});

test('health_probe refuses with exit 75 and records probe_budget once per day', async t => {
  const f = probeCliFixture(t);
  decideProbe({ provider: 'groq', file: f.file, env: {} });
  for (let i = 0; i < 2; i++) {
    const r = await f.run([], { ORGIAST_HEALTH_PROBE_DAILY_CAP: '1' });
    assert.equal(r.code, 75, r.stderr);
    assert.match(r.stderr, /\[probe-budget\]/);
    assert.doesNotMatch(r.stderr, /MOCK_API_CALL/);
  }
  const rows = fs.readFileSync(f.ledger, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].provider, rows[0].status, rows[0].cap, rows[0].calls], ['none', 'probe_budget', 1, 1]);
});

test('real mocked probe records its result; no-persist and usage-file bypass the probe gate', async t => {
  const f = probeCliFixture(t);
  const first = await f.run();
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stderr, /MOCK_API_CALL/);
  const state = JSON.parse(fs.readFileSync(f.file));
  assert.equal(state.last.groq.text, 'PONG');
  assert.equal(state.count, 1);
  for (const extra of [['--no-persist'], ['--usage-file', path.join(f.home, 'custom.jsonl')]]) {
    const r = await f.run(extra, { ORGIAST_HEALTH_PROBE_DAILY_CAP: '1' });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /MOCK_API_CALL/);
    assert.doesNotMatch(r.stderr, /\[probe-shared\]|\[probe-budget\]/);
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(f.file)), state);
});

for (const summaryMode of ['existing', 'unset', 'missing']) {
  test(`order run-cap appends summary only once when summary is ${summaryMode}`, async t => {
    const f = probeCliFixture(t), summary = path.join(f.home, 'summary-014.md');
    fs.mkdirSync(path.dirname(f.file), { recursive: true });
    fs.writeFileSync(path.join(f.home, '.claude', 'llm-run-cap.json'), JSON.stringify({ 'order:test-id': { n: 50, t: Date.now() } }));
    if (summaryMode === 'existing') fs.writeFileSync(summary, 'existing\n');
    for (let i = 0; i < 2; i++) {
      const r = await f.run([], { ORGIAST_JOB_RUN: 'order:test-id', ORGIAST_JOB: 'ai-ask-interceptor', ORGIAST_CALLER: 'test-caller', ORGIAST_LLM_RUN_CAP: '50', ORGIAST_ORDER_SUMMARY_FILE: summaryMode === 'unset' ? '' : summary });
      assert.equal(r.code, 75, r.stderr);
      assert.match(r.stderr, /\[run-cap\]/);
      assert.doesNotMatch(r.stderr, /MOCK_API_CALL/);
    }
    if (summaryMode === 'existing') {
      const body = fs.readFileSync(summary, 'utf8');
      assert.equal(body.match(/### 安いAI上限到達/g).length, 1);
      assert.match(body, /指示ID test-id・\d{4}-\d\d-\d\d \d\d:\d\d JST/);
      assert.match(body, /上限 50 件/);
      assert.match(body, /job=ai-ask-interceptor category=health_probe caller=test-caller/);
      assert.ok(body.startsWith('existing\n'));
    } else assert.equal(fs.existsSync(summary), false);
  });
}

test('health_probe failure is recorded from a mocked real attempt', async t => {
  const f = probeCliFixture(t);
  fs.writeFileSync(path.join(f.home, 'mock.mjs'), `globalThis.fetch = async () => { console.error('MOCK_API_CALL'); return new Response('mock unauthorized', {status:401}); };`);
  const result = await f.run();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /MOCK_API_CALL/);
  const state = JSON.parse(fs.readFileSync(f.file));
  assert.equal(state.count, 1);
  assert.equal(state.last.groq.ok, false);
  assert.match(state.last.groq.error, /401|unauthorized/);
  const retry = await f.run();
  assert.equal(retry.code, 1);
  assert.match(retry.stderr, /MOCK_API_CALL/);
  assert.doesNotMatch(retry.stderr, /\[probe-shared\]/);
  const after = JSON.parse(fs.readFileSync(f.file));
  assert.equal(after.count, 2);
  assert.equal(after.last.groq.ok, false);
  assert.ok(after.last.groq.at > state.last.groq.at);
});

test('health_probe fallback response records the probed provider as failed', async t => {
  const f = probeCliFixture(t);
  fs.writeFileSync(path.join(f.home, 'mock.mjs'), `globalThis.fetch = async url => {
    const host = new URL(url).hostname;
    console.error('FETCH ' + host);
    return host === 'api.groq.com'
      ? new Response('groq unavailable', { status: 400 })
      : new Response(JSON.stringify({ choices: [{ message: { content: 'PONG' } }], usage: {} }));
  };`);
  const result = await f.run([], { ZAI_API_KEY: 'test-only' }, { noFallback: false });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stderr, /FETCH api\.groq\.com/);
  assert.match(result.stderr, /FETCH api\.z\.ai/);
  const state = JSON.parse(fs.readFileSync(f.file));
  assert.equal(state.last.groq.ok, false);
  assert.match(state.last.groq.error, /^fallback: glm\/.+ が応答（groq は失敗）$/);
  assert.equal(state.last.groq.text, '');
});

test('カテゴリ未解決時は exit 2 になり no_category を記録する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-no-category-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(execute(process.execPath, [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', 'test'], {
    env: { ...callerEnv, ORGIAST_LLM_CATEGORY: '', ORGIAST_HOME: dir, ORGIAST_LLM_STRICT_CATEGORY: '1', GROQ_API_KEY: 'test-only' },
  }), error => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /--category は必須です/);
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
    env: { ...callerEnv, ORGIAST_LLM_CATEGORY: '', ORGIAST_HOME: dir, ORGIAST_LLM_STRICT_CATEGORY: '1' },
  });
  assert.match(stdout.trim(), /^\[fuwa-queued\] fuwa-/);
  const queued = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'fuwa-queue.jsonl'), 'utf8').trim());
  assert.equal(queued.prompt, '要約');
  assert.equal(queued.category, 'digest');
  assert.equal(queued.status, 'queued');
  const usage = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'executor-usage.jsonl'), 'utf8').trim());
  assert.equal(usage.lane, 'fuwa');
  assert.equal(usage.categorySource, 'flag');
});

test('--category digest だけではキューへ入らず同期で実行される', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-no-fuwa-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (url, init) => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }));`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-fallback', '--category', 'digest', '要約'], {
    env: { ...callerEnv, ORGIAST_LLM_CATEGORY: '', ORGIAST_HOME: dir, GROQ_API_KEY: 'test-only' },
  });
  assert.equal(stdout.trim(), 'ok');
  assert.doesNotMatch(stderr, /\[fuwa-queued\]/);
  const usage = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'executor-usage.jsonl'), 'utf8').trim());
  assert.equal(usage.lane, 'metered_fuwa_candidate');
});

test('--usage-file で ORGIAST_JOB=line-digest の推定カテゴリではキューへ入らず同期で実行される', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-inferred-fuwa-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }));`);
  const { stdout, stderr } = await execute(process.execPath, ['--import', pathToFileURL(mock).href, fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-fallback', '--usage-file', path.join(dir, '.claude', 'executor-usage.jsonl'), '要約'], {
    env: { ...callerEnv, ORGIAST_LLM_CATEGORY: '', ORGIAST_HOME: dir, ORGIAST_JOB: 'line-digest', ORGIAST_LLM_STRICT_CATEGORY: '1', GROQ_API_KEY: 'test-only' },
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
    env: { ...callerEnv, ORGIAST_LLM_CATEGORY: '', ORGIAST_HOME: dir, ORGIAST_LLM_STRICT_CATEGORY: '1' },
  }), error => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, /10文字以上/);
    return true;
  });
});

test('ふわの環境指定や既知のジョブでも通常実行のカテゴリ必須チェックは有効', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-ask-env-lane-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...callerEnv, ORGIAST_HOME: dir, ORGIAST_JOB: 'line-digest', ORGIAST_LLM_LANE: 'fuwa', ORGIAST_LLM_CATEGORY: '' };
  const cli = [fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--provider', 'groq', '--no-persist'];
  const queue = path.join(dir, '.claude', 'fuwa-queue.jsonl');
  await assert.rejects(execute(process.execPath, [...cli, '要約'], { env }), e => e.code === 2 && /--category は必須/.test(e.stderr));
  assert.equal(fs.existsSync(queue), false);
  await execute(process.execPath, [...cli, '--category', 'digest', '要約'], { env });
  assert.equal(JSON.parse(fs.readFileSync(queue, 'utf8')).job, 'line-digest');
  assert.equal(fs.existsSync(path.join(dir, '.claude', 'executor-usage.jsonl')), false);
});

test('classification は固定 glm も差し替え、no-persist のベンチだけ維持する', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'glm-cli-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mock = path.join(home, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async (_, init) =>
    Response.json({ choices: [{ message: { content: JSON.parse(init.body).model } }] });`);
  const run = (...flags) => execute(process.execPath, ['--import', pathToFileURL(mock).href,
    fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'classification',
    '--provider', 'glm', '--prefer-provider', '--no-fallback', ...flags, 'test'],
  { env: { ...callerEnv, ORGIAST_HOME: home, OPENROUTER_API_KEY: 'fixture', ZAI_API_KEY: 'fixture' } });
  const normal = await run();
  assert.match(normal.stderr, /classification は glm を使いません/);
  assert.equal(normal.stdout.trim(), 'deepseek/deepseek-v4-flash');
  assert.equal((await run('--no-persist')).stdout.trim(), 'glm-5.3');
});

test('general の想定レーンを設定しても CLI の provider 省略は従来どおり使用法エラー', async () => {
  const { laneForCategory } = await import('./lib/cheap-ai-routing.mjs');
  assert.deepEqual(laneForCategory('general'), {
    lane: 'llm-ask', provider: 'deepseek', model: 'deepseek/deepseek-v4-flash',
    fallback: { provider: 'openrouter', model: 'openai/gpt-oss-120b' },
  });
  await assert.rejects(execute(process.execPath, [
    fileURLToPath(new URL('./llm-ask.mjs', import.meta.url)), '--category', 'general', '--no-persist', 'test',
  ], { env: callerEnv }), error => error.code === 2 && /使い方: .*--provider/.test(error.stderr));
});
