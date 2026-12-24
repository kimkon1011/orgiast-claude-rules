import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(toolsDir, '..');
const configPath = path.join(root, 'config', 'x0137-gemini-helium-thinking-levels.json');
const docPath = path.join(root, 'docs', 'ai-news', '20261221-x0137-gemini-helium-thinking-levels.md');
const configText = fs.readFileSync(configPath, 'utf8');
const config = JSON.parse(configText);
const doc = fs.readFileSync(docPath, 'utf8');

test('Helium exposes all documented Antigravity selector levels and CLI mappings', () => {
  assert.deepEqual(config.selectorLevels, ['Low', 'Medium', 'High', 'Extra']);
  assert.deepEqual(config.cliEffort, {
    Low: 'low',
    Medium: 'medium',
    High: 'high',
    Extra: 'xhigh'
  });
});

test('booth concept drafts and estimate outlines use Medium', () => {
  assert.equal(config.routes.booth_concept_draft.effort, 'medium');
  assert.equal(config.routes.estimate_outline.effort, 'medium');
});

test('Extra High is restricted to complex layout review with explicit gates', () => {
  const xhighRoutes = Object.entries(config.routes).filter(([, route]) => route.effort === 'xhigh');
  assert.deepEqual(xhighRoutes.map(([name]) => name), ['complex_layout_review']);
  assert.ok(config.routes.complex_layout_review.requires.length >= 3);
  assert.ok(config.routes.complex_layout_review.requires.includes('baseline-output-saved-for-comparison'));
});

test('pilot config cannot silently enable automatic routing', () => {
  assert.equal(config.status, 'manual-pilot');
  for (const route of Object.values(config.routes)) assert.equal(route.automatic, false);
  assert.equal(config.measurement.claimsAreTargets, false);
});

test('proposal cites primary Google sources and labels unmeasured claims', () => {
  assert.ok(config.sources.length >= 3);
  assert.ok(config.sources.every((source) => new URL(source).hostname.endsWith('google')));
  assert.match(doc, /オージャスト実測前/);
  assert.match(doc, /効果の数値を採用条件にせず/);
  assert.match(doc, /同一X番号の別提案/);
});

test('new setting adds no prohibited provider or fallback', () => {
  assert.doesNotMatch(configText, /anthropic|api\.anthropic\.com|claude-/i);
  assert.doesNotMatch(configText, /fallback/i);
});
