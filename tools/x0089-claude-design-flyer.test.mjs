import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generatePrompt } from './x0089-claude-design-flyer.mjs';

const SAMPLE_INPUT = `第10回 展示会マーケティングセミナー
日時: 2026年12月20日（日）14:00〜16:30
参加費: 無料
対象: 展示会出展を検討されている企業のマーケティングご担当者様`;

describe('x0089-claude-design-flyer', () => {
  it('should generate a Japanese prompt with default options', () => {
    const result = generatePrompt(SAMPLE_INPUT);
    assert.ok(result.includes('告知チラシをClaude Designで作成'));
    assert.ok(result.includes('タイトルを大きく表示'));
    assert.ok(result.includes('ネイビーと白'));
    assert.ok(result.includes(SAMPLE_INPUT));
    assert.ok(result.includes('元の文章にない実績や料金は追加しない'));
    assert.ok(result.includes('不明な情報は空欄にする'));
  });

  it('should generate an English prompt with --lang en', () => {
    const result = generatePrompt(SAMPLE_INPUT, { lang: 'en' });
    assert.ok(result.includes('Claude Design'));
    assert.ok(result.includes('Display the title prominently'));
    assert.ok(result.includes('Do not add any achievements'));
  });

  it('should include custom color in the prompt', () => {
    const result = generatePrompt(SAMPLE_INPUT, { color: '青と白' });
    assert.ok(result.includes('青と白'));
  });

  it('should include layout type poster', () => {
    const result = generatePrompt(SAMPLE_INPUT, { layout: 'poster' });
    assert.ok(result.includes('A4縦1枚の告知チラシ'));
  });

  it('should include layout type flyer', () => {
    const result = generatePrompt(SAMPLE_INPUT, { layout: 'flyer' });
    assert.ok(result.includes('A4縦1枚のフライヤー'));
  });

  it('should include layout type leaflet', () => {
    const result = generatePrompt(SAMPLE_INPUT, { layout: 'leaflet' });
    assert.ok(result.includes('A4三つ折りリーフレット'));
  });

  it('should include the announcement text verbatim', () => {
    const result = generatePrompt(SAMPLE_INPUT);
    assert.ok(result.includes('展示会マーケティングセミナー'));
    assert.ok(result.includes('2026年12月20日'));
  });

  it('should have clear section markers around the announcement', () => {
    const result = generatePrompt(SAMPLE_INPUT);
    assert.ok(result.includes('=== 案内文 ==='));
    assert.ok(result.includes('=== 案内文ここまで ==='));
  });

  it('should handle empty input gracefully', () => {
    const result = generatePrompt('');
    assert.ok(result.length > 0);
  });

  it('should include the 5-step instruction structure', () => {
    const result = generatePrompt(SAMPLE_INPUT);
    // Must include title, date/time, audience, fee, registration
    assert.ok(result.includes('タイトルを大きく表示'));
    assert.ok(result.includes('開催日時'));
    assert.ok(result.includes('対象者'));
    assert.ok(result.includes('参加費'));
    assert.ok(result.includes('申し込み方法'));
  });

  it('should enforce no fabricated information', () => {
    const result = generatePrompt(SAMPLE_INPUT);
    assert.ok(result.includes('元の文章にない実績や料金は追加しない'));
  });

  it('should handle long announcement text', () => {
    const longText = 'イベント案内\n'.repeat(100);
    const result = generatePrompt(longText);
    assert.ok(result.includes(longText));
  });

  it('should handle special characters in text', () => {
    const specialText = '料金: ¥5,000（税込）\n定員: 30名（先着順）\n会場: 大阪市中央区本町2-5-7\n主催: 株式会社オージャスト\nURL: https://example.com/event?ref=test&id=123';
    const result = generatePrompt(specialText);
    assert.ok(result.includes('¥5,000'));
    assert.ok(result.includes('株式会社オージャスト'));
    assert.ok(result.includes('https://example.com/event?ref=test&id=123'));
  });
});
