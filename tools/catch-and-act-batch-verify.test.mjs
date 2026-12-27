import test from 'node:test';
import assert from 'node:assert/strict';
import { selectSample, compareResults } from './catch-and-act-batch-verify.mjs';

const item = (kind, ts, method = 'glm', deadline = null) => ({ message: { ts, automated: false }, classification: { kind, method, deadline } });

test('selectSample balances kinds then fills shortages with newest remaining items', () => {
  const items = {}, base = Date.parse('2026-12-01T00:00:00Z');
  for (let i = 0; i < 8; i++) items[`request-${i}`] = item('request', new Date(base + i * 1000).toISOString());
  for (let i = 0; i < 3; i++) items[`none-${i}`] = item('none', new Date(base + (20 + i) * 1000).toISOString());
  items.automated = { ...item('none', new Date(base + 99999).toISOString()), message: { ts: new Date(base + 99999).toISOString(), automated: true } };
  const selected = selectSample(items, 10);
  assert.equal(selected.length, 10); assert.equal(selected.filter(x => x.classification.kind === 'none').length, 3);
  assert.equal(selected.filter(x => x.classification.kind === 'request').length, 7);
});

test('compareResults excludes null and compares deadlines within one hour', () => {
  const sample = [item('request', '2026-12-01T00:00:00Z', 'glm', '2026-12-02T10:00:00+09:00'), item('none', '2026-12-01T00:00:01Z')];
  const result = compareResults(sample, [{ kind: 'request', deadline: '2026-12-02T11:00:00+09:00', method: 'deepseek' }, null]);
  assert.equal(result.compared, 1); assert.equal(result.nullCount, 1); assert.equal(result.kindMatchRate, 1); assert.equal(result.deadlineMatchRate, 1);
  assert.deepEqual(result.confusion, { 'request->request': 1 }); assert.deepEqual(result.providers, { deepseek: 1 });
});
