import test from 'node:test';
import assert from 'node:assert/strict';
import { chainForCategory, callWithFallback, FALLBACK_CHAIN, preferredForCategory } from './llm-fallback.mjs';
import { categoryConfig } from './llm-category.mjs';

const withGrok = [...FALLBACK_CHAIN, { provider: 'grok', model: 'grok-3' }];
const fuwa = ['digest', 'jp_reply_draft'];
test('every fuwa category excludes metered candidates, including gateway aliases and explicit starts', async () => {
  for (const category of [...fuwa, 'jp_reply']) {
    assert.deepEqual(chainForCategory(category).map(x => x.provider), ['groq', 'glm', 'cerebras', 'genspark', 'codex']);
    assert.equal(preferredForCategory(category).provider, 'groq');
    for (const provider of categoryConfig.meteredProviders) {
      const called = [];
      await assert.rejects(callWithFallback({ category, start: { provider }, persistState: false,
        payloadFor(candidate) { called.push(candidate.provider); return { url: 'https://test.invalid', init: {} }; },
        fetchImpl: async () => new Response('unavailable', { status: 400 }), sleepImpl: async () => {},
      }), error => error.exitCode === 75);
      assert.deepEqual(called, ['groq', 'glm', 'cerebras', 'genspark']);
    }
  }
});

test('explicit non-X task categories exclude native and gateway grok', async () => {
  for (const category of ['health_probe', 'classification', 'web_research', ...fuwa]) {
    assert.ok(!chainForCategory(category, withGrok).some(x => x.provider === 'grok'));
    let calls = 0;
    await assert.rejects(callWithFallback({ category, start: { provider: 'openrouter', model: 'x-ai/grok-4.6' }, chain: [], persistState: false,
      payloadFor() { calls++; return {}; }, fetchImpl() { throw new Error('must not fetch'); } }));
    assert.equal(calls, 0);
  }
  for (const category of ['x_research', 'x_fetch', 'x_post', 'x_trend']) {
    assert.ok(chainForCategory(category, withGrok).some(x => x.provider === 'grok'));
    assert.equal(preferredForCategory(category).provider, 'grok');
    const result = await callWithFallback({ category, start: { provider: 'grok' }, chain: [], persistState: false,
      payloadFor: () => ({ url: 'https://test.invalid', init: {} }), fetchImpl: async () => new Response('{}') });
    assert.equal(result.candidate.provider, 'grok');
  }
  assert.deepEqual(withGrok, [...FALLBACK_CHAIN, { provider: 'grok', model: 'grok-3' }], 'filter must not mutate the supplied chain');
  assert.ok(chainForCategory('classification').some(x => x.provider === 'openrouter'));
});

test('general category (batch-run default) never reaches grok', () => {
  assert.ok(!chainForCategory('general', withGrok).some(x => x.provider === 'grok' || /^x-ai\/grok/i.test(x.model || '')));
  assert.ok(chainForCategory('x_research', withGrok).some(x => x.provider === 'grok'));
});

test('provider evaluation with empty category can call native and gateway grok', async () => {
  for (const category of ['']) {
    assert.ok(chainForCategory(category, withGrok).some(x => x.provider === 'grok'));
    for (const start of [{ provider: 'grok', model: 'grok-3' }, { provider: 'openrouter', model: 'x-ai/grok-4.6' }]) {
      let calls = 0;
      const result = await callWithFallback({ category, start, chain: [], persistState: false,
        payloadFor: () => ({ url: 'https://test.invalid', init: {} }),
        fetchImpl: async () => { calls++; return new Response('{}'); } });
      assert.equal(calls, 1);
      assert.equal(result.candidate.provider, start.provider);
      assert.equal(result.candidate.model, start.model);
    }
  }
});

test('Groq 429 exhaustion moves digest to a subscription provider and never OpenRouter', async () => {
  const calls = [];
  const result = await callWithFallback({ category: 'digest', start: FALLBACK_CHAIN[0], persistState: false, sleepImpl: async () => {},
    payloadFor: candidate => ({ url: `https://${candidate.provider}.invalid`, init: {} }),
    fetchImpl: async url => { const provider = new URL(url).hostname.split('.')[0]; calls.push(provider); return provider === 'groq' ? new Response('rate limited', { status: 429 }) : new Response('{}'); },
  });
  assert.equal(result.candidate.provider, 'glm');
  assert.deepEqual(calls, ['groq', 'groq', 'groq', 'glm']);
});

test('summarize and extraction allow explicit OpenRouter and exclude Codex', async () => {
  for (const category of ['summarize', 'extraction']) {
    assert.ok(chainForCategory(category).some(c => c.provider === 'openrouter'));
    assert.ok(!chainForCategory(category).some(c => c.provider === 'codex'));
    const result = await callWithFallback({ category, start: { provider: 'openrouter', model: 'openai/gpt-oss-120b' }, chain: [], persistState: false,
      payloadFor: () => ({ url: 'https://test.invalid', init: {} }), fetchImpl: async () => new Response('{}') });
    assert.equal(result.candidate.provider, 'openrouter');
  }
});
