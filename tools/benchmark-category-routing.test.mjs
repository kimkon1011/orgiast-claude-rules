import test from 'node:test';
import assert from 'node:assert/strict';
import { llmArgsForTask as args20 } from './benchmark-20tasks.mjs';
import { llmArgsForTask as argsRouting } from './benchmark-model-routing.mjs';

function assertPinned(args, category, provider) {
  assert.deepEqual(args.slice(args.indexOf('--category'), args.indexOf('--category') + 2), ['--category', category]);
  assert.ok(args.includes('--prefer-provider'));
  assert.deepEqual(args.slice(args.indexOf('--provider'), args.indexOf('--provider') + 2), ['--provider', provider]);
}

test('20-task benchmark passes each evaluated category without changing provider', () => {
  assertPinned(args20('groq', { category: 'extraction', prompt: 'x' }), 'extraction', 'groq');
  assertPinned(args20('groq', { category: 'document', prompt: 'x' }), 'summarize', 'groq');
  assertPinned(args20('groq', { category: 'creative', prompt: 'x' }), 'other', 'groq');
});

test('model-routing benchmark passes each evaluated category without changing provider', () => {
  assertPinned(argsRouting('haiku', { category: 'extraction', prompt: 'x' }), 'extraction', 'claude');
  assertPinned(argsRouting('haiku', { category: 'document', prompt: 'x' }), 'summarize', 'claude');
  assertPinned(argsRouting('haiku', { category: 'creative', prompt: 'x' }), 'other', 'claude');
});
