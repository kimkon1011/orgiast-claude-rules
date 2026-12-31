import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { usageOrigin } from './lib/usage-origin.mjs';
import { enforceDailyCap, takeDailySlot } from './lib/llm-daily-cap.mjs';
import { claimModelProbe, modelLaneBlock, noteModelOutcome } from './lib/llm-model-health.mjs';
import { enqueueFuwa, waitForFuwa } from './fuwa-lane.mjs';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('./llm-ask.mjs', import.meta.url));
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cheap-ai-usage-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude');
  const ledger = path.join(dir, 'executor-usage.jsonl');
  const input = path.join(home, 'mock.mjs');
  fs.mkdirSync(dir);
  return {
    home, dir, ledger,
    rows: () => fs.readFileSync(ledger, 'utf8').trim().split('\n').map(JSON.parse),
    mock: text => fs.writeFileSync(input, text),
    run: (args, env = {}) => exec(process.execPath, ['--import', pathToFileURL(input).href, cli, ...args], {
      env: { ...process.env, ORGIAST_HOME: home, ORGIAST_JOB: 'test-job', ORDER_ID: '', ORDER_VIA_HOOK: '',
        OPENROUTER_API_KEY: 'test', GROQ_API_KEY: 'test', ...env }, timeout: 15_000,
    }),
  };
}

test('usage origin はジョブ、指示、hook、スクリプト、親、タスク、cwd、セッションの順', () => {
  const env = { ORGIAST_JOB: 'nightly', ORDER_ID: 'order', ORDER_VIA_HOOK: '1', ORGIAST_CALLER: 'caller.mjs',
    ORGIAST_SCHEDULED_TASK: 'task', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'abcdefghijk' };
  const opts = { env, cwd: 'C:\\Users\\osaka-mail-arrival', getParent: () => 'node "C:\\Tools\\parent.mjs"' };
  assert.deepEqual(usageOrigin(opts), { job: 'nightly', order: 'order', via: 'hook', origin: 'nightly', originSource: 'job' });
  delete env.ORGIAST_JOB;
  assert.equal(usageOrigin(opts).origin, 'order');
  delete env.ORDER_ID;
  assert.equal(usageOrigin(opts).origin, 'hook');
  delete env.ORDER_VIA_HOOK;
  assert.equal(usageOrigin({ ...opts, callerScript: 'local.mjs' }).job, 'bg:local');
  assert.equal(usageOrigin(opts).origin, 'caller');
  delete env.ORGIAST_CALLER;
  assert.equal(usageOrigin(opts).origin, 'parent');
  opts.getParent = () => '';
  assert.equal(usageOrigin(opts).origin, 'task');
  delete env.ORGIAST_SCHEDULED_TASK;
  assert.equal(usageOrigin(opts).origin, 'cwd:osaka-mail-arrival');
  assert.equal(usageOrigin({ ...opts, cwd: '' }).origin, 'claude-session:abcdefgh');
  assert.equal(usageOrigin({ ...opts, cwd: '', env: { CLAUDECODE: '1' } }).origin, 'claude-session:unknown');
  const warnings = [];
  assert.deepEqual(usageOrigin({ cwd: '', getParent: () => '', env: {}, warn: line => warnings.push(line) }),
    { job: '', origin: 'unknown', originSource: 'none' });
  assert.equal(warnings.length, 1);
});

test('201回目の分類は CLI で API 未呼び出し、daily_cap と終了75', async t => {
  const f = fixture(t);
  for (let i = 0; i < 200; i++) assert.equal(takeDailySlot({ home: f.home, category: 'classification', job: 'test-job' }).ok, true);
  f.mock("globalThis.fetch = async () => { console.error('UNEXPECTED_FETCH'); throw new Error('unexpected'); };");
  await assert.rejects(f.run(['--category', 'classification', '--provider', 'groq', '--no-fallback', 'test']), error => {
    assert.equal(error.code, 75);
    assert.match(error.stderr, /daily-cap.*test-job.*200\/200/);
    assert.doesNotMatch(error.stderr, /UNEXPECTED_FETCH/);
    return true;
  });
  assert.deepEqual(f.rows().map(({ status, job, cap, used }) => ({ status, job, cap, used })),
    [{ status: 'daily_cap', job: 'test-job', cap: 200, used: 200 }]);
});

test('通知は日・カテゴリ・ジョブごとに1度、JST 0時に再開する', async t => {
  const f = fixture(t);
  const now = Date.parse('2026-12-13T14:59:59Z');
  const meta = { job: 'job', origin: 'job', originSource: 'job' };
  const data = { home: f.home, category: 'health_probe', job: meta.job, now };
  for (let i = 0; i < 200; i++) takeDailySlot(data);
  const notices = [];
  for (let i = 0; i < 2; i++) await assert.rejects(enforceDailyCap({
    ...data, meta, ledger: f.ledger, notify: async (_, notice) => notices.push(notice),
  }), { exitCode: 75 });
  assert.equal(notices.length, 1);
  assert.equal(notices[0].kind, 'info');
  assert.equal(f.rows().length, 2);
  assert.equal(takeDailySlot({ ...data, job: 'other-job' }).used, 1);
  assert.equal(takeDailySlot({ ...data, now: now + 1000 }).used, 1);
});

test('--batch-file は3件を1回のAPI呼び出しにまとめ、欠落IDを再試行しない', async t => {
  const f = fixture(t);
  const file = path.join(f.home, 'batch.jsonl');
  const rows = [{ id: 'a', text: 'alpha' }, { id: 'b', text: 'beta' }, { id: 'c', text: 'gamma' }];
  fs.writeFileSync(file, rows.map(JSON.stringify).join('\n'));
  f.mock(`globalThis.fetch = async (_, options) => {
    console.error('MOCK_FETCH');
    const prompt = JSON.parse(options.body).messages.at(-1).content;
    const items = JSON.parse(prompt.slice(prompt.indexOf('\\n') + 1));
    const content = JSON.stringify(items.slice(0, 2).map(x => ({ id: x.id, result: x.text.toUpperCase() })));
    return Response.json({ choices: [{ message: { content } }] });
  };`);
  await assert.rejects(f.run(['--category', 'classification', '--provider', 'groq', '--no-fallback', '--batch-file', file]), error => {
    assert.equal(error.code, 1);
    assert.equal(error.stderr.match(/MOCK_FETCH/g)?.length, 1);
    assert.deepEqual(error.stdout.trim().split('\n').map(JSON.parse),
      [{ id: 'a', result: 'ALPHA' }, { id: 'b', result: 'BETA' }, { id: 'c', error: 'missing_or_invalid_result' }]);
    return true;
  });
  assert.equal(f.rows().length, 1);
  assert.equal(f.rows()[0].items, 3);
  assert.equal(f.rows()[0].status, 'ok');
  const day = JSON.parse(fs.readFileSync(path.join(f.dir, 'llm-daily-cap.json')));
  assert.equal(Object.values(day.counts)[0].used, 1);
});

test('停止済みモデルは明示指定でも外れ、同じモデルの成功 probe で復帰する', async t => {
  const f = fixture(t);
  const model = 'baidu/ernie-5.5-flash-preview:free';
  const args = ['--provider', 'openrouter', '--model', model, '--no-fallback'];
  f.mock("globalThis.fetch = async () => { console.error('MOCK_FETCH'); return Response.json({ choices: [{ message: { content: 'PONG' } }] }); };");
  await assert.rejects(f.run([...args, '--category', 'classification', 'test']), error => {
    assert.match(error.stderr, /suspended/);
    assert.doesNotMatch(error.stderr, /MOCK_FETCH/);
    return true;
  });
  const probe = await f.run([...args, '--category', 'health_probe', 'Reply with exactly: PONG']);
  assert.equal(probe.stdout.trim(), 'PONG');
  assert.match(probe.stderr, /MOCK_FETCH/);
  const active = await f.run([...args, '--category', 'classification', 'test']);
  assert.match(active.stderr, /MOCK_FETCH/);
  assert.deepEqual(f.rows().map(({ category }) => category), ['health_probe', 'classification']);
});

test('10件連続の失敗、認証系5件、停止解除とGroq TPDの復帰時刻', t => {
  const f = fixture(t);
  const model = { provider: 'openrouter', model: 'test-model' };
  for (const status of Array(9).fill('http_503')) noteModelOutcome(f.dir, model, { status, stopAfter: 11 });
  assert.equal(modelLaneBlock(f.dir, model), '');
  noteModelOutcome(f.dir, model, { status: 'ok' });
  for (const status of Array(10).fill('http_503')) noteModelOutcome(f.dir, model, { status, stopAfter: 11 });
  assert.equal(modelLaneBlock(f.dir, model), 'suspended');
  const now = Date.now();
  assert.equal(claimModelProbe(f.dir, model, now), true);
  assert.equal(claimModelProbe(f.dir, model, now + 59 * 60_000), false);
  assert.equal(claimModelProbe(f.dir, model, now + 60 * 60_000), true);
  noteModelOutcome(f.dir, model, { status: 'ok' });
  assert.equal(modelLaneBlock(f.dir, model), 'suspended');
  noteModelOutcome(f.dir, model, { status: 'ok', probe: true });
  assert.equal(modelLaneBlock(f.dir, model), '');
  for (const status of Array(5).fill('http_401')) noteModelOutcome(f.dir, model, { status });
  assert.equal(modelLaneBlock(f.dir, model), 'suspended');
  const groq = { provider: 'groq', model: 'openai/gpt-oss-120b' };
  noteModelOutcome(f.dir, groq, { status: 'http_429', reason: 'tokens per day (TPD). Please try again in 2h3m4.5s.', now });
  const reset = now + 7384500;
  assert.equal(modelLaneBlock(f.dir, groq, reset - 1), 'quota_wait');
  assert.equal(modelLaneBlock(f.dir, groq, reset), '');
});

test('ふわの一致する結果を使い、期限切れはDeepSeekへ一度だけ送る', async t => {
  const f = fixture(t);
  const job = 'bg:mail-task-digest';
  const category = 'extraction';
  const received = { home: f.home, category, job, prompt: 'received' };
  const request = enqueueFuwa(received);
  fs.writeFileSync(request.results, [
    { id: 'other', result: 'other' }, { id: request.id, result: { answer: 'ふわ' } },
  ].map(JSON.stringify).join('\n'));
  assert.equal(await waitForFuwa(received), '{"answer":"ふわ"}');
  enqueueFuwa({ ...received, prompt: 'expired', now: Date.now() - 1000, deadlineMs: 10 });
  f.mock(`globalThis.fetch = async (_, { body }) => {
    console.error('MOCK_FETCH ' + JSON.parse(body).model);
    return Response.json({ choices: [{ message: { content: 'fallback' } }] });
  };`);
  const args = ['--category', 'extraction'];
  const yes = await f.run([...args, 'received'], { ORGIAST_JOB: job });
  assert.equal(yes.stdout.trim(), '{"answer":"ふわ"}');
  assert.doesNotMatch(yes.stderr, /MOCK_FETCH/);
  const timeout = await f.run([...args, 'expired'], { ORGIAST_JOB: job });
  assert.equal(timeout.stdout.trim(), 'fallback');
  assert.equal(timeout.stderr.match(/MOCK_FETCH deepseek\/deepseek-v4-flash/g)?.length, 1);
  assert.deepEqual(f.rows().map(({ provider, lane }) => [provider, lane]), [['fuwa', 'fuwa'], ['openrouter', 'fuwa-fallback']]);
});

test('summarize は同じジョブの201回目だけを止め、台帳に1行記録する', async t => {
  const f = fixture(t);
  const job = 'bg:rules-generalize';
  const call = job => enforceDailyCap({
    home: f.home, ledger: f.ledger, category: 'summarize', meta: { job },
    now: Date.parse('2026-12-26T09:00:00+09:00'), notify: () => {},
  });
  for (let i = 0; i < 200; i++) await call(job);
  await assert.rejects(call(job), { exitCode: 75 });
  await call('bg:other');
  assert.deepEqual(f.rows().map(({ status, category, job, capScope, cap, used }) =>
    ({ status, category, job, capScope, cap, used })), [
    { status: 'daily_cap', category: 'summarize', job, capScope: 'job', cap: 200, used: 200 },
  ]);
});
