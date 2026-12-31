#!/usr/bin/env node
/**
 * tools/gsc-ai-search.test.mjs
 * tests for parseRows and toCsv (no network calls)
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseRows, toCsv } from './gsc-ai-search.mjs';

describe('parseRows', () => {
  it('空データは空配列を返す', () => {
    const result = parseRows({});
    assert.equal(result.length, 0);
  });

  it('rows が無い場合は空配列', () => {
    const result = parseRows({ responseAggregationType: 'autoAll' });
    assert.equal(result.length, 0);
  });

  it('1行のキーをデフォルト（page, date）にマッピングする', () => {
    const data = {
      rows: [
        {
          keys: ['/service/booth-construction', '2026-12-01'],
          clicks: 5,
          impressions: 120,
        },
      ],
    };
    const result = parseRows(data);
    assert.equal(result.length, 1);
    assert.equal(result[0].page, '/service/booth-construction');
    assert.equal(result[0].date, '2026-12-01');
    assert.equal(result[0].clicks, 5);
    assert.equal(result[0].impressions, 120);
    assert.equal(result[0].ctr, 4.17); // 5/120*100
  });

  it('カスタムディメンション（page, country, device, date）をマッピングする', () => {
    const data = {
      rows: [
        {
          keys: ['/pricing', 'JAPAN', 'DESKTOP', '2026-11-15'],
          clicks: 3,
          impressions: 50,
        },
      ],
    };
    const dimensions = ['page', 'country', 'device', 'date'];
    const result = parseRows(data, dimensions);
    assert.equal(result.length, 1);
    assert.equal(result[0].page, '/pricing');
    assert.equal(result[0].country, 'JAPAN');
    assert.equal(result[0].device, 'DESKTOP');
    assert.equal(result[0].date, '2026-11-15');
    assert.equal(result[0].clicks, 3);
    assert.equal(result[0].impressions, 50);
    assert.equal(result[0].ctr, 6.0); // 3/50*100
  });

  it('複数行を処理する', () => {
    const data = {
      rows: [
        { keys: ['/page-a', '2026-12-01'], clicks: 10, impressions: 200 },
        { keys: ['/page-b', '2026-12-01'], clicks: 0, impressions: 50 },
      ],
    };
    const result = parseRows(data);
    assert.equal(result.length, 2);
    assert.equal(result[0].clicks, 10);
    assert.equal(result[1].clicks, 0);
    assert.equal(result[1].ctr, 0);
  });

  it('表示回数0のCTRは0', () => {
    const data = {
      rows: [
        { keys: ['/page-c', '2026-12-02'], clicks: 0, impressions: 0 },
      ],
    };
    const result = parseRows(data);
    assert.equal(result[0].ctr, 0);
  });

  it('欠損キーは空文字で埋める', () => {
    const data = {
      rows: [
        { keys: ['/page-only'], clicks: 1, impressions: 10 },
      ],
    };
    const result = parseRows(data);
    assert.equal(result[0].page, '/page-only');
    assert.equal(result[0].date, ''); // 足りない分は空
  });
});

describe('toCsv', () => {
  it('ヘッダー行を出力する', () => {
    const rows = [];
    const csv = toCsv(rows);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'page,date,clicks,impressions,ctr');
  });

  it('データ行をCSV形式で出力する', () => {
    const rows = [
      { page: '/page-a', date: '2026-12-01', clicks: 5, impressions: 100, ctr: 5 },
    ];
    const csv = toCsv(rows);
    const lines = csv.split('\n');
    assert.equal(lines[1], '/page-a,2026-12-01,5,100,5');
  });

  it('カンマを含む値は引用符で囲む', () => {
    const rows = [
      { page: '/page,a', date: '2026-12-01', clicks: 1, impressions: 10, ctr: 10 },
    ];
    const csv = toCsv(rows);
    assert(csv.includes('"/page,a"'));
  });

  it('カスタムディメンションのCSV', () => {
    const dimensions = ['page', 'country', 'device', 'date'];
    const rows = [
      { page: '/pricing', country: 'JAPAN', device: 'MOBILE', date: '2026-11-15', clicks: 3, impressions: 50, ctr: 6 },
    ];
    const csv = toCsv(rows, dimensions);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'page,country,device,date,clicks,impressions,ctr');
    assert.equal(lines[1], '/pricing,JAPAN,MOBILE,2026-11-15,3,50,6');
  });
});
