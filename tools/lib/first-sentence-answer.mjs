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
const at = m => Date.parse(m.at || m.timestamp || 0) || 0;
const who = m => m.senderName || m.senderID || '';
// 1通に①②…と番号つきで複数あるときは1つずつに分ける
function expand(m) {
  const parts = plain(m.text).split(/\n(?=[①②③④⑤⑥⑦⑧⑨⑩])/).map(s => s.trim()).filter(Boolean);
  return parts.length > 1 ? parts.map((p, i) => ({ ...m, id: `${m.id}#${i + 1}`, text: p })) : [m];
}
function targetSendersOf(messages, targetChatID) {
  const senders = new Set();
  if (!targetChatID) return senders;
  for (const m of messages) { if (m.chatID === targetChatID && !m.isSender && who(m)) senders.add(who(m)); }
  return senders;
}
export function openQuestions(messages = [], { targetChatID } = {}) {
  const sorted = [...messages].filter(m => !m.isDeleted && !m.isHidden).sort((a, b) => at(a) - at(b));
  const targetSenders = targetSendersOf(sorted, targetChatID);
  const byChat = new Map();
  for (const m of sorted) { const k = m.chatID || ''; if (!byChat.has(k)) byChat.set(k, []); byChat.get(k).push(m); }
  const open = [];
  for (const [cid, list] of byChat) {
    const lastSelf = list.map(m => !!m.isSender).lastIndexOf(true);
    for (const m of list.slice(lastSelf + 1)) {
      if (m.isSender) continue;
      if (targetChatID && cid !== targetChatID && !targetSenders.has(who(m))) continue;
      for (const q of expand(m)) if (isQuestionOrTrouble(q.text)) open.push(q);
    }
  }
  // 同じ文が2回以上（チャットをまたいでも、間にこちらの返事があっても）＝答え漏れ
  const seen = new Map();
  for (const m of sorted) {
    if (m.isSender) continue;
    if (targetChatID && !targetSenders.has(who(m))) continue;
    for (const q of expand(m)) {
      if (!isQuestionOrTrouble(q.text) || !normalizeQuestion(q.text)) continue;
      const k = `${who(q)}|${normalizeQuestion(q.text)}`;
      seen.set(k, [...(seen.get(k) || []), q]);
    }
  }
  const repeats = [...seen.values()].filter(v => v.length >= 2).map(v => v.at(-1));
  for (const r of repeats) if (!open.some(o => normalizeQuestion(o.text) === normalizeQuestion(r.text))) open.push(r);
  const uniq = new Map();
  for (const q of open) uniq.set(normalizeQuestion(q.text), q);
  return { questions: [...uniq.values()].sort((a, b) => at(a) - at(b)), repeats };
}
export function checkFirstSentenceAnswer({ draft = '', messages = [], targetChatID } = {}) {
  const { questions, repeats } = openQuestions(messages, { targetChatID });
  const findings = [];
  if (!questions.length) return { ok: true, findings, questions, repeats };
  const ss = sentences(draft);
  const first = ss[0] || '';
  const quote = q => plain(q.text).slice(0, 80);
  const add = (code, q, fix) => findings.push({ code, sentence: first, question: quote(q), at: q.at || q.timestamp, chatID: q.chatID, fix });
  if (ACK_ONLY_RX.test(first)) add('FIRST_SENTENCE_ACK_ONLY', questions[0], '「了解です」「確認しました」だけで始めない。最初の一文で質問に答えるか、「今調べています。わかったらこちらから連絡します」と書く。');
  else if (!questions.some(q => addresses(first, q))) add('FIRST_SENTENCE_NOT_ANSWER', questions[0], `最初の一文で「${quote(questions[0])}」に直接答える。お礼・別件・長い前置きは後ろへ回す。すぐ答えられないなら「今調べています。わかったらこちらから連絡します」を最初の一文にする。`);
  if (INTERIM_RX.test(first) && !INTERIM_PROMISE_RX.test(ss.slice(0, 2).join(''))) add('INTERIM_NO_PROMISE', questions[0], '調べ中と伝えるときは「わかったらこちらから連絡します」まで書き、相手が送り直さなくてよいようにする。');
  const head = ss.slice(0, questions.length + 1);
  for (const q of questions) if (!head.some(s => addresses(s, q))) add('QUESTION_DROPPED', q, `「${quote(q)}」への答え（または調べ中の一言）が冒頭${head.length}文に無い。番号つき・複数の質問は、先頭以外も1文ずつ答える。`);
  for (const r of repeats) if (!addresses(first, r)) add('REPEAT_NOT_FIRST', r, `「${quote(r)}」は同じ質問が2回以上届いている＝答え漏れ。最初の一文で答えるか、調べ中と伝える。`);
  return { ok: findings.length === 0, findings, questions, repeats };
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
