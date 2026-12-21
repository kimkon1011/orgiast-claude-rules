// 同一人物の氏名の別名表（共有定義）。送信前チェックが別名どうしを「氏名の食い違い」と誤判定しないために使う。
// 契約書の正式名義は「野村功勇」、通称は「金功勇」（2026-12-05 金さん）。別名の認識だけを足す。他人の氏名は対象外。
export const PERSON_ALIASES = [
  { canonical: '金功勇', aliases: ['野村功勇', 'Kongyong Kim'] },
];

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 別名を代表名に置き換える（LLM判定に渡す写しにだけ使う。送る本文そのものは変えない）。
export function canonicalizeAliases(text) {
  let out = String(text ?? '');
  for (const { canonical, aliases } of PERSON_ALIASES) {
    for (const alias of aliases) out = out.replace(new RegExp(escape(alias), 'giu'), canonical);
  }
  return out;
}

export function aliasPromptNote() {
  const lines = PERSON_ALIASES.map(({ canonical, aliases }) => `「${canonical}」と「${aliases.join('」「')}」は同一人物の別名であり、食い違いとして扱わない`);
  return `${lines.join('。')}。ただし、これ以外の人名への置き換え（別人との取り違え）は従来どおり必ずNG。`;
}
