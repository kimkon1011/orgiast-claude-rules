import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { categoryCandidates, autoStopConfig, excludedProviders } from './cheap-ai-routing.mjs';
import { chainForCategory } from '../llm-fallback.mjs';

test('classification は glm と、直接または経由先で停止中のモデルを除く', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'routing-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'));
  const candidates = categoryCandidates('classification', { home });
  assert.deepEqual(candidates.map(c => c.provider), ['deepseek', 'groq']);
  assert.deepEqual(excludedProviders('classification'), ['glm']);
  assert.ok(!chainForCategory('classification').some(c => c.provider === 'glm'));
  const cfg = { categories: { classification: { candidates: [{ provider: 'glm', model: 'glm-5.3' }, ...candidates], excludeProviders: ['glm'] } } };
  assert.deepEqual(categoryCandidates('classification', { home, cfg }), candidates);
  for (const provider of ['deepseek', 'openrouter']) {
    fs.writeFileSync(path.join(home, '.claude', 'lane-suspend.json'), JSON.stringify({
      [provider + '/' + candidates[0].model]: { status: 'quota_wait', until: Date.now() + 60000 },
    }));
    assert.deepEqual(categoryCandidates('classification', { home, cfg }), [candidates[1]]);
  }
  assert.deepEqual(autoStopConfig('other'), { consecutiveFailures: 5, defaultHours: 6 });
});

test('health: false は quota_wait 中の groq を残し、除外設定は維持する', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'routing-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'));
  const groq = { provider: 'groq', model: 'test-model' };
  const cfg = { categories: { classification: {
    candidates: [{ provider: 'glm', model: 'glm-5.3' }, groq],
    excludeProviders: ['glm'],
  } } };
  fs.writeFileSync(path.join(home, '.claude', 'lane-suspend.json'), JSON.stringify({
    [`groq/${groq.model}`]: { status: 'quota_wait', until: Date.now() + 60000 },
  }));
  assert.deepEqual(categoryCandidates('classification', { home, cfg }), []);
  assert.deepEqual(categoryCandidates('classification', { home, cfg, health: false }), [groq]);
});
