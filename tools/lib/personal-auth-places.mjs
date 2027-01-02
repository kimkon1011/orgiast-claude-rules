// 前田建設の振込でスマホからの道筋を実測せず依頼した事故（決まり R-1682 の7）。
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isUserAsk } from './grobo-user-ask.mjs';

const DEFAULT_FILE = fileURLToPath(new URL('../../config/personal-auth-places.json', import.meta.url));
const AUTH = /暗証番号|ワンタイム|本人のログイン|振込実行|生体|指紋|顔認証|パスキー|セキュリティキー/;
const COMMAND = /金さん.*(?:して|入れて|押せ|しろ|せよ|入れろ|使って|進めて|お願い)(?:ね|よ)?$/;
const STEP = /^(?:[0-9０-９]+[.．)）、]|[①-⑳]|[（(][0-9０-９]+[)）])/;
const OPERATION = /(?:押す|押せ|押して|入れる|入れろ|入れて|開く|開け|開いて|選ぶ|選べ|選んで|打ち込む|(?:入力|送信|実行|タップ|クリック|選択|認証|ログイン|承認|登録|設定|確認)(?:する|しろ|せよ|して))[。！？!?]*$/;
const REVIEW = /手順の文面(?:を|の)?確認(?:して|を)?(?:ください|下さい|お願いします)$/;
const TIMESTAMP = /(?<!\d)(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2})[ T　]+(?:[01]?\d|2[0-3]):[0-5]\d(?!\d)/;

export function loadPlaces(file = DEFAULT_FILE) {
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(parsed) ? parsed : (parsed.services ?? []);
}

export function findPlaces(text, places = loadPlaces()) {
  const services = Array.isArray(places) ? places : places.services;
  return services.filter(service => service.match.some(word => text.includes(word)));
}

export function evaluatePlace(text, { places } = {}) {
  const findings = [];
  const asks = text.split(/[。！？!?\r\n]+/).map(s => s.trim())
    .filter(s => !s.startsWith('【場所】') && !REVIEW.test(s) && isUserAsk(s, COMMAND));
  if (!asks.length) return { applicable: false, findings };
  const sentence = asks.find(s => AUTH.test(s)) ?? text.split(/[\r\n]+/).map(s => s.trim())
    .find(s => STEP.test(s) && AUTH.test(s) && OPERATION.test(s));
  if (!sentence) return { applicable: false, findings };

  const reject = (code, message) => findings.push({ code, severity: 'reject', message, sentence });
  const line = text.split(/\r\n?|\n/, 5).map(s => s.trim()).find(s => s.startsWith('【場所】'));
  if (!line) reject('PLACE_LINE_MISSING', '先頭5行以内に【場所】行を書いてください。');
  const services = findPlaces(text, places);
  if (!services.length) reject('PLACE_SERVICE_UNKNOWN', 'config/personal-auth-places.json に行を足してから頼む。');
  for (const service of services) {
    if (!service.routeVerifiedAt || !line || !/実測/.test(line) || /未実測/.test(line) || !TIMESTAMP.test(line)) {
      reject('PLACE_ROUTE_UNVERIFIED', service.name + 'の道筋と実測日時が必要です。先に実測: ' + service.routeFromPhone);
    }
  }
  return { applicable: true, findings };
}
