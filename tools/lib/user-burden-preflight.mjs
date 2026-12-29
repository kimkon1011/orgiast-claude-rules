export const missingPreflight = '頼む前の洗い出しが不足';
export const missingRetry = '成功経路があるのに頼んでいる';
const heading = '【頼む前の洗い出し】';
const record = '成功経路の記録';
const labels = [record, 'マニュアル', '保管庫', '別ブラウザ・別アカウント', '別のAI・別PC'];
export const preflightTemplate = [heading, '対象: …', ...labels.map(label =>
  label + (label === record ? ': SR番号・再試行時刻 → 結果 または 記録なし（引いた場所: …）' : ': 試した結果'))].join('\n');

function visible(text) {
  return String(text ?? '').replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g, '\n')
    .replace(/^[ \t]*>.*$/gm, '')
    .replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"\n]*"|`[^`\n]*`/g, ' ')
    .replace(/\*\*/g, '');
}

const operations = [
  /ログイン|サインイン|アカウント.{0,25}(?:切り替|切替|追加|入っ)/,
  /(?:アプリ|スマホ|端末|ブラウザ).{0,30}(?:開い|開く|起動|操作)/,
  /承認.{0,12}(?:タップ|押し|押す)|(?:認証|確認|ワンタイム|QR)コード.{0,16}(?:読|送|教|伝)/,
  /(?:パスワード|暗証番号|コード|トークン|メールアドレス|カード|認証情報)[^、,]{0,40}(?:入力|記入|入れ)|入力カード|入力すれば/,
];
const request = /ください|下さい|もらえ|もらう必要|いただけ|いただく必要|お願い|してほしい|して欲しい|できますか|入力すれば|入力すると|(?:入力|操作|ログイン|サインイン)が必要です/;
const nonRequest = /頼みません|依頼しません|お願いしません|不要です|必要ありません|しなくて(?:も)?(?:よい|いい)|お願いしました|もらいました|いただきました/;
const explanation = /くださいと(?:伝|書|言|いう)|(?:ルール|決まり|手順書|例文|操作手順|マニュアル|手順)(?:では|上は|にある|の例|[:：])/;

export function detectUserOperation(text) {
  const sentences = visible(text).split(/[。！？!?\n]/).map(s => s.trim()).filter(Boolean);
  const stalled = sentences.some(s => /止まって|進めず|開けません|アクセス制限|オフライン/.test(s));
  return sentences.filter((s, i) => {
    if (nonRequest.test(s) || explanation.test(s)) return false;
    if (!stalled && /https?:\/\/|URL|リンク/.test(s) && /開いてください$/.test(s)
      && !/ログイン|サインイン|入力|アカウント|アプリ/.test(s)) return false;
    if (/カード(?:は|が).{0,30}使えます/.test(s) && !/(?:クレジット|ポイント|交通系|決済)カード/.test(s)) return true;
    return operations.some(pattern => pattern.test(s)) && (request.test(s) || /一点だけお願い/.test(sentences[i - 1] ?? ''));
  });
}

const pending = /未確認|未試行|未実施|未調査|不明|これから|残っている|試していな|試していません|未着手|後で試|未完了|予定|TODO/i;
const outcome = /成功(?!経路)|失敗|停止|拒否|エラー|失効|期限切れ|タイムアウト|確認済|照合済|取得済|検索済|調査済|見当たら|見つけられず|未登録|未掲載|記載あり|情報あり|該当あり|認証待ち|認証要求|同じ結果|同じ画面|開けた|読めた|取得した|取得でき|利用できず|アクセス制限|確認した|確認しました|確認でき|見つから|見つけ|該当なし|登録なし|記載なし|一致なし|ヒットなし|情報なし|利用不可|不可|できな|できません|開けず|入れず|応答なし|オフライン|完了|[0０]件|\b[245]\d\d\b/;
function hasResult(value) {
  if (!value || pending.test(value)) return false;
  if (/^記録なし/.test(value)) return /記録なし\s*[（(]引いた場所\s*[:：]\s*[^\s….)）][^）)]*[）)]/.test(value);
  if (/^対象外/.test(value)) return /^対象外\s*[（(]\s*[^\s….)）][^）)]*[）)]/.test(value);
  return outcome.test(value);
}

export function parsePreflight(text) {
  const fields = {};
  let active = false;
  for (const line of visible(text).split(/\r?\n/)) {
    if (line.replace(/^#+\s*/, '').trim() === heading) { active = true; continue; }
    if (/^\s*(?:【|#)/.test(line)) active = false;
    if (!active) continue;
    const m = line.match(/^\s*(?:[-*・]\s*)?([^:：]+?)\s*[:：]\s*(.*)$/);
    if (m && (labels.includes(m[1]) || m[1] === '対象')) fields[m[1]] = m[2].trim();
  }
  return { fields, missing: labels.filter(label => !hasResult(fields[label])) };
}

export function matchesRoute(text, route) {
  const words = [route.match, route.aliases].filter(Array.isArray).flat();
  return words.some(word => typeof word === 'string' && word && text.toLowerCase().includes(word.toLowerCase()));
}

function retried(value, id) {
  if (/記録なし/.test(value)) return false;
  return value.split(/(?=SR-\d+)/).some(part => part.match(/^SR-\d+/)?.[0] === id
    && /(?:^|\D)(?:[01]?\d|2[0-3])[:：][0-5]\d(?!\d)/.test(part) && hasResult(part));
}

export function evaluateUserBurden(text, { routes = [] } = {}) {
  const operations = detectUserOperation(text);
  const result = { decision: 'PASS', operations, missing: [], reasons: [], nextRoutes: [] };
  if (!operations.length) return result;
  const { fields, missing } = parsePreflight(text);
  result.missing = missing;
  if (missing.length) result.reasons.push(missingPreflight);
  const prose = visible(text);
  for (const route of Array.isArray(routes) ? routes : []) {
    if (typeof route?.id !== 'string' || typeof route.route !== 'string' || !matchesRoute(prose, route) || retried(fields[record] ?? '', route.id)) continue;
    result.nextRoutes.push(route.id + ' ' + route.route, ...(Array.isArray(route.alternates) ? route.alternates.filter(a => typeof a === 'string') : []));
  }
  if (result.nextRoutes.length) result.reasons.push(missingRetry);
  if (result.reasons.length) result.decision = 'BLOCK';
  return result;
}
