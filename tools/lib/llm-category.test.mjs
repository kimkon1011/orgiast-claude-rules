import test from 'node:test';
import assert from 'node:assert/strict';
import {
  laneFor, normalizeCategory, providerAllowed, resolveCategory,
} from './llm-category.mjs';

test('normalizeCategory は小文字化・trim・alias 解決を行う', () => {
  assert.equal(normalizeCategory(' JP_REPLY '), 'jp_reply_draft');
  assert.equal(normalizeCategory('CODE'), 'code_routine');
  assert.equal(normalizeCategory(' transcript '), 'extraction');
  assert.equal(normalizeCategory(''), '');
});

test('resolveCategory は flag, env, job/caller, script の順で解決する', () => {
  assert.deepEqual(resolveCategory({ explicit: 'code', env: 'digest', job: 'fleet-mail' }), { category: 'code_routine', source: 'flag' });
  assert.deepEqual(resolveCategory({ env: 'digest', job: 'fleet-mail' }), { category: 'digest', source: 'env' });
  assert.deepEqual(resolveCategory({ job: 'fleet-mail' }), { category: 'jp_reply_draft', source: 'job' });
  assert.deepEqual(resolveCategory({ caller: 'line-digest' }), { category: 'digest', source: 'job' });
  assert.deepEqual(resolveCategory({ script: 'C:\\repo\\tools\\patrol.mjs' }), { category: 'classification', source: 'script' });
  assert.deepEqual(resolveCategory({}), { category: '', source: 'none' });
});

test('providerAllowed は grok を X カテゴリだけに許可する', () => {
  const restrictions = { grok: { allowedCategories: ['x_post', 'x_reply', 'x_research', 'x_related'] } };
  assert.equal(providerAllowed({ provider: 'grok', category: 'x_research', restrictions }), true);
  assert.equal(providerAllowed({ provider: 'grok', category: 'digest', restrictions }), false);
  assert.equal(providerAllowed({ provider: 'grok', category: '', restrictions }), false);
  assert.equal(providerAllowed({ provider: 'groq', category: '', restrictions }), true);
});

test('laneFor は正規化後のカテゴリの lane を返す', () => {
  const routing = { categories: { jp_reply_draft: { lane: 'fuwa' } } };
  assert.equal(laneFor(' JP_REPLY ', routing), 'fuwa');
  assert.equal(laneFor('unknown', routing), '');
});
