#!/usr/bin/env node
/**
 * tools/llmo-gsc-measure.test.mjs
 * tests for calcLlmoScore, aggregateByDate, aggregateByPage, aggregateByDevice,
 * aggregateByCountry, generateImprovementTips (no network calls)
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calcLlmoScore,
  aggregateByDate,
  aggregateByPage,
  aggregateByDevice,
  aggregateByCountry,
  generateImprovementTips,
  generateMarkdownReport,
} from './llmo-gsc-measure.mjs';

describe('calcLlmoScore', () => {
  it('データ0件ならスコア0', () => {
    const score = calcLlmoScore(0, 0, 0, 50);
    assert.equal(score, 0);
  });

  it('1000表示・CTR5%・40ページなら満点近く', () => {
    const score = calcLlmoScore(1000, 50, 40, 50);
    // 表示回数: 1000/1000*40 = 40, CTR: 5/5*30 = 30, カバレッジ: 40/40*30 = 30
    assert.equal(score, 100);
  });

  it('500表示・CTR2.5%・20ページなら中間スコア', () => {
    const score = calcLlmoScore(500, 12.5, 20, 50);
    // 表示回数: 500/1000*40 = 20, CTR: 2.5/5*30 = 15, カバレッジ: 20/40*30 = 15
    assert.equal(score, 50);
  });

  it('表示回数が満点を超えても100を超えない', () => {
    const score = calcLlmoScore(5000, 250, 50, 50);
    assert.ok(score <= 100);
    assert.ok(score >= 90);
  });
});

describe('aggregateByDate', () => {
  it('空配列は空配列を返す', () => {
    assert.equal(aggregateByDate([]).length, 0);
  });

  it('同じ日付のデータを集約する', () => {
    const rows = [
      { date: '2026-12-01', page: '/a', clicks: 2, impressions: 50 },
      { date: '2026-12-01', page: '/b', clicks: 3, impressions: 30 },
      { date: '2026-12-02', page: '/a', clicks: 1, impressions: 10 },
    ];
    const result = aggregateByDate(rows);
    assert.equal(result.length, 2);
    assert.equal(result[0].date, '2026-12-01');
    assert.equal(result[0].clicks, 5);
    assert.equal(result[0].impressions, 80);
    assert.equal(result[0].pageCount, 2);
    assert.equal(result[1].date, '2026-12-02');
    assert.equal(result[1].clicks, 1);
  });

  it('日付順にソートされる', () => {
    const rows = [
      { date: '2026-12-03', page: '/a', clicks: 1, impressions: 10 },
      { date: '2026-12-01', page: '/b', clicks: 2, impressions: 20 },
      { date: '2026-12-02', page: '/c', clicks: 3, impressions: 30 },
    ];
    const result = aggregateByDate(rows);
    assert.equal(result[0].date, '2026-12-01');
    assert.equal(result[1].date, '2026-12-02');
    assert.equal(result[2].date, '2026-12-03');
  });
});

describe('aggregateByPage', () => {
  it('空配列は空配列を返す', () => {
    assert.equal(aggregateByPage([]).length, 0);
  });

  it('同じページのデータを集約する', () => {
    const rows = [
      { page: '/a', clicks: 2, impressions: 50 },
      { page: '/a', clicks: 3, impressions: 30 },
      { page: '/b', clicks: 1, impressions: 10 },
    ];
    const result = aggregateByPage(rows);
    assert.equal(result.length, 2);
    const pageA = result.find(r => r.page === '/a');
    assert.ok(pageA);
    assert.equal(pageA.clicks, 5);
    assert.equal(pageA.impressions, 80);
  });

  it('表示回数降順にソートされる', () => {
    const rows = [
      { page: '/a', clicks: 1, impressions: 10 },
      { page: '/b', clicks: 2, impressions: 100 },
      { page: '/c', clicks: 3, impressions: 50 },
    ];
    const result = aggregateByPage(rows);
    assert.equal(result[0].page, '/b');
    assert.equal(result[1].page, '/c');
    assert.equal(result[2].page, '/a');
  });

  it('CTRが計算される', () => {
    const rows = [
      { page: '/a', clicks: 5, impressions: 100 },
    ];
    const result = aggregateByPage(rows);
    assert.equal(result[0].ctr, 5);
  });
});

describe('aggregateByDevice', () => {
  it('device プロパティの無い行は無視する', () => {
    const rows = [
      { page: '/a', clicks: 1, impressions: 10, device: 'DESKTOP' },
      { page: '/b', clicks: 2, impressions: 20 }, // no device
      { page: '/c', clicks: 3, impressions: 30, device: 'MOBILE' },
    ];
    const result = aggregateByDevice(rows);
    assert.equal(result.length, 2);
    const desktop = result.find(r => r.device === 'DESKTOP');
    assert.ok(desktop);
    assert.equal(desktop.clicks, 1);
  });

  it('同じデバイスを集約する', () => {
    const rows = [
      { page: '/a', clicks: 1, impressions: 10, device: 'DESKTOP' },
      { page: '/b', clicks: 2, impressions: 20, device: 'DESKTOP' },
      { page: '/c', clicks: 3, impressions: 30, device: 'MOBILE' },
    ];
    const result = aggregateByDevice(rows);
    const desktop = result.find(r => r.device === 'DESKTOP');
    assert.ok(desktop);
    assert.equal(desktop.clicks, 3);
    assert.equal(desktop.impressions, 30);
  });
});

describe('aggregateByCountry', () => {
  it('country プロパティの無い行は無視する', () => {
    const rows = [
      { page: '/a', clicks: 1, impressions: 10, country: 'JAPAN' },
      { page: '/b', clicks: 2, impressions: 20 }, // no country
    ];
    const result = aggregateByCountry(rows);
    assert.equal(result.length, 1);
  });

  it('同じ国を集約する', () => {
    const rows = [
      { page: '/a', clicks: 1, impressions: 10, country: 'JAPAN' },
      { page: '/b', clicks: 2, impressions: 20, country: 'JAPAN' },
      { page: '/c', clicks: 3, impressions: 30, country: 'USA' },
    ];
    const result = aggregateByCountry(rows);
    const japan = result.find(r => r.country === 'JAPAN');
    assert.ok(japan);
    assert.equal(japan.clicks, 3);
    assert.equal(japan.impressions, 30);
  });
});

describe('generateImprovementTips', () => {
  it('CTRが低い場合の提案を生成する', () => {
    const tips = generateImprovementTips(
      [{ page: '/test', clicks: 1, impressions: 100, ctr: 1 }],
      [{ page: '/test', clicks: 1, impressions: 100, ctr: 1 }],
      200,
      '1.5',
    );
    assert.ok(tips.length > 0);
    assert.ok(tips.some(t => t.includes('CTR')));
  });

  it('表示回数が少ない場合の提案を生成する', () => {
    const tips = generateImprovementTips(
      [{ page: '/test', clicks: 0, impressions: 50, ctr: 0 }],
      [],
      50,
      '0.00',
    );
    assert.ok(tips.length > 0);
    assert.ok(tips.some(t => t.includes('E-E-A-T')));
  });

  it('良好な状態では「特になし」に近い提案が出る', () => {
    const tips = generateImprovementTips(
      Array.from({ length: 30 }, (_, i) => ({
        page: `/page-${i}`,
        clicks: 10,
        impressions: 200,
        ctr: 5,
      })),
      [],
      6000,
      '5.00',
    );
    assert.ok(tips.some(t => t.includes('良好') || t.includes('週次')));
  });
});

describe('generateMarkdownReport', () => {
  it('必須セクションを含むレポートを生成する', () => {
    const report = generateMarkdownReport({
      site: 'https://example.com',
      startDate: '2026-12-01',
      endDate: '2026-12-30',
      days: 30,
      rows: [{ page: '/a', date: '2026-12-01', clicks: 5, impressions: 100, ctr: 5 }],
      dailyTrend: [{ date: '2026-12-01', clicks: 5, impressions: 100, ctr: 5, pageCount: 1 }],
      pageRanking: [{ page: '/a', clicks: 5, impressions: 100, ctr: 5 }],
      deviceBreakdown: [{ device: 'DESKTOP', clicks: 3, impressions: 60, ctr: 5 }],
      countryBreakdown: [{ country: 'JAPAN', clicks: 5, impressions: 100, ctr: 5 }],
      totalClicks: 5,
      totalImpressions: 100,
      overallCtr: '5.00',
      llmoScore: 75,
      lowCtrPages: [],
      improvementTips: ['テスト提案'],
    });

    assert.ok(report.includes('LLMO測定レポート'));
    assert.ok(report.includes('https://example.com'));
    assert.ok(report.includes('サマリ'));
    assert.ok(report.includes('日別トレンド'));
    assert.ok(report.includes('ページ別分析'));
    assert.ok(report.includes('LLMOスコア'));
    assert.ok(report.includes('改善提案'));
    assert.ok(report.includes('テスト提案'));
    assert.ok(report.includes('75'));
  });
});