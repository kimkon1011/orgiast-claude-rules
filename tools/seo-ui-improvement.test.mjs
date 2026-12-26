import assert from 'node:assert/strict';
import test from 'node:test';

import { applyImprovement, validateImprovement } from './seo-ui-improvement.mjs';

const HTML = `<!doctype html>
<html><head><meta name="description" content="Old description"></head>
<body><h1 id="hero-title">Old title</h1><a id="hero-cta" href="/contact">Contact</a></body></html>`;

test('applies one text improvement to an existing DOM id', () => {
  const proposal = { changes: [{ type: 'text', targetId: 'hero-title', value: '展示会ブース制作を成功へ' }] };

  const result = applyImprovement(HTML, proposal);

  assert.match(result, /<h1 id="hero-title">展示会ブース制作を成功へ<\/h1>/);
  assert.match(result, /<a id="hero-cta" href="\/contact">Contact<\/a>/);
});

test('applies one meta description improvement without changing structure', () => {
  const proposal = { changes: [{ type: 'meta-description', value: '展示会ブース制作の企画から施工まで対応します。' }] };

  const result = applyImprovement(HTML, proposal);

  assert.match(result, /<meta name="description" content="展示会ブース制作の企画から施工まで対応します。">/);
});

test('rejects proposals containing more than one change', () => {
  const proposal = {
    changes: [
      { type: 'text', targetId: 'hero-title', value: 'New title' },
      { type: 'text', targetId: 'hero-cta', value: '相談する' },
    ],
  };

  assert.throws(() => validateImprovement(HTML, proposal), /exactly one change/i);
});

test('rejects a text change that references a missing DOM id', () => {
  const proposal = { changes: [{ type: 'text', targetId: 'missing', value: 'New title' }] };

  assert.throws(() => validateImprovement(HTML, proposal), /DOM id "missing" does not exist/);
});

test('rejects markup and unsupported mutation types', () => {
  assert.throws(
    () => validateImprovement(HTML, { changes: [{ type: 'text', targetId: 'hero-title', value: '<script>alert(1)</script>' }] }),
    /plain text/i,
  );
  assert.throws(
    () => validateImprovement(HTML, { changes: [{ type: 'script', value: 'alert(1)' }] }),
    /unsupported change type/i,
  );
});

