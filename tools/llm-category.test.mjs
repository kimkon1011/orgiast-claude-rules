import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCategory, parentCommand, scriptName, usageCategory } from './llm-category.mjs';

test('未知の起動元を保持して呼び出し元の既定分類を使う', () => {
  const env = { ORGIAST_CALLER: 'auto-session.mjs' };
  const meta = usageCategory({ env, caller: 'cheap-code.mjs' });
  assert.equal(meta.callerScript, env.ORGIAST_CALLER);
  assert.equal(meta.category, 'code_routine');
  assert.equal(meta.categorySource, 'caller-default');
  const unknown = usageCategory({ env, caller: 'unknown.mjs' });
  assert.equal(unknown.category, '');
  assert.equal(unknown.categorySource, 'none');
});

test('category precedence: flag, env, exact probe, caller default, unknown', () => {
  let parents = 0;
  const base = { defaults: { 'caller.mjs': 'extraction' }, cwd: '/work', getParent: () => { parents++; return 'node /work/caller.mjs --arg'; } };
  for (const [input, category, source] of [
    [{ flag: 'classification', env: { ORGIAST_LLM_CATEGORY: 'digest' }, prompt: 'Reply with exactly: PONG' }, 'classification', 'flag'],
    [{ env: { ORGIAST_LLM_CATEGORY: 'digest' }, prompt: 'Reply with exactly: PONG' }, 'digest', 'env'],
    ...['Reply with exactly: PONG', 'Reply with exactly: ok', 'Reply with OK only'].map(prompt => [{ env: {}, prompt: ` ${prompt}\n` }, 'health_probe', 'probe']),
  ]) {
    const result = resolveCategory({ ...base, ...input });
    assert.equal(result.category, category); assert.equal(result.categorySource, source);
  }
  assert.equal(parents, 0);
  const result = resolveCategory({ ...base, env: {}, prompt: 'Reply with exactly: PONG extra' });
  assert.equal(result.category, 'extraction'); assert.equal(result.categorySource, 'caller-default');
  assert.equal(result.callerScript, 'caller.mjs'); assert.equal(parents, 1);
  const fromEnv = resolveCategory({ ...base, env: { ORGIAST_CALLER: 'C:\\work space\\caller.mjs' } });
  assert.equal(fromEnv.category, 'extraction'); assert.equal(parents, 1);
  const unknown = resolveCategory({ ...base, env: {}, getParent: () => { throw new Error('unavailable'); } });
  assert.equal(unknown.category, ''); assert.equal(unknown.categorySource, 'none'); assert.equal(unknown.cwd, '/work');
});

test('parent lookup has a 1.5 second Windows timeout and fails open', () => {
  let options;
  assert.equal(parentCommand({ platform: 'win32', ppid: 123, exec: (command, args, opts) => {
    assert.equal(command, 'powershell.exe'); assert.match(args.at(-1), /ProcessId = 123/);
    options = opts; throw new Error('ETIMEDOUT');
  } }), '');
  assert.equal(options.timeout, 1500); assert.equal(options.windowsHide, true);
  assert.equal(scriptName('node "C:\\work space\\caller.mjs" --category digest'), 'caller.mjs');
  assert.equal(parentCommand({ platform: 'linux', read: () => 'node\0/work/caller.mjs\0' }), 'node /work/caller.mjs ');
});

test('caller defaults preserve concrete purposes instead of classifying ambiguous work as general', async () => {
  const { categoryConfig } = await import('./llm-category.mjs');
  for (const [caller, category] of Object.entries({
    'batch-run.mjs': 'general', 'x0057-ai-news-pipeline.mjs': 'general',
    'autoreply-llm.mjs': 'jp_reply_draft', 'discord-dm-drafts.mjs': 'jp_reply_draft',
    'benchmark-20tasks.mjs': 'general', 'benchmark-model-routing.mjs': 'general',
    'context-retention-bench.mjs': 'general', 'meet-cue.mjs': 'general',
    'plain-ja.mjs': 'general', 'tetsuko-growth-loop.mjs': 'general',
  })) assert.equal(categoryConfig.callerDefaults[caller], category);
});
