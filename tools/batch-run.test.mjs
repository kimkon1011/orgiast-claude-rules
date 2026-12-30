import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { batchDeadline } from './lib/batch-deadline.mjs';

test('batch deadline defaults to local 06:30 and accepts override', () => {
  const now = new Date(2026, 8, 10, 3, 0);
  assert.equal(batchDeadline(now, '06:30').getHours(), 6);
  assert.equal(batchDeadline(now, '05:45').getMinutes(), 45);
  assert.throws(() => batchDeadline(now, '25:00'), /invalid/);
});

test('生存中のbatch-run lockがあれば処理せず exit 3 でスキップ', () => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'batch-lock-'));
  const dir=path.join(home,'.claude','locks'); fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'batch-run.lock'),JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()}));
  const queueDir=path.join(home,'.claude','batch-queue'); fs.mkdirSync(queueDir,{recursive:true});
  fs.writeFileSync(path.join(queueDir,'pending.jsonl'),'{"id":"pending-1"}\n');
  const result=spawnSync(process.execPath,['tools/batch-run.mjs','--dry'],{encoding:'utf8',timeout:5000,env:{...process.env,USERPROFILE:home,ORGIAST_LOCK_HOME:home,ORGIAST_HOME:home}});
  assert.equal(result.status,3); assert.match(result.stderr,/\[batch-run\] already running pid=/); assert.match(result.stderr,/pending 1件/); assert.ifError(result.error);
  fs.rmSync(home,{recursive:true,force:true});
});

for (const provider of ['gemini', 'anthropic']) test(`${provider} digest batch jobs use only non-metered fallback and stay pending on failure`, t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'batch-category-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude', 'batch-queue'); fs.mkdirSync(dir, { recursive: true });
  const pending = path.join(dir, 'pending.jsonl');
  const job = { id: 'digest-job', provider, category: 'digest', prompt: 'Summarize the supplied data' };
  const mock = path.join(home, 'mock.mjs');
  const requests = path.join(home, 'requests.jsonl');
  fs.writeFileSync(mock, `import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module'; cp.spawn = () => { throw new Error('fixture codex unavailable'); }; syncBuiltinESMExports(); import fs from 'node:fs'; globalThis.fetch = async url => { fs.appendFileSync(${JSON.stringify(requests)}, JSON.stringify(new URL(url).hostname) + '\\n'); return process.env.FIXTURE_OK === '1' ? new Response(JSON.stringify({ choices: [{ message: { content: 'summary' } }], usage: { prompt_tokens: 4, completion_tokens: 2 } })) : new Response('no', { status: 400 }); };`);
  const env = { ...process.env, USERPROFILE: home, ORGIAST_HOME: home, ORGIAST_LOCK_HOME: home, ORGIAST_BATCH_DEADLINE: '23:59', GROQ_API_KEY: 'fixture', ZAI_API_KEY: '', CEREBRAS_API_KEY: '', GSK_PROXY_KEY: '', GEMINI_API_KEY: 'fixture', OPENROUTER_API_KEY: 'fixture' };
  // All requests are intercepted, including a mistaken native Gemini batch submission.
  fs.writeFileSync(pending, JSON.stringify(job) + '\n');
  const failed = spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, 'tools/batch-run.mjs', '--force'], { encoding: 'utf8', timeout: 20000, env });
  assert.equal(failed.status, 0, failed.stderr);
  assert.equal(JSON.parse(fs.readFileSync(pending, 'utf8')).id, job.id);
  assert.deepEqual(fs.readFileSync(requests, 'utf8').trim().split('\n').map(JSON.parse), ['api.groq.com']);
  fs.writeFileSync(requests, '');
  const success = spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, 'tools/batch-run.mjs', '--force'], { encoding: 'utf8', timeout: 20000, env: { ...env, FIXTURE_OK: '1' } });
  assert.equal(success.status, 0, success.stderr);
  assert.equal(fs.readFileSync(pending, 'utf8'), '');
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(rows.length >= 2); assert.ok(rows.every(row => row.category === 'digest' && row.caller === 'batch-run' && ['groq', 'codex'].includes(row.provider)));
});

test('uncategorized batch job records general and permits OpenRouter', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'batch-general-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude', 'batch-queue'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'pending.jsonl'), JSON.stringify({ id: 'general-job', provider: 'openrouter', prompt: 'test' }) + '\n');
  const mock = path.join(home, 'mock.mjs');
  fs.writeFileSync(mock, `globalThis.fetch = async url => { if (!String(url).includes('openrouter.ai')) throw new Error('unexpected provider'); return new Response(JSON.stringify({ choices: [{ message: { content: 'done' } }], usage: {} })); };`);
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, 'tools/batch-run.mjs', '--force'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, ORGIAST_HOME: home, USERPROFILE: home, ORGIAST_LOCK_HOME: home, ORGIAST_BATCH_DEADLINE: '23:59', OPENROUTER_API_KEY: 'fixture' } });
  assert.equal(result.status, 0, result.stderr);
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(rows.length); assert.ok(rows.every(r => r.category === 'general' && r.provider === 'openrouter'));
});
