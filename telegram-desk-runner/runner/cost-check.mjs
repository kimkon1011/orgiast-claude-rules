const paid = /有料|増額|課金|月(?:額)?\s*(?:約\s*)?(?:\$\s*[\d,.]+|[\d,.]+\s*(?:ドル|円|USD))/i;
const proposal = /おすすめ|お勧め|お薦め|推奨|勧めます|提案|よいでしょうか|いいでしょうか|よいですか|いいですか|しませんか|しましょう|しますか|承認を?お願い|承認してください/;
const change = /(?:有料(?:プラン)?(?:に|へ)?切り替え|有料化|アップグレード)(?!済|た分|た際|た後|し?ました|した|された|されました|後の|分の|しません|しない|は不要|不要|ません)/;
const filled = value => typeof value === 'string' && value.trim().length > 0;

export function needsCostCheck({ approval, result }) {
  if (['pay', 'contract'].includes(approval?.action)) return true;
  return [result?.content, approval?.body].some(value => {
    const text = (value ?? '').normalize('NFKC');
    return change.test(text) || (paid.test(text) && proposal.test(text));
  });
}

const missing = 'cost-check.json に契約中(existing)と無料(free)を各1件以上、新規有料(new-paid)も候補なら記録してください。該当なしでも meets:false と確認先を書き、条件を満たす最安以外を推す場合は reason に理由を書き、それより安く条件を満たす全案の名前を回答本文に記載してください。形式例 ' +
  '{"options":[{"name":"契約中の枠","kind":"existing","addMonthlyUsd":0,"meets":true,"evidence":"管理画面の空き容量"},{"name":"無料枠","kind":"free","addMonthlyUsd":0,"meets":false,"evidence":"料金表の容量制限"}],"recommended":"契約中の枠","reason":""}';
const invalid = 'cost-check.json の全案に重複しない name、kind（existing/free/new-paid）、0以上の数値 addMonthlyUsd、真偽値 meets、確認先 evidence を書いてください';
const unavailable = 'cost-check.json の recommended には meets:true の案の name を指定してください';
const expensive = 'cost-check.json で最安以外を推す場合は reason に理由を書き、条件を満たすより安い案の name をすべて回答本文に明記してください';
export const costIssues = [missing, invalid, unavailable, expensive];

export function costCheckIssue(check, body = '') {
  const options = check?.options;
  if (!Array.isArray(options) || !['existing', 'free'].every(kind => options.some(o => o?.kind === kind))) return missing;
  const names = new Set();
  for (const o of options) {
    if (!filled(o?.name) || names.has(o.name.trim()) || !['existing', 'free', 'new-paid'].includes(o.kind)
      || !Number.isFinite(o.addMonthlyUsd) || o.addMonthlyUsd < 0
      || typeof o.meets !== 'boolean' || !filled(o.evidence)) return invalid;
    names.add(o.name.trim());
  }
  const selected = options.find(o => o.meets && o.name === check.recommended);
  if (!selected) return unavailable;
  const cheaper = options.filter(o => o.meets && o.addMonthlyUsd < selected.addMonthlyUsd);
  if (cheaper.length && (!filled(check.reason) || !cheaper.every(o => body.includes(o.name)))) return expensive;
}
