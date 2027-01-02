import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretTitles } from './booth-perse-title.mjs';

const plans = [{ id: 'a', title: 'Forest Lounge', add: 'A' }, { id: 'b', label: 'Light Gate', add: 'B' }, { id: 'c', label: 'White Gallery', add: 'C' }];
const valid = plans.map((plan, i) => ({ id: plan.id, titleIntent: `Intent ${i}`, structure: `Structure ${i}`, palette: { dominant: [`Colour ${i} #112233`, `Other ${i} #445566`], accent: ['Brand #001122'], tone: ['warm', 'cool', 'light'][i] }, materials: `Material ${i}`, signature: `Signature ${i}` }));
const response = (value) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(Array.isArray(value) ? { plans: value } : value) } }] }));

test('interpretTitles returns validated interpretation for every title in one request', async () => {
  let calls = 0; const result = await interpretTitles({ plans, common: 'brief', key: 'secret', fetchImpl: async () => { calls += 1; return response(valid); } });
  assert.equal(calls, 1); assert.equal(result[0].title, 'Forest Lounge'); assert.equal(result[1].title, 'Light Gate'); assert.equal(result[2].palette.tone, 'light'); assert.ok(result.every((item) => item.interpreter === 'llm'));
});

test('broken or duplicate-tone JSON retries once then falls back to catalog', async () => {
  let calls = 0; const invalid = valid.map((item) => ({ ...item, palette: { ...item.palette, tone: 'warm' } }));
  const result = await interpretTitles({ plans, common: 'brief', key: 'secret', rng: () => 0.5, fetchImpl: async () => { calls += 1; return calls === 1 ? response(invalid) : response({ broken: true }); } });
  assert.equal(calls, 2); assert.ok(result.every((item) => item.interpreter === 'catalog-fallback')); assert.ok(result.every((item) => item.conceptSpec));
});

test('LLM interpretation accepts string-format palette responses and normalizes them', async () => {
  const stringFormatPlans = [
    {
      id: 'a',
      titleIntent: 'Intent A',
      structure: 'Structure A',
      palette: {
        dominant: 'Pure White (#FFFFFF), Off-White (#F5F5F5)',
        accent: 'Deep Navy (#000080), Bright Cyan (#00FFFF)',
        tone: 'Light',
      },
      materials: 'Materials A',
      signature: 'Signature A',
    },
    {
      id: 'b',
      titleIntent: 'Intent B',
      structure: 'Structure B',
      palette: {
        dominant: 'Warm Beige (#F5F5DC); Soft Cream (#FFFDD0)',
        accent: '',
        tone: 'warm and natural',
      },
      materials: 'Materials B',
      signature: 'Signature B',
    },
    {
      id: 'c',
      titleIntent: 'Intent C',
      structure: 'Structure C',
      palette: {
        dominant: [{ name: 'Dark Charcoal', hex: '#333333' }],
        accent: [{ name: 'Silver, brushed', hex: '#C0C0C0' }],
        tone: 'Dark',
      },
      materials: 'Materials C',
      signature: 'Signature C',
    },
  ];

  const result = await interpretTitles({
    plans,
    common: 'brief',
    key: 'secret',
    fetchImpl: async () => response(stringFormatPlans),
  });

  assert.equal(result[0].interpreter, 'llm');
  assert.equal(result[1].interpreter, 'llm');
  assert.equal(result[2].interpreter, 'llm');

  // Check normalized values
  assert.deepStrictEqual(result[0].palette.dominant, ['Pure White (#FFFFFF)', 'Off-White (#F5F5F5)']);
  assert.deepStrictEqual(result[0].palette.accent, ['Deep Navy (#000080)', 'Bright Cyan (#00FFFF)']);
  assert.equal(result[0].palette.tone, 'light');

  assert.deepStrictEqual(result[1].palette.dominant, ['Warm Beige (#F5F5DC)', 'Soft Cream (#FFFDD0)']);
  assert.deepStrictEqual(result[1].palette.accent, []);
  assert.equal(result[1].palette.tone, 'warm');

  assert.deepStrictEqual(result[2].palette.dominant, ['Dark Charcoal (#333333)']);
  assert.deepStrictEqual(result[2].palette.accent, ['Silver, brushed (#C0C0C0)']);
  assert.equal(result[2].palette.tone, 'dark');
});

test('interpretTitles rejects Claude and Anthropic model names before a request', async () => {
  for (const model of ['anthropic/claude-sonnet', 'vendor/Claude-x']) await assert.rejects(() => interpretTitles({ plans, common: '', key: '', model, fetchImpl: async () => { throw new Error('must not call'); } }), /forbidden/);
});
