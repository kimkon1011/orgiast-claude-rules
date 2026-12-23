#!/usr/bin/env node
/**
 * tools/ai-geo-eight-steps.test.mjs
 * tests for ai-geo-eight-steps (no network calls)
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { STEPS, generateReport, analyzeCompetitiveShare, checkConfig, parseArgs, getStepStatus } from './ai-geo-eight-steps.mjs';

describe('STEPS', () => {
  it('8ステップが定義されている', () => {
    assert.equal(STEPS.length, 8);
  });

  it('各ステップに id, title, description, tool がある', () => {
    for (const s of STEPS) {
      assert.ok(s.id >= 1 && s.id <= 8);
      assert.ok(typeof s.title === 'string' && s.title.length > 0);
      assert.ok(typeof s.description === 'string' && s.description.length > 0);
      assert.ok(typeof s.tool === 'string');
    }
  });

  it('IDが1から8まで連続している', () => {
    const ids = STEPS.map(s => s.id).sort();
    assert.deepEqual(ids, [1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('各ステップのタイトルが一意', () => {
    const titles = STEPS.map(s => s.title);
    assert.equal(new Set(titles).size, titles.length);
  });
});

describe('getStepStatus', () => {
  it('ステップ2は ready を返す（gsc-ai-search.mjs が存在）', () => {
    const status = getStepStatus(2, {});
    assert.equal(status, 'ready');
  });

  it('ステップ1は manual を返す', () => {
    const status = getStepStatus(1, {});
    assert.equal(status, 'manual');
  });

  it('ステップ3は ready を返す', () => {
    const status = getStepStatus(3, {});
    assert.equal(status, 'ready');
  });

  it('ステップ8は partial を返す', () => {
    const status = getStepStatus(8, {});
    assert.equal(status, 'partial');
  });
});

describe('generateReport', () => {
  it('空オプションでもレポートが生成できる', () => {
    const report = generateReport({});
    assert.ok(report.includes('GEO/AI検索最適化 8ステップ レポート'));
    assert.ok(report.includes('ステップ1'));
    assert.ok(report.includes('ステップ8'));
    assert.ok(report.includes('サマリー'));
  });

  it('クエリ指定がレポートに含まれる', () => {
    const report = generateReport({ query: '展示会ブース 制作' });
    assert.ok(report.includes('展示会ブース 制作'));
  });

  it('サイト指定がレポートに含まれる', () => {
    const report = generateReport({ site: 'https://orgiast.jp' });
    assert.ok(report.includes('https://orgiast.jp'));
  });

  it('進捗率が計算されている', () => {
    const report = generateReport({});
    assert.ok(report.includes('%'));
  });
});

describe('analyzeCompetitiveShare', () => {
  it('分析結果が正しい構造を持つ', async () => {
    const result = await analyzeCompetitiveShare('展示会ブース 制作');
    assert.ok(result.query);
    assert.ok(result.timestamp);
    assert.ok(Array.isArray(result.steps));
    assert.ok(result.steps.length > 0);
    assert.ok(result.estimatedMetrics);
    assert.ok(Array.isArray(result.recommendation));
    assert.ok(result.recommendation.length > 0);
  });

  it('クエリが反映される', async () => {
    const query = 'イベントブース デザイン 大阪';
    const result = await analyzeCompetitiveShare(query);
    assert.equal(result.query, query);
  });
});

describe('checkConfig', () => {
  it('設定チェック結果が配列で返る', () => {
    const results = checkConfig();
    assert.equal(results.length, 8);
  });

  it('各チェックに step, title, status, details がある', () => {
    const results = checkConfig();
    for (const r of results) {
      assert.ok(typeof r.step === 'number');
      assert.ok(typeof r.title === 'string');
      assert.ok(typeof r.status === 'string');
      assert.ok(Array.isArray(r.details));
    }
  });
});

describe('parseArgs', () => {
  it('--help をパースする', () => {
    const args = parseArgs(['node', 'test.mjs', '--help']);
    assert.equal(args.help, true);
  });

  it('--step 2 をパースする', () => {
    const args = parseArgs(['node', 'test.mjs', '--step', '2']);
    assert.equal(args.step, '2');
  });

  it('--query をパースする', () => {
    const args = parseArgs(['node', 'test.mjs', '--query', '展示会 ブース']);
    assert.equal(args.query, '展示会 ブース');
  });

  it('--all をパースする', () => {
    const args = parseArgs(['node', 'test.mjs', '--all']);
    assert.equal(args.all, true);
  });

  it('--report をパースする', () => {
    const args = parseArgs(['node', 'test.mjs', '--report']);
    assert.equal(args.report, true);
  });

  it('--check-config をパースする', () => {
    const args = parseArgs(['node', 'test.mjs', '--check-config']);
    assert.equal(args.checkConfig, true);
  });

  it('--output をパースする', () => {
    const args = parseArgs(['node', 'test.mjs', '--output', 'report.md']);
    assert.equal(args.output, 'report.md');
  });

  it('複数オプションを同時にパースする', () => {
    const args = parseArgs(['node', 'test.mjs', '--step', '3', '--query', '展示会', '--json']);
    assert.equal(args.step, '3');
    assert.equal(args.query, '展示会');
    assert.equal(args.json, true);
  });
});