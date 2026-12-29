import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { LLM_CATEGORIES, isXCategory } from './lib/llm-categories.mjs';
import { laneForCategory } from './lib/cheap-ai-routing.mjs';
import { allowedForCategory, callWithFallback } from './llm-fallback.mjs';

// handoff-branch-coverage-gate.test.mjs と同じ単独実行の assert ランナー。
export async function runTests() {
  let total = 0, failed = 0;
  async function test(name, fn) {
    total++;
    try { await fn(); console.log(`PASS ${name}`); }
    catch (error) { failed++; console.error(`FAIL ${name}\n${error.stack}`); }
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-category-routing-'));
  const cli = fileURLToPath(new URL('./llm-ask.mjs', import.meta.url));
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `import cp from 'node:child_process';
  import { syncBuiltinESMExports } from 'node:module';
  cp.spawn = () => { console.error('MOCK_SPAWN'); throw new Error('unexpected provider spawn'); };
  syncBuiltinESMExports();
  globalThis.fetch = async () => {
    console.error('MOCK_FETCH');
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }));
  };`);
  const callerEnv = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !/^(ORDER_|ORGIAST_JOB(?:_|$))/i.test(key)));
  const queue = path.join(dir, 'fuwa-queue');
  const env = { ...callerEnv, ORGIAST_HOME: dir, ORGIAST_FUWA_DIR: queue, HOME: dir, USERPROFILE: dir,
    ORGIAST_JP_REPLY_DRAFT_LANE: '', ORGIAST_LLM_CATEGORY: '', OPENROUTER_API_KEY: 'test-only' };
  function run(args = [], extraEnv = {}) {
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(mock).href,
      cli, '--provider', 'openrouter', '--no-persist', ...args, 'x'],
    { env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 15000, windowsHide: true });
    assert.ifError(result.error);
    return result;
  }
  function rejected(result) {
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stderr.trim(), '--category は必須です。指定可能: ' + LLM_CATEGORIES.join('|'));
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /MOCK_FETCH/);
  }
  const pinned = ['--no-fallback', '--prefer-provider'];
  const fallbackOptions = {
    persistState: false,
    cooldownFile: path.join(dir, 'cooldown.json'),
    ledgerFile: path.join(dir, 'ledger.jsonl'),
    budgetFile: path.join(dir, 'budget.json'),
    payloadFor: candidate => ({ url: `https://${candidate.provider}.invalid`, init: {} }),
  };
  try {
    await test('category 未指定は exit 2、必須エラー、API 呼び出しなし', () => rejected(run()));
    await test('未知の category foobar は exit 2', () => rejected(run(['--category', 'foobar'])));
    await test('未知の環境変数 category は exit 2', () => rejected(run([], { ORGIAST_LLM_CATEGORY: 'foobar' })));
    await test('環境変数 category を採用して実行する', () => {
      const r = run(pinned, { ORGIAST_LLM_CATEGORY: 'classification' });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stderr, /MOCK_FETCH/);
      assert.equal(r.stdout.trim(), 'ok');
    });
    await test('CLI category は環境変数より優先する', () => {
      assert.equal(run([...pinned, '--category', 'extraction'], { ORGIAST_LLM_CATEGORY: 'foobar' }).status, 0);
      rejected(run(['--category', 'foobar'], { ORGIAST_LLM_CATEGORY: 'classification' }));
    });
    await test('空値・値欠落の明示指定は環境変数に逃がさない', () => {
      rejected(run(['--category', ''], { ORGIAST_LLM_CATEGORY: 'classification' }));
      rejected(run(['--category', '--no-fallback'], { ORGIAST_LLM_CATEGORY: 'classification' }));
    });
    await test('正準カテゴリはすべて CLI で受理する', () => {
      for (const category of LLM_CATEGORIES) {
        const r = run([...pinned, '--category', category]);
        if (category === 'jp_reply_draft') {
          assert.equal(r.status, 75, r.stderr);
          assert.equal(r.stdout, '');
          assert.match(r.stderr, /\[fuwa\] jp_reply_draft をふわへ依頼済み（結果待ち）/);
          assert.doesNotMatch(r.stderr, /MOCK_FETCH|MOCK_SPAWN/);
          const requests = fs.readFileSync(path.join(queue, 'requests-000.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
          assert.equal(requests.length, 1);
          assert.equal(requests[0].category, category);
          assert.equal(requests[0].prompt, 'x');
          continue;
        }
        assert.equal(r.status, 0, `${category}: ${r.stderr}`);
        assert.equal(r.stdout.trim(), 'ok');
      }
    });
    await test('category の前後空白と大文字を正規化する', () => {
      assert.equal(run([...pinned, '--category', ' CLASSIFICATION ']).status, 0);
    });
    await test('print-key-status は category 不要で API を呼ばない', () => {
      const r = run(['--print-key-status']);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.trim(), 'OPENROUTER_API_KEY: 設定済み');
      assert.doesNotMatch(r.stderr, /MOCK_FETCH/);
    });
    await test('usage-file は category 不要でベンチを実行できる', () => {
      const ledger = path.join(dir, 'usage.jsonl');
      const r = run([...pinned, '--usage-file', ledger]);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8').trim()).category, '');
    });
    await test('X カテゴリだけを isXCategory が認識する', () => {
      assert.equal(isXCategory('x_post'), true);
      assert.equal(isXCategory('x_reply'), true);
      assert.equal(isXCategory('x_analysis'), true);
      assert.equal(isXCategory('summarize'), false);
    });
    await test('digest は fuwa、fallback は openrouter', () => {
      const route = laneForCategory('digest');
      assert.equal(route.lane, 'fuwa');
      assert.equal(route.fallback.provider, 'openrouter');
    });
    await test('transcript の DeepSeek 禁止を維持する', () => {
      assert.equal(allowedForCategory({ provider: 'deepseek' }, 'transcript'), false);
    });
    for (const category of ['summarize', 'x_post']) {
      await test(`grok は ${category} の連鎖で ${category === 'x_post' ? '残る' : '除外される'}`, async () => {
        const urls = [];
        const result = await callWithFallback({ ...fallbackOptions, category,
          start: { provider: 'groq', model: 'test' },
          chain: [{ provider: 'grok', model: 'test' }, { provider: 'openrouter', model: 'test' }],
          fetchImpl: async url => {
            urls.push(url);
            return new Response('{}', { status: url.includes('groq.') ? 403 : 200 });
          },
        });
        const expected = category === 'x_post' ? 'grok' : 'openrouter';
        assert.equal(result.candidate.provider, expected);
        assert.deepEqual(urls, ['https://groq.invalid', `https://${expected}.invalid`]);
      });
    }
    await test('grok の除外理由 category_not_x を返す', async () => {
      await assert.rejects(callWithFallback({ ...fallbackOptions, category: 'summarize',
        start: { provider: 'grok', model: 'test' }, chain: [],
        fetchImpl: async () => assert.fail('grok を呼ばない'),
      }), error => {
        assert.ok(error.skipped.some(entry => entry.provider === 'grok' && entry.reason === 'category_not_x'));
        return true;
      });
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(`${total - failed}/${total} 件通過${failed ? `（${failed} 件失敗）` : '（全緑）'}`);
  return failed ? 1 : 0;
}

if (isEntry(import.meta.url)) process.exitCode = await runTests();
