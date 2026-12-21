export const BATCH_SIZE = 50;

export function parseBatch(text) {
  const seen = new Set();
  const items = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim()).map(line => {
    const { id, text } = JSON.parse(line);
    if (!['string', 'number'].includes(typeof id) || id === '' || typeof text !== 'string' || seen.has(id)) {
      throw new Error('バッチの各行には一意の id と文字列 text が必要です');
    }
    seen.add(id);
    return { id, text };
  });
  if (!items.length) throw new Error('バッチが空です');
  return items;
}

export function batchPrompt(items) {
  return '各項目の text を独立に処理してください。入力の id を保持し、各項目の結果を [{"id":元のID,"result":処理結果}] の JSON 配列のみで返してください。\n' + JSON.stringify(items);
}

export function batchResults(text, items) {
  let parsed;
  try { parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')); } catch {}
  const results = new Map(), duplicates = new Set();
  for (const row of Array.isArray(parsed) ? parsed : []) {
    if (!row || row.result === undefined) continue;
    if (results.has(row.id)) duplicates.add(row.id);
    results.set(row.id, row.result);
  }
  return items.map(({ id }) => results.has(id) && !duplicates.has(id)
    ? { id, result: results.get(id) } : { id, error: 'missing_or_invalid_result' });
}
