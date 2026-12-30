// llm-categories.mjs — LLM 呼び出しの正準カテゴリを一元管理する
// カテゴリは tools/cheap-ai-routing.json と連動している。
// 新しいカテゴリを追加するときは必ず両方に同じキーを追加すること。

export const LLM_CATEGORIES = Object.freeze([
  'classification', 'extraction', 'summarize', 'digest', 'jp_reply', 'jp_reply_draft',
  'code', 'code_routine', 'transcript', 'research', 'x_post', 'x_reply', 'x_analysis', 'other',
  // 最新 main で導入済みのカテゴリも正準集合に統合して後方互換を保つ。
  'general', 'implement', 'health_probe', 'web_research', 'x_research', 'x_fetch', 'x_trend',
]);

export const X_CATEGORIES = Object.freeze(['x_post', 'x_reply', 'x_analysis', 'x_research', 'x_fetch', 'x_trend']);

export function normalizeCategory(value) {
  return String(value || '').trim().toLowerCase();
}

export function isLlmCategory(value) {
  const cat = normalizeCategory(value);
  return cat !== '' && LLM_CATEGORIES.includes(cat);
}

export function isXCategory(value) {
  return X_CATEGORIES.includes(normalizeCategory(value));
}
