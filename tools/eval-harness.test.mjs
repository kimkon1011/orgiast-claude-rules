import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createEvaluationCostResolver, formatEvaluationCost, readConfig, isDailyLimit, isUnmeasurable, JUDGE_CHAIN, paretoClassification, recommendations, resolveJudgeChain, resultRecord, retryDelay, suspiciousTasks } from './eval-harness.mjs';

// Run the real CLI with isolated home/config/results and a fetch stub; --all also
// writes a routing table, so copy its modules rather than touching the checkout.
function runHarness(t, { cooldown = {}, tasks, config, overlay, responses = [], args = ['--provider', 'openrouter'], catalog = null } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-cooldown-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const tools = path.join(home, 'tools'), evalDir = path.join(home, '.claude', 'eval');
  fs.mkdirSync(path.join(tools, 'lib'), { recursive: true });
  fs.mkdirSync(evalDir, { recursive: true });
  for (const file of ['llm-category.mjs', 'cheap-ai-routing.json', 'lib/cheap-ai-routing.mjs', 'fuwa-lane.mjs', 'lib/usage-origin.mjs', 'lib/llm-model-health.mjs',
    'lib/llm-daily-cap.mjs', 'lib/llm-state.mjs', 'lib/rename-retry.mjs', 'lib/progress-file-lock.mjs', 'lib/codex-llm.mjs', 'lib/codex-native.mjs']) {
    fs.copyFileSync(new URL(file, import.meta.url), path.join(tools, file));
  }
  for (const file of ['eval-harness.mjs', 'eval-exec-checks.mjs', 'is-entry.mjs', 'routing-table.mjs', 'llm-fallback.mjs', 'redact-secrets.mjs', 'provider-routing.mjs', 'rate-budget.mjs', 'fallback-backend-health.mjs', 'codex-cooldown.mjs', 'executor-status.mjs', 'lib/provider-daily-cooldown.mjs', 'lib/eval-config.mjs', 'lib/executor-gate.mjs', 'lib/lane-disabled.mjs', 'lib/lane-real-health.mjs', 'lib/redact.mjs', 'lib/absolute-rules.mjs']) {
    fs.copyFileSync(new URL(file, import.meta.url), path.join(tools, file));
  }
  const seed = tasks || [{ id: 'one', category: 'classification', prompt: 'test', expect: { type: 'contains', value: 'ok' } }];
  fs.writeFileSync(path.join(tools, 'eval-tasks.seed.jsonl'), seed.map(JSON.stringify).join('\n') + '\n');
  fs.writeFileSync(path.join(tools, 'eval-providers.json'), JSON.stringify(config || [{ provider: 'groq', model: 'test' }, { provider: 'openrouter', model: 'test' }]));
  if (overlay !== undefined) fs.writeFileSync(path.join(evalDir, 'providers.local.json'), typeof overlay === 'string' ? overlay : JSON.stringify(overlay));
  fs.writeFileSync(path.join(home, '.claude', 'provider-cooldown.json'), JSON.stringify(cooldown));
  const preload = path.join(home, 'mock-fetch.mjs');
  fs.writeFileSync(preload, `
    import fs from 'node:fs';
    const responses = ${JSON.stringify(responses)};
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/api/v1/models')) return new Response(JSON.stringify(${JSON.stringify(catalog)}), { status: 200 });
      fs.appendFileSync(${JSON.stringify(path.join(home, 'fetch.jsonl'))}, JSON.stringify(String(url)) + '\\n');
      const response = responses.shift();
      if (!response) throw new Error('unexpected fetch');
      return new Response(response.body, { status: response.status || 200, headers: response.headers });
    };
  `);
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, path.join(tools, 'eval-harness.mjs'), ...args], {
    cwd: home, encoding: 'utf8', timeout: 15000,
    env: { ...process.env, HOME: home, USERPROFILE: home, GROQ_API_KEY: 'test', OPENROUTER_API_KEY: 'test' },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const readLines = (file) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  return {
    ...result,
    calls: readLines(path.join(home, 'fetch.jsonl')),
    results: readLines(path.join(home, '.claude', 'eval-results.jsonl')),
    runs: fs.readdirSync(path.join(evalDir, 'runs')),
    cooldown: JSON.parse(fs.readFileSync(path.join(home, '.claude', 'provider-cooldown.json'), 'utf8')),
  };
}

const activeCooldown = () => ({ until: Date.now() + 3600000, reason: 'daily_limit' });
const success = { body: JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }) };

test('judge はクールダウン中の候補をスキップし次の候補へ自動切替する（日次上限でevalが全滅しない）', (t) => {
  const passVerdict = { body: JSON.stringify({ choices: [{ message: { content: 'PASS' }, finish_reason: 'stop' }] }) };
  const result = runHarness(t, {
    cooldown: { groq: activeCooldown() }, responses: [success, passVerdict],
    tasks: [{ id: 'judge', category: 'classification', prompt: 'test', expect: { type: 'judge' } }],
  });
  assert.equal(result.calls.length, 2);
  assert.ok(result.calls.every((url) => /openrouter/.test(url)));
  assert.match(result.stderr, /JUDGE切替 groq → deepseek \(日次上限\)/);
  assert.equal(result.results[0].pass, 1);
  assert.equal(result.results[0].errors, 0);
  assert.doesNotMatch(result.stderr, /ERROR judge/);
});

test('--all skips all tasks for a cooled-down provider and runs the next provider', (t) => {
  const result = runHarness(t, { cooldown: { groq: activeCooldown() }, responses: [success], args: ['--all'] });
  assert.match(result.stdout, /SKIP groq: cooldown中 \(daily_limit, 残り\d+分\)/);
  assert.equal(result.calls.length, 1);
  assert.match(result.calls[0], /openrouter/);
  assert.deepEqual(result.results.map((row) => row.provider), ['openrouter']);
  assert.equal(result.results[0].pass, 1);
  assert.equal(result.runs.length, 1);
  assert.match(result.runs[0], /openrouter/);
  assert.doesNotMatch(result.stderr, /ERROR/);
});

test('single-provider run skips before executing any tasks or fetching', (t) => {
  const result = runHarness(t, { cooldown: { openrouter: activeCooldown() } });
  assert.match(result.stdout, /SKIP openrouter: cooldown中/);
  assert.deepEqual(result.calls, []);
  assert.deepEqual(result.results, []);
  assert.deepEqual(result.runs, []);
});

test('OpenRouter daily quota records OpenRouter and call skips the next task without fetching', (t) => {
  const groq = activeCooldown();
  const result = runHarness(t, {
    cooldown: { groq }, responses: [{ status: 429, body: 'Requests per day (RPD) exceeded' }],
    tasks: ['one', 'two', 'three'].map((id) => ({ id, category: 'classification', prompt: 'test', expect: { type: 'contains', value: 'ok' } })),
  });
  assert.equal(result.calls.length, 1);
  assert.match(result.stderr, /ERROR one: 429:/);
  assert.match(result.stderr, /ERROR two: SKIP openrouter: cooldown中/);
  assert.match(result.stderr, /ERROR three: SKIP openrouter: cooldown中/);
  assert.doesNotMatch(result.stderr, /RETRY/);
  assert.deepEqual(result.cooldown.groq, groq);
  const recorded = result.cooldown.openrouter;
  assert.equal(recorded.reason, 'daily_limit');
  const when = new Date(recorded.recordedAt);
  assert.equal(recorded.until, Date.UTC(when.getUTCFullYear(), when.getUTCMonth(), when.getUTCDate() + 1));
});

for (const status of [429, 503]) {
  test(`ordinary HTTP ${status} still retries three times without marking cooldown`, (t) => {
    const result = runHarness(t, {
      responses: [...Array.from({ length: 3 }, () => ({ status, body: 'temporary overload', headers: { 'retry-after': '0' } })), success],
    });
    assert.equal(result.calls.length, 4);
    assert.equal((result.stderr.match(/RETRY openrouter/g) || []).length, 3);
    assert.deepEqual(result.cooldown, {});
    assert.equal(result.results[0].pass, 1);
  });
}

test('expired cooldown allows HTTP and normal task execution', (t) => {
  const result = runHarness(t, { cooldown: { openrouter: { until: Date.now() - 1000, reason: 'daily_limit' } }, responses: [success] });
  assert.equal(result.calls.length, 1);
  assert.equal(result.results[0].pass, 1);
  assert.doesNotMatch(result.stdout, /SKIP/);
});

function task(id, category, status, extra = {}) {
  return { id, category, status, pass: status === 'pass', costUsd: 0.001, ms: 10, ...extra };
}

test('attemptedRate は pass/n、既存 rate は pass/graded のまま', () => {
  const r = resultRecord('p', 'm', [task('a', 'cat', 'pass'), task('b', 'cat', 'fail'), task('c', 'cat', 'error')], '2026-08-26T00:00:00Z');
  assert.equal(r.attemptedRate, 1 / 3);
  assert.equal(r.rate, 1 / 2);
  assert.deepEqual(r.tasks, [
    { id: 'a', category: 'cat', pass: true, status: 'pass' },
    { id: 'b', category: 'cat', pass: false, status: 'fail' },
    { id: 'c', category: 'cat', pass: false, status: 'error' }
  ]);
});

test('errors + truncated が n の1割超なら計測不能で推薦されない', () => {
  const bad = resultRecord('quota', 'flash', [task('ok', 'cat', 'pass'), ...Array.from({ length: 8 }, (_, i) => task(`p${i}`, 'cat', 'pass')), task('e1', 'cat', 'error'), task('e2', 'cat', 'truncated')]);
  const good = resultRecord('stable', 'model', Array.from({ length: 11 }, (_, i) => task(`g${i}`, 'cat', i ? 'pass' : 'fail')));
  assert.equal(isUnmeasurable(bad), true);
  assert.equal(paretoClassification(bad), '🚫計測不能 (エラー1件・切断1件)');
  const output = recommendations([bad, good]).join('\n');
  assert.doesNotMatch(output, /quota\/flash/);
  assert.match(output, /stable\/model/);
});

test('半数以上が fail/error のタスクは警告され推薦根拠から外れる', () => {
  const rows = [
    resultRecord('a', 'm', [task('rep-03', 'jp_reply', 'fail'), task('good', 'jp_reply', 'pass')]),
    resultRecord('b', 'm', [task('rep-03', 'jp_reply', 'error'), task('good', 'jp_reply', 'pass')]),
    resultRecord('c', 'm', [task('rep-03', 'jp_reply', 'pass'), task('good', 'jp_reply', 'pass')])
  ];
  assert.deepEqual(suspiciousTasks(rows), [{ id: 'rep-03', participants: 3, failed: 2 }]);
  const output = recommendations(rows).join('\n');
  assert.match(output, /タスク rep-03: 3プロバイダ中2で失敗/);
  assert.match(output, /成功率 100%/);
});

const fakeResponse = (retryAfter) => ({ headers: { get: (n) => (n === 'retry-after' ? retryAfter : null) } });

test('isDailyLimit は本文の RPD 文字列で日次上限を判定する', () => {
  assert.equal(isDailyLimit(429, 'Rate limit reached ... on requests per day (RPD): Limit 1000, Used 1000'), true);
  assert.equal(isDailyLimit(429, 'Rate limit reached ... on tokens per minute (TPM): Limit 6000'), false);
  assert.equal(isDailyLimit(500, 'requests per day (RPD)'), false);
  assert.equal(isDailyLimit(429, ''), false);
});

test('retryDelay は retry-after を30秒にクランプする', () => {
  assert.equal(retryDelay(fakeResponse('87'), 0), 30000);
  assert.equal(retryDelay(fakeResponse('5'), 0), 5000);
  assert.equal(retryDelay(fakeResponse(null), 2), 4000);
});

test('resultRecord は空配列でも例外を投げず n:0 rate:null を返す（中断時の部分結果パス）', () => {
  const r = resultRecord('groq', 'm', [], '2026-09-10T00:00:00Z');
  assert.equal(r.n, 0);
  assert.equal(r.rate, null);
  assert.equal(r.attemptedRate, null);
  assert.deepEqual(r.tasks, []);
});

test('resolveJudgeChain は --judge-provider を先頭に置き重複除去する', () => {
  assert.deepEqual(resolveJudgeChain('deepseek'), ['deepseek', 'groq', 'openrouter', 'gemini', 'anthropic']);
  assert.deepEqual(resolveJudgeChain(''), JUDGE_CHAIN);
  assert.equal(new Set(resolveJudgeChain('gemini')).size, JUDGE_CHAIN.length);
});

// 同一providerの複数モデルを実際のCLIで走らせ、候補ごとの単価が結果へ届くことを検証。
test('scout candidates run through --all with model-specific prices', (t) => {
  const config = [
    { provider: 'openrouter', model: 'existing', costPerMillion: [1, 2] },
    { provider: 'openrouter', model: 'scouted', costPerMillion: [0.1, 0.2] },
  ];
  const response = { body: JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 1000 } }) };
  const all = runHarness(t, { config: config.slice(0, 1), overlay: config.slice(1), responses: [response, response], args: ['--all'] });
  assert.deepEqual(all.results.map((r) => [r.model, r.costUsd]), [['existing', 0.003], ['scouted', 0.0003]]);
  const selected = runHarness(t, { config: config.slice(0, 1), overlay: config.slice(1), responses: [response], args: ['--provider', 'openrouter', '--model', 'scouted'] });
  assert.equal(selected.results[0].costUsd, 0.0003);
  const unknown = runHarness(t, { config, responses: [response], args: ['--provider', 'openrouter', '--model', 'unconfigured'] });
  assert.equal(unknown.results[0].costUsd, null);
});

test('readConfig merges by provider+model with overlay precedence, including skip', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configFile = path.join(dir, 'repo.json'), overlayFile = path.join(dir, 'local.json');
  const repo = [{ provider: 'openrouter', model: 'same', costPerMillion: [1, 2] },
    { provider: 'groq', model: 'same' }, { provider: 'mistral', model: 'blocked', skip: true }];
  const overlay = [{ provider: 'openrouter', model: 'same', costPerMillion: [0, 0], skip: true },
    { provider: 'openrouter', model: 'new' }];
  fs.writeFileSync(configFile, JSON.stringify(repo));
  fs.writeFileSync(overlayFile, JSON.stringify(overlay));
  assert.deepEqual(readConfig({ configFile, overlayFile }), [overlay[0], repo[1], repo[2], overlay[1]]);
  for (const invalid of ['broken', '{}', 'null', '[null]', '[{"provider":"openrouter"}]']) {
    fs.writeFileSync(overlayFile, invalid);
    assert.deepEqual(readConfig({ configFile, overlayFile }), repo);
  }
  fs.unlinkSync(overlayFile);
  assert.deepEqual(readConfig({ configFile, overlayFile }), repo);
  fs.mkdirSync(overlayFile); // unreadable as a regular file on Windows and Linux
  assert.deepEqual(readConfig({ configFile, overlayFile }), repo);
  fs.rmdirSync(overlayFile);
  fs.writeFileSync(overlayFile, JSON.stringify(overlay));
  fs.writeFileSync(configFile, 'broken');
  assert.deepEqual(readConfig({ configFile, overlayFile }), overlay);
});

test('--all honors overlay skip and replacement price without duplicate execution', (t) => {
  const result = runHarness(t, {
    config: [{ provider: 'groq', model: 'blocked' }, { provider: 'openrouter', model: 'same', costPerMillion: [1, 2] }],
    overlay: [{ provider: 'groq', model: 'blocked', skip: true },
      { provider: 'openrouter', model: 'same', costPerMillion: [0, 0] },
      { provider: 'openrouter', model: 'new', costPerMillion: [0, 0] }],
    responses: [success, success], args: ['--all', '--limit', '1', '--category', 'classification'],
  });
  assert.match(result.stdout, /SKIP groq/);
  assert.equal(result.calls.length, 2);
  assert.deepEqual(result.results.map((r) => [r.model, r.costUsd]), [['same', 0], ['new', 0]]);
});

test('OpenRouter カタログ単価をモデル別に計算し、並行呼出も1回取得', async () => {
  let calls = 0;
  const resolve = createEvaluationCostResolver({ fetchImpl: async url => {
    calls++; assert.equal(url, 'https://openrouter.ai/api/v1/models');
    return { ok: true, json: async () => ({ data: [{ id: 'meta/muse-wonder', pricing: { prompt: '0.000004', completion: '0.000020' } }] }) };
  } });
  const usage = { inTok: 10000, outTok: 4500 };
  assert.deepEqual(await Promise.all(Array.from({ length: 3 }, () => resolve('openrouter', 'meta/muse-wonder', usage))), [0.13, 0.13, 0.13]);
  assert.equal(await resolve('openrouter', 'missing', usage), null);
  assert.equal(calls, 1);
});

test('カタログ失敗は再取得せず null を集計・表示まで保持し、無料推薦にしない', async () => {
  let calls = 0;
  const resolve = createEvaluationCostResolver({ fetchImpl: async () => { calls++; throw new Error('SECRET'); } });
  for (const id of ['one', 'two']) assert.equal(await resolve('openrouter', id, { inTok: 100, outTok: 200 }), null);
  assert.equal(calls, 1);
  const record = resultRecord('openrouter', 'unknown', [task('a', 'code', 'pass', { costUsd: null }), task('b', 'code', 'pass')]);
  assert.equal(record.costUsd, null);
  assert.equal(record.byCategory.code.costUsd, null);
  assert.equal(formatEvaluationCost(record.costUsd), '単価不明');
  assert.match(recommendations([record]).join(), /単価不明/);
});

test('CLI でも未設定モデルの単価をカタログから補い、取得不能なら単価不明', t => {
  const response = { body: JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10000, completion_tokens: 4500 } }) };
  const opts = { config: [{ provider: 'openrouter', model: 'meta/muse-wonder' }], args: ['--provider', 'openrouter', '--model', 'meta/muse-wonder'], responses: [response] };
  const known = runHarness(t, { ...opts, catalog: { data: [{ id: 'meta/muse-wonder', pricing: { prompt: '0.000004', completion: '0.000020' } }] } });
  assert.equal(known.results[0].costUsd, 0.13);
  const unknown = runHarness(t, opts);
  assert.equal(unknown.results[0].costUsd, null);
  assert.match(unknown.stdout, /単価不明/);
});

test('DeepSeek evaluation ignores native cooldown and obeys OpenRouter cooldown', t => {
  const config = [{ provider: 'deepseek', model: 'deepseek-flash' }];
  const args = ['--provider', 'deepseek'];
  const live = runHarness(t, { config, args, cooldown: { deepseek: activeCooldown() }, responses: [success] });
  assert.equal(live.calls.length, 1);
  assert.match(live.calls[0], /openrouter\.ai/);
  const blocked = runHarness(t, { config, args, cooldown: { openrouter: activeCooldown() } });
  assert.equal(blocked.calls.length, 0);
});
