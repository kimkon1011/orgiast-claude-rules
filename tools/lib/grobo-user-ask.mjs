// 前田建設の振込依頼を既存の依頼文と同じ基準で判定する（決まり R-1682 の7）。
const ASK_PATTERNS = /ください|下さい|いただけ|頂け|もらえ|ほしい|欲しい|お願いします|お願いいたします|お願いできますか|助かります/;
const EXCLUDE_FULL = /不要|しません|しなくて(?:よい|大丈夫)/;
const AI_ADDRESSED = /(?:グロボ|Claude Code|claude -p)(?:に|へ|で|：|:)/;
const AI_USER_WORDS = /金さん|ユーザー|お手元/;
export const ROUTE_LINE_PREFIX = /^【(?:グロボ経路|到達経路|AI不可|代替|人の作業)】/;

export function isUserAsk(s, command) {
  if (ROUTE_LINE_PREFIX.test(s) || (AI_ADDRESSED.test(s) && !AI_USER_WORDS.test(s))) return false;
  const excluded = s.match(EXCLUDE_FULL);
  const tail = excluded ? s.slice(excluded.index + excluded[0].length) : s;
  return ASK_PATTERNS.test(tail) || (command?.test(s) && !excluded);
}
