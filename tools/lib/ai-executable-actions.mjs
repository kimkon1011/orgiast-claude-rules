import fs from 'node:fs';

const config = JSON.parse(fs.readFileSync(new URL('../../config/ai-executable-actions.json', import.meta.url), 'utf8'));
const EXECUTABLE_RE = new RegExp(config.executable.join('|'), 'i');
const PERSON_ONLY_RE = new RegExp(config.personOnly.join('|'), 'i');
const PERSON_RE = /(?:[一-龠ぁ-んァ-ヶA-Za-z]+(?:さん|様)|担当者|社員|お客様)/;
const PERSON_ACTION_RE = new RegExp(`(?:さん|様|担当者|社員|お客様)(?:が|は).*(?:${config.executable.join('|')})(?:を)?(?:し|する|して)`, 'i');
const ACTION_REFERENCE_RE = new RegExp(`(?:${config.executable.join('|')})(?:の)?(?:番号|日時|結果|履歴|状況|内容|の件)`, 'gi');

// 取り消した依頼の部分だけを外す。後ろに続く新しい依頼は必ず残す。
export function activeRequestText(text) {
  return String(text ?? '').replace(/[^、,。！？!?\n]*(?:取り消(?:します|しました)|取消(?:します|しました)|(?:対応は|依頼は|お願いは)?不要です|追加のお願いはありません|お願いはありません)(?:ので|が|けれど)?/g, '');
}

export function withoutQuotes(text) {
  return String(text ?? '').replace(/「[^」]*」|『[^』]*』/g, '');
}

export function selfExecutableAction(text) {
  const active = activeRequestText(withoutQuotes(text)).replace(ACTION_REFERENCE_RE, '');
  // 完了した準備や背景の単語を、これから頼む作業と取り違えない。
  const clauses = active.split(/[、,]|(?<=しました|終えました|済みです)(?:ので|が)/);
  return clauses.some(clause => {
    if (!EXECUTABLE_RE.test(clause)) return false;
    if (/(?:完了しました|終えました|作成しました|調べました)/.test(clause)
      && (!PERSON_ACTION_RE.test(clause) || /(?:私|ふわ|AI自身|こちら)(?:が|は|側で)/.test(clause))) return false;
    // 電話番号や署名済み資料は作業の対象であって、人にしかできない理由ではない。
    const operation = clause.replace(/電話番号|署名済み|受け取り(?:日時|日|時刻)|受取(?:日時|日|時刻)|本人確認(?:用|のため|の書類)/g, '');
    if (!PERSON_ONLY_RE.test(operation)) return true;
    if (/(?:Web|ウェブ|ネット|ブラウザ|API|オンライン)(?:で|から|上で)/i.test(operation)
      && !/(?:アドレス|アカウント)から/.test(operation)) return true;
    // 人にしかできない部分とWeb作業を「して」でつないでも、Web作業は別に検査する。
    return operation.split(/(?:して|し、|のあと|後に|の後)/).some(part => EXECUTABLE_RE.test(part) && !PERSON_ONLY_RE.test(part));
  });
}

export function delegatedAction(text, { requested = false, previous = '' } = {}) {
  const active = activeRequestText(withoutQuotes(text));
  if (!selfExecutableAction(active)) return false;
  const person = PERSON_RE.test(active) || (requested && PERSON_RE.test(previous));
  if (!person) return false;
  return requested || /(?:さん|様|担当者|社員|お客様)(?:が|は).*(?:担当|入稿します|注文します|発注します|購入します|登録します|実行します)/.test(active)
    || PERSON_ACTION_RE.test(active)
    || /(?:さん|様|担当者|社員|お客様)(?:に|へ).*(?:依頼済み|依頼しました|お願いしました|頼みました|任せ)/.test(active)
    || /(?:担当し|依頼済み)/.test(active);
}
