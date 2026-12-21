/**
 * オブジェクトのキーを再帰的にソートして返す。
 * ツールJSONのキー順をリクエスト間で一定にし、プロンプトキャッシュの
 * バイト一致を保証する（AIニュース提案 X-0126）。
 *
 * @param {*} value - ソートする値（object, array, primitive）
 * @returns {*} キーがソートされた新しい値
 */
export function sortObjectKeys(value) {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (value instanceof Date) return value;

  const sorted = {};
  for (const key of Object.keys(value).sort((a, b) => a.localeCompare(b))) {
    sorted[key] = sortObjectKeys(value[key]);
  }
  return sorted;
}
