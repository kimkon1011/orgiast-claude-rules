// 「最大出力」「最大限の出力」「フルパワー」「MAX」→ effort max の検査
// 決まり R-1638 のコード実装。指示 20261224-1850-000-saidai-shutsuryoku-is-max

// 最大出力の語の一覧（テストから参照可能）
export const MAX_EFFORT_WORDS = [
  '最大出力',
  '最大限の出力',
  'フルパワー',
];

// effort: max 行の正規表現（全角コロン・大小無視・行頭の空白許容）
const EFFORT_MAX_RE = /^[ \t]*effort[ \t]*[:：][ \t]*max\b/im;

/**
 * 本文に「最大出力」の語があるかを判定する。
 * 「MAX」は単語境界で判定し、「MAXIV」「Max Planck」等の別語に反応しない。
 * `effort: max` 行そのものは除外する。
 * @param {string} text
 * @returns {{ found: boolean, words: string[] }} found と見つけた語の配列
 */
export function hasMaxEffortWords(text) {
  const words = [];
  for (const w of MAX_EFFORT_WORDS) {
    if (text.includes(w)) words.push(w);
  }
  // MAX は単語として（前後が英数字以外）マッチ。effort: max 行を除外
  const MAX_RE = /(?<![A-Za-z0-9])MAX(?![A-Za-z0-9])/g;
  let m;
  while ((m = MAX_RE.exec(text)) !== null) {
    // この位置より手前の改行からこの行の末尾までが effort: max 行なら除外
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    const lineEnd = text.indexOf('\n', m.index);
    const line = text.slice(lineStart, lineEnd >= 0 ? lineEnd : undefined);
    if (/^[ \t]*effort[ \t]*[:：][ \t]*max\b/i.test(line)) continue;
    words.push('MAX');
  }
  return { found: words.length > 0, words };
}

/**
 * 指示ブロックに最大出力の語があるのに effort: max 行が無ければ不合格。
 * @param {string} block - 指示ブロック全体（依頼者行の引用を含む）
 * @returns {{ ok: boolean, words: string[], reason: string }}
 */
export function checkEffortMax(block) {
  const { found, words } = hasMaxEffortWords(block);
  if (!found) return { ok: true, words: [], reason: '' };

  const hasMaxLine = EFFORT_MAX_RE.test(block);
  if (hasMaxLine) return { ok: true, words, reason: '' };

  return {
    ok: false,
    words,
    reason: `指示本文に「${words.join('」「')}」がありますが、effort: max の行がありません。直し方: 指示本文に \`effort: max\` の行を足してください。`,
  };
}

/**
 * effort の値を読む（全角コロン・大小無視）。
 * @param {string} text
 * @returns {string|undefined} effort 値（low/medium/high/xhigh/max）、無ければ undefined
 */
export function readEffort(text) {
  const m = text.match(/^[ \t]*effort[ \t]*[:：][ \t]*(\S+)/im);
  if (!m) return undefined;
  const val = m[1].toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!['low', 'medium', 'high', 'xhigh', 'max'].includes(val)) return undefined;
  return val;
}