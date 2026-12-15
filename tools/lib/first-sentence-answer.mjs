// 社員の質問・困りごとに「返信の最初の一文で直接答える」ための判定（kim 2026-11-30・再発防止フル）。
// 再発事例: 2026-11-30 05:15 なっちゃん（LINE chat 1116）「①会社のGoogleアカウントに入れない」が
// 20秒差で2回届いたのに、4時間半だれも答えず（承認待ちで止め、「調べています」も送らず）、本人が別の人に
// 印刷を回して回避した。直前の依頼文（02:16）は約1,900字で、最初の一文は別件（社保の投函）だった。
// 使う所: tools/pre-send-reply-check.mjs（送信前）、tools/internal-pending-replies.mjs（見回り）、
//         tools/followup-ledger.mjs（回避策だけで閉じない）、tools/discord-autoreply.mjs（自動返信）。

export const TROUBLE_RX = /(でき|入れ|開け|開か|見れ|見られ|見え|届か|動か|使え|つなが|繋が|わから|分から|押せ|ログインでき|印刷でき|送れ)(ない|ません|なかった)|エラー|困って|困った|ダメでした|だめでした/;
export const QUESTION_RX = /[?？]|ですか|ますか|でしょうか|いいですか|良いですか|どう(しますか|すれば|したら)|教えて|必要(です)?か|かな[？?]?$/m;
const CLOSING_ONLY_RX = /^(了解(です|しました)?|承知(しました|いたしました)|かしこまりました|ありがとうございます|ありがとうございました|よろしくお願い(します|いたします)|お疲れ様です|お疲れさまです|はーい|はい|OKです|確認しました)[!！。.\s]*$/;
export const INTERIM_RX = /(今|いま|ただいま)(すぐ)?(調べ|確認し|確かめ)て(い)?ます/;
export const INTERIM_PROMISE_RX = /(こちらから|わかったら|分かったら|わかり次第|分かり次第).{0,20}(連絡|お知らせ|返信|返事|伝え)/;
const ACK_ONLY_RX = /^[^。]{0,40}?(の件)?[、,]?\s*(了解|承知|確認|受け取り|拝見)(しました|いたしました|です)?[!！。]?$/;
const WORKAROUND_RX = /(代わりに|かわりに|回避|別の人|ほかの人|他の人|に頼みました|に頼んだ|に依頼し|に印刷を|手書きで|代用)/;
const RESOLVED_RX = /(解消|直った|直りました|入れた|入れました|ログインでき(た|ました)|開けた|開けました|使えるように|復旧|解決)/;
const STOP = new Set(['こと', 'もの', 'これ', 'それ', 'ため', 'よう', 'さん', 'です', 'ます', 'ない', '今日', 'お願い', 'ください']);

export function plain(text = '') {
  return String(text || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();
}
// 代理表示（「（AIが代理で返信しています）」など）は一文に数えない
export function stripDisclosure(text = '') {
  return plain(text).replace(/^[\s\n]*[（(][^）)]*代理[^）)]*[）)][\s\n]*/, '').trim();
}
export function sentences(text = '') {
  return stripDisclosure(text).split(/(?<=[。！!？?])|\n+/).map(s => s.trim()).filter(Boolean);
}
export const firstSentence = text => sentences(text)[0] || '';
export function normalizeQuestion(text = '') {
  return plain(text).replace(/^[\s①②③④⑤⑥⑦⑧⑨⑩\d.)）、]+/, '').replace(/[\s。、！!？?「」『』・]/g, '').toLowerCase();
}
export function keyTerms(text = '') {
  const t = plain(text).replace(/[①②③④⑤⑥⑦⑧⑨⑩]/g, ' ');
  const raw = t.match(/[A-Za-z][A-Za-z0-9@.]+|[ァ-ヶー]{2,}|[一-龠々]{2,}/g) || [];
  return [...new Set(raw.map(s => s.toLowerCase()).filter(s => !STOP.has(s)))];
}
export function isQuestionOrTrouble(text = '') {
  const t = plain(text);
  if (!t || CLOSING_ONLY_RX.test(t)) return false;
  return QUESTION_RX.test(t) || TROUBLE_RX.test(t);
}
export function addresses(sentence = '', question = '') {
  if (question && typeof question === 'object') question = question.text || '';
  if (INTERIM_RX.test(sentence)) return true;
  if (ACK_ONLY_RX.test(sentence.trim())) return false;
  const s = sentence.toLowerCase();
  return keyTerms(question).some(k => s.includes(k));
}
// 2026-12-05 11:24 金さん「セッションの中で質問に回答していないものを列挙する手順をはずそうか。すべてのAIで外して。
// あと該当案件以外の質問に回答していなくても送れるようにして。」
// → 未回答の質問を並べて止める判定（QUESTION_DROPPED・REPEAT_NOT_FIRST、およびその列挙に依存する
//   FIRST_SENTENCE_NOT_ANSWER・FIRST_SENTENCE_ACK_ONLY）と、その列挙関数 openQuestions を廃止した。
//   残すのは質問と無関係な INTERIM_NO_PROMISE（下書きだけで判定）。台帳の workaroundCloseGuard も残す。
// 2026-12-05 18:29 金さん「中身のない受領返事は送らない。返事は答えや結果を書いて1回で出す。」
// 再発事例: 2026-12-05 17:50 河原木さん宛て「確認して、今日中に返します。」だけを送信（msg 39170）。
// 下書きの全文が「宛名・あいさつ・了解」と「確認して返します／後ほど連絡します」だけなら EMPTY_ACK_REPLY で止める。
// 答えや結果の文が1つでもあれば（短い「キャンセルしなくて大丈夫です。」も）止めない。
export const EMPTY_ACK_RX = /(確認|調べ|調査|検討|対応|相談)(して|いたしまして|します|いたします|の上|のうえ|でき次第|が済み次第)?[^。]{0,15}?(返し|返信|返事|連絡|お知らせ|ご連絡|回答|お返し|お返事|報告|ご報告)(ます|いたします|します|させていただきます)|(後ほど|のちほど|あとで|追って)[^。]{0,8}(連絡|返信|返事|ご連絡|お返事|報告|ご報告)/;
const FILLER_RX = /^(お疲れ(様|さま)です|おつかれさまです|お世話になっております|ありがとうございます|承知(しました|いたしました)|了解(です|しました)?|かしこまりました|確認しました|拝見しました|はい|よろしくお願い(します|いたします))[!！。.\s]*$/;
const stripAddressee = s => s.replace(/^[^。、,\s]{1,15}(さん|様|さま)[、,\s]+/, '');
export function isEmptyAckReply(draft = '') {
  const ss = sentences(draft);
  if (!ss.some(s => EMPTY_ACK_RX.test(s))) return false;
  return ss.every(s => { const t = stripAddressee(s); return !t || FILLER_RX.test(t) || EMPTY_ACK_RX.test(t); });
}
export function checkFirstSentenceAnswer({ draft = '' } = {}) {
  const findings = [];
  const ss = sentences(draft);
  const first = ss[0] || '';
  if (isEmptyAckReply(draft)) {
    findings.push({ code: 'EMPTY_ACK_REPLY', sentence: ss.find(s => EMPTY_ACK_RX.test(s)) || first, fix: '「確認して返します」「後ほど連絡します」だけの返事は送らない。確認を済ませ、答えや結果を書いて1回で出す（金さん 2026-12-05 18:29）。' });
  }
  if (INTERIM_RX.test(first) && !INTERIM_PROMISE_RX.test(ss.slice(0, 2).join(''))) {
    findings.push({ code: 'INTERIM_NO_PROMISE', sentence: first, fix: '調べ中と伝えるときは「わかったらこちらから連絡します」まで書き、相手が送り直さなくてよいようにする。' });
  }
  return { ok: findings.length === 0, findings, questions: [], repeats: [] };
}
// 台帳: 困りごとの行を、回避策だけの証拠で閉じない
export function workaroundCloseGuard(row = {}, evidence = '') {
  const subject = `${row.task || ''} ${row.doneWhen || ''}`;
  if (!TROUBLE_RX.test(subject) && !/解消/.test(row.doneWhen || '')) return '';
  const ev = String(evidence || '');
  if (WORKAROUND_RX.test(ev) && !RESOLVED_RX.test(ev)) {
    return `この行は困りごと（${String(row.task || '').slice(0, 60)}）の解消まで追う行です。証拠が回避策だけ（${ev.slice(0, 60)}）なので閉じない。回避策は別行で記録し、困りごと自体の解消（入れた・開けた等）の実物で閉じる（再発事例: 2026-11-30 なっちゃん Googleアカウント）。それでも閉じるなら --ack-workaround を付ける。`;
  }
  return '';
}
