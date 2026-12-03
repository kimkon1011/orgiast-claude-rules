import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runPipeline, validateInput } from './x0099-agent-seo-pipeline.mjs';

const base = {
  seedKeyword: '展示会ブース 制作',
  measuredAt: '2026-12-04',
  source: 'manual-serp',
  differentiation: '施工条件と納期を実績写真ごとに明示する',
  serp: [
    { rank: 1, url: 'https://example.com/a', title: 'A', headings: ['費用', '選び方'], wordCount: 2000, intent: '比較' },
    { rank: 2, url: 'https://example.com/b', title: 'B', headings: ['費用', '事例'], wordCount: 3000, intent: '比較' },
  ],
  internalEvidence: [{ id: 'case-1', type: 'photo', verified: true }],
  gsc: [{ query: '展示会ブース 制作', page: '/service' }],
};

describe('X-0099 agent SEO pipeline', () => {
  it('調査段は差別化未決でも実行でき、下書きゲートを返す', () => {
    const result = runPipeline({ ...base, differentiation: '' }, 'research');
    assert.match(result.gate, /差別化/);
    assert.equal(result.research.averageWordCount, 2500);
    assert.deepEqual(result.research.commonHeadings, [{ heading: '費用', count: 2 }]);
  });

  it('ブリーフ段は差別化未決を拒否する', () => {
    assert.throws(() => runPipeline({ ...base, differentiation: '' }), /人が1行/);
  });

  it('図QAと本文QAを分離し、公開を自動許可しない', () => {
    const result = runPipeline(base);
    assert.ok(result.publication.visualQa.length >= 3);
    assert.ok(result.publication.bodyQa.length >= 3);
    assert.equal(result.publication.publishAuthorized, false);
    assert.equal(result.brief.differentiation, base.differentiation);
  });

  it('手動SERPの必須項目欠落を拒否する', () => {
    const errors = validateInput({ ...base, serp: [{ rank: 1 }] });
    assert.ok(errors.some((error) => error.includes('url')));
    assert.ok(errors.some((error) => error.includes('wordCount')));
  });
});
