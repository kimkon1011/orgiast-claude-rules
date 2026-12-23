// 手渡し表現の純粋な本文判定。証拠検査からも使うため、ゲート本体と分離して循環 import を避ける。
const handoffPatterns = [
  /環境変数.*(?:設定|追加|登録).*(?:してください|お願い)/,
  /Vercel.*(?:Dashboard|設定|環境変数).*(?:開いて|クリック|追加|設定|登録)/,
  /Supabase Dashboard.*(?:SQL|Connect|実行|開いて)/,
  /(?:Settings|Console|Dashboard).*(?:クリック|タブ|開いて)/,
  /(?:コピー|貼り付け|paste).*(?:ください|お願い)/,
  /(?:以下の手順|次の手順|手順は|手順を).*(?:実行|お試し|お願い|してください)/,
  /あなた(?:の方|側|が).*(?:設定|実行|操作|登録|追加)/,
  /こちらの操作が必要|ユーザー側の操作/,
];
const numbered = /1\.\s*\S+[\s\S]*?\n[\s\S]*?2\.\s*\S+[\s\S]*?\n[\s\S]*?3\.\s*\S+/;
const imperative = /(してください|お願いします|お願いいたします|お願い致します|クリックして|開いてください|入力してください|貼り付けてください|選択してください|コピーして|押してください|ログインしてください)/;
const metaMention = /(gate|hook|検出器|正規表現|ルール|block理由|誤検知)/i;
const negatedHandoff = /(?:手作業(?:は|が)?\s*(?:ゼロ|0\s*回|無し|なし|ありません|不要)|手渡し(?:は)?\s*(?:なし|無し|ありません|発生しません)|user\s*の操作(?:は)?\s*(?:0|ゼロ|なし)|kim\s*の操作\s*[:：]\s*なし)/gi;
const broadUserHandoff = /user[^。.!！?？\n]*(?:操作|側で|に依頼)/i;

function sentences(text) {
  return String(text).split(/(?<=[。.!！?？])|\r?\n/).map((part) => part.trim()).filter(Boolean);
}

export function handoffDetectionText(text) {
  const lines = String(text).split(/\r?\n/);
  const visible = [];
  let inFence = false;
  for (const line of lines) {
    const startsInFence = inFence;
    const fences = (line.match(/```/g) || []).length;
    if (fences % 2) inFence = !inFence;
    if (startsInFence || fences || /^\s*>/.test(line)) visible.push('');
    else visible.push(line.replace(/`[^`]*`/g, ''));
  }
  return visible.map((line, index) => {
    const nearby = visible.slice(Math.max(0, index - 1), index + 2).join('\n');
    return metaMention.test(nearby) ? '' : line.replace(negatedHandoff, '');
  }).join('\n');
}

export function hasHandoff(text) {
  const detectionText = handoffDetectionText(text);
  const parts = sentences(detectionText);
  if (parts.some((part) => imperative.test(part) && handoffPatterns.some((pattern) => pattern.test(part)))) return true;
  if (parts.some((part) => broadUserHandoff.test(part) && imperative.test(part))) return true;
  return numbered.test(detectionText) && imperative.test(detectionText);
}
