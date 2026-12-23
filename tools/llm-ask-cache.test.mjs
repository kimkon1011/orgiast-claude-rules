import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addCacheControlToMessages, extractCacheTokens } from './llm-ask.mjs';

describe('llm-ask prompt caching', () => {
  // テスト1: system と user を渡すと順序は変わらず、system のみ content blocks + cache_control に変換されること
  it('should convert system to content blocks with cache_control but keep user as plain string', () => {
    const msgs = [
      { role: 'system', content: '固定システム指示・テンプレート' },
      { role: 'user', content: '動的入力値・日時ID' },
    ];
    const result = addCacheControlToMessages(msgs);
    // 順序は維持される（system → user）
    assert.equal(result[0].role, 'system');
    assert.equal(result[1].role, 'user');
    // system は配列（content blocks）に変換され cache_control を持つ
    assert.equal(result[0].content[0].text, '固定システム指示・テンプレート');
    assert.ok(result[0].content[0].cache_control, 'system should have cache_control');
    assert.equal(result[0].content[0].cache_control.type, 'ephemeral');
    // user は string のまま変換されず、cache_control を持たない
    assert.equal(typeof result[1].content, 'string');
    assert.equal(result[1].content, '動的入力値・日時ID');
    assert.ok(!result[1].cache_control, 'user message should not have cache_control');
    // 元の messages が変更されていない（不変性）
    assert.equal(msgs[0].role, 'system');
    assert.equal(typeof msgs[0].content, 'string');
    assert.equal(msgs[0].content, '固定システム指示・テンプレート');
    assert.equal(typeof msgs[1].content, 'string');
    assert.equal(msgs[1].content, '動的入力値・日時ID');
  });

  // テスト2: 元の配列・オブジェクトが変更されないこと（非破壊）
  it('should not mutate the original messages array or objects', () => {
    const msgs = [
      { role: 'system', content: 'system text' },
      { role: 'user', content: 'user text' },
    ];
    addCacheControlToMessages(msgs);
    assert.equal(msgs[0].role, 'system');
    assert.equal(typeof msgs[0].content, 'string');
    assert.equal(msgs[0].content, 'system text');
    assert.equal(typeof msgs[1].content, 'string');
    assert.equal(msgs[1].content, 'user text');
  });

  // テスト3: DeepSeek / Gemini / OpenRouter(Anthropic) 形式の usage からキャッシュトークン数が正しく取り出せること
  it('should extract cache tokens from DeepSeek, Gemini, and OpenRouter usage JSON', () => {
    // DeepSeek 形式（OpenRouter 経由）
    const deepseekUsage = {
      prompt_tokens: 500,
      completion_tokens: 200,
      prompt_cache_hit_tokens: 100,
      prompt_cache_miss_tokens: 50,
    };
    const dsResult = extractCacheTokens(deepseekUsage);
    assert.equal(dsResult.cacheHit, 100, 'DeepSeek cacheHit');
    assert.equal(dsResult.cacheMiss, 50, 'DeepSeek cacheMiss');
    assert.ok(!('cachedContent' in dsResult), 'DeepSeek should not set cachedContent');

    // Gemini 形式（OpenAI 互換 endpoint → prompt_tokens_details.cached_tokens）
    const geminiUsage = {
      prompt_tokens: 300,
      completion_tokens: 150,
      prompt_tokens_details: { cached_tokens: 120 },
    };
    const gmResult = extractCacheTokens(geminiUsage);
    assert.equal(gmResult.cachedContent, 120, 'Gemini cachedContent from prompt_tokens_details');

    // Gemini 形式（native endpoint → cachedContentTokenCount）
    const geminiNativeUsage = {
      prompt_tokens: 300,
      completion_tokens: 150,
      cachedContentTokenCount: 90,
    };
    const gnResult = extractCacheTokens(geminiNativeUsage);
    assert.equal(gnResult.cachedContent, 90, 'Gemini native cachedContent');

    // OpenRouter → Anthropic 形式（cache_read / cache_creation）
    const orUsage = {
      prompt_tokens: 400,
      completion_tokens: 120,
      cache_read_input_tokens: 50,
      cache_creation_input_tokens: 75,
    };
    const orResult = extractCacheTokens(orUsage);
    assert.equal(orResult.cacheRead, 50, 'OpenRouter Anthropic cacheRead');
    assert.equal(orResult.cacheCreate, 75, 'OpenRouter Anthropic cacheCreate');

    // キャッシュ無しの場合（空オブジェクト）
    const emptyUsage = { prompt_tokens: 100, completion_tokens: 50 };
    const emptyResult = extractCacheTokens(emptyUsage);
    assert.equal(Object.keys(emptyResult).length, 0, 'no cache fields for empty usage');

    // 値が null の場合も無視する
    const nullUsage = { prompt_tokens: 100, prompt_cache_hit_tokens: null };
    const nullResult = extractCacheTokens(nullUsage);
    assert.equal(Object.keys(nullResult).length, 0, 'null cache fields should be ignored');
  });
});