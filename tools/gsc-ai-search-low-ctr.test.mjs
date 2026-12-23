#!/usr/bin/env node
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aggregateByPage, analyzeLowCtr, formatReport, isBoothOrEventPage, classifyPage } from './gsc-ai-search-low-ctr.mjs';

describe('isBoothOrEventPage', () => {
  it('booth パスを検出する', () => {
    assert.equal(isBoothOrEventPage('/booth/construction'), true);
  });

  it('event パスを検出する', () => {
    assert.equal(isBoothOrEventPage('/event/7564'), true);
  });

  it('service パスを検出する', () => {
    assert.equal(isBoothOrEventPage('/service/booth-construction'), true);
  });

  it('case パスを検出する', () => {
    assert.equal(isBoothOrEventPage('/case/nissan-2025'), true);
  });

  it('通常ページは false', () => {
    assert.equal(isBoothOrEventPage('/privacy'), false);
  });

  it('blog は false（一般的なブログ記事）', () => {
    assert.equal(isBoothOrEventPage('/blog/company-news'), false);
  });

  it('フルURLでも判定できる', () => {
    assert.equal(isBoothOrEventPage('https://www.orgiast.jp/event/7623'), true);
    assert.equal(isBoothOrEventPage('https://www.orgiast.jp/contact'), false);
  });
});

describe('classifyPage', () => {
  it('展示会関連を booth_event に分類', () => {
    assert.equal(classifyPage('/service/booth-construction'), 'booth_event');
  });

  it('それ以外を other に分類', () => {
    assert.equal(classifyPage('/privacy'), 'other');
  });
});

describe('aggregateByPage', () => {
  it('空配列は空配列を返す', () => {
    const result = aggregateByPage([]);
    assert.equal(result.length, 0);
  });

  it('同一ページの行を統合する', () => {
    const rows = [
      { page: '/service/booth-construction', date: '2026-12-01', clicks: 5, impressions: 100 },
      { page: '/service/booth-construction', date: '2026-12-02', clicks: 3, impressions: 80 },
      { page: '/contact', date: '2026-12-01', clicks: 10, impressions: 50 },
    ];
    const result = aggregateByPage(rows);
    assert.equal(result.length, 2);

    const booth = result.find(r => r.page === '/service/booth-construction');
    assert.equal(booth.clicks, 8);
    assert.equal(booth.impressions, 180);
    assert.equal(booth.category, 'booth_event');
    assert(booth.ctr > 0);

    const contact = result.find(r => r.page === '/contact');
    assert.equal(contact.clicks, 10);
    assert.equal(contact.impressions, 50);
    assert.equal(contact.category, 'other');
  });

  it('日付なしの行も集計できる', () => {
    const rows = [
      { page: '/page-a', clicks: 2, impressions: 60 },
      { page: '/page-a', clicks: 1, impressions: 40 },
    ];
    const result = aggregateByPage(rows);
    assert.equal(result.length, 1);
    assert.equal(result[0].clicks, 3);
    assert.equal(result[0].impressions, 100);
    assert.equal(result[0].dateCount, 0);
  });
});

describe('analyzeLowCtr', () => {
  const samplePages = [
    { page: '/service/booth-construction', category: 'booth_event', clicks: 2, impressions: 200, ctr: 1.0, dateCount: 2 },
    { page: '/event/7564', category: 'booth_event', clicks: 0, impressions: 150, ctr: 0, dateCount: 1 },
    { page: '/contact', category: 'other', clicks: 50, impressions: 500, ctr: 10.0, dateCount: 1 },
    { page: '/privacy', category: 'other', clicks: 1, impressions: 100, ctr: 1.0, dateCount: 1 },
    { page: '/blog/article', category: 'other', clicks: 0, impressions: 30, ctr: 0, dateCount: 1 }, // 表示回数下限以下
  ];

  it('低CTRページを正しく識別する（デフォルト条件）', () => {
    const result = analyzeLowCtr(samplePages);
    assert.equal(result.meta.totalPages, 5);
    assert.equal(result.lowCtrPages.total, 3); // 50imp以上かつCTR 3.0以下
    assert.equal(result.boothEvent.lowCtrCount, 2); // 両方のboothページが低CTR
  });

  it('カスタム条件でフィルタリングできる', () => {
    const result = analyzeLowCtr(samplePages, { minImpressions: 100, maxCtr: 2.0 });
    // booth-construction(200imp,1.0%) + event/7564(150imp,0%) + privacy(100imp,1.0%) = 3
    assert.equal(result.lowCtrPages.total, 3);
    // booth-construction(200imp,1.0%) + event/7564(150imp,0%) = 2
    assert.equal(result.boothEvent.lowCtrCount, 2);
  });

  it('表示回数0のデータを処理できる', () => {
    const pages = [
      { page: '/page-a', category: 'other', clicks: 0, impressions: 0, ctr: 0, dateCount: 0 },
    ];
    const result = analyzeLowCtr(pages);
    assert.equal(result.lowCtrPages.total, 0); // 表示回数が下限未満
    assert.equal(result.meta.overallCtr, 0);
  });
});

describe('formatReport', () => {
  it('レポート文字列を生成する', () => {
    const analysis = {
      meta: { totalPages: 5, totalImpressions: 1000, totalClicks: 50, overallCtr: 5.0, minImpressions: 50, maxCtr: 3.0, analysisDate: '2026-12-15T00:00:00.000Z' },
      lowCtrPages: {
        total: 2,
        pages: [
          { page: '/page-a', category: 'other', clicks: 1, impressions: 200, ctr: 0.5, dateCount: 1 },
        ],
      },
      boothEvent: {
        total: 2,
        totalImpressions: 400,
        totalClicks: 5,
        ctr: '1.25',
        lowCtrCount: 1,
        lowCtrPages: [
          { page: '/service/booth', category: 'booth_event', clicks: 1, impressions: 300, ctr: 0.33, dateCount: 1 },
        ],
      },
    };
    const report = formatReport(analysis);
    assert(report.includes('GSC生成AI検索 低CTRページ分析レポート'));
    assert(report.includes('低CTRページ数'));
    assert(report.includes('/service/booth'));
    assert(report.includes('推奨アクション'));
  });
});
