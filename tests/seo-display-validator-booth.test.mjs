import test from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '../tools/seo-display-validator.mjs';

const registryFile = new URL('../tools/mistake-registry/registry.json', import.meta.url);
const boothFile = new URL('../apps/booth-lead/index.html', import.meta.url);

test('booth page runs all SEO-001..006 and UI-001..004 checks', async () => {
  const result = await validate({ file: boothFile, registryFile });
  assert.equal(result.details.length, 10);
  assert.deepEqual(result.details.map(item => item.id), ['SEO-001','SEO-002','SEO-003','SEO-004','SEO-005','SEO-006','UI-001','UI-002','UI-003','UI-004']);
  assert.equal(result.details.find(item => item.id === 'SEO-001').pass, false);
  assert.equal(result.summary.passed, 9);
});
