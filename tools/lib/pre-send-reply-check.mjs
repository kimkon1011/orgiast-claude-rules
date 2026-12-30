import { checkCompletionTime } from './completion-time-check.mjs';
import { loadRoutes } from './human-ask.mjs';
import { checkFirstSentenceAnswer } from './first-sentence-answer.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// 同期検査の呼び出し中だけ保持し、再入時も外側の検査と混ぜない。
let memo;
function norm(value) {
  const text = String(value ?? '');
  if (memo?.normalized.has(text)) return memo.normalized.get(text);
  const result = text.normalize('NFKC').trim();
  memo?.normalized.set(text, result);
  return result;
}
const groups = {
  write: /書[くいき]|記入|書き込/,
  submit: /投函|出[すし]|窓口|ポスト|提出|持って行|持参|届け/,
  place: /置[くいき]|入れ|しま[ういっ]|保管|持ち帰|戻[すし]/,
  send: /送[るっり]|送付|郵送/,
};
const done = /書いた|書きました|記入済|記入しました|済み|済|投函しておきます|投函しました|出しました|出しておきます|提出しました|完了|入れて(?:い)?ます|入れました|置いて(?:い)?ます|置きました|しまいました|持って行きました|送りました|保管して(?:い)?ます/;
const stopWords = new Set(['今日','明日','明後日','昨日','変更','訂正','正しく','大丈夫','お願い','確認','連絡','写真','画像','説明','書類','右上','手書き','記入','記入済','提出','提出済','投函','投函済','完了','窓口','ポスト','郵送','送付','法務局','郵便局','上段','下段','保管','番号','乙第','号証',
  // 人名・AI名や運用の一般語は案件対象ではない。同じ相手の別件が多いチャットで、
  // 「設定」「見回り」「グロボ」だけの一致を対象一致と扱うと、新規依頼を誤停止する。
  '金さん','グロボ','ふわ','作業','定期','設定','入力','内容','結果','対応','対象','次回','適用','見回','見回り','引き継ぎ','返事']);
const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
// 2026-12-06 t1896u: 「ID」「PR」のような運用の一般語や、長いカタカナ語を分かち書きした断片
// （「シミュレーション」→「ション」、「コンバージョン」→「コン」）だけの一致で、
// 別件の完了報告を同じ案件と誤認して停止していた。これらは案件語として数えない。
const genericTokens = new Set(['ID','PR','PC','AI','OK','DM','CC','PDF','MTG','JST','UTC','API','CLI','MCP','LLM','CSV',
  'ション','メント','ティング','ング','ルール','セッション','メッセージ','チャット','ファイル','フォルダ','リンク','ドキュメント','チェック','テスト','ツール','データ','シート','メール','レポート','タスク','メモ','リスト','ページ','ログ','キュー','ゲート','フック','マージ','ブランチ']);
const katakanaOrLatinRun = /[\p{Script=Katakana}ー]{2,}|[A-Za-z0-9]{2,}/gu;
function keywords(text) {
  const t = norm(text);
  if (memo?.words.has(t)) return memo.words.get(t);
  const runs = new Set([...t.matchAll(katakanaOrLatinRun)].map(m => m[0]));
  const words = [...t.matchAll(/乙第\d+号証|控え|置き場所|[\p{Script=Han}]{2,}|[\p{Script=Katakana}ー]{2,}|[A-Za-z0-9]{2,}/gu)].map(m => m[0]);
  for (const { segment, isWordLike } of segmenter.segment(t)) {
    if (!(isWordLike && segment.length >= 2 && /[\p{Script=Han}\p{Script=Katakana}A-Za-z0-9]/u.test(segment))) continue;
    // 分かち書きの断片（本文中ではもっと長いカタカナ語・英数字列の一部）で、3文字以下のものは案件語にしない。
    if (/^(?:[\p{Script=Katakana}ー]+|[A-Za-z0-9]+)$/u.test(segment) && !runs.has(segment) && segment.length <= 3) continue;
    words.push(segment);
  }
  const result = new Set(words.filter(w => !stopWords.has(w) && !genericTokens.has(w) && !genericTokens.has(w.toUpperCase()) && !Object.values(groups).some(re => re.test(w)) && !/^\d+$/.test(w)));
  memo?.words.set(t, result);
  return result;
}
// --intended-change で送り手が明示した変更・新規依頼に当たる文は、規則段の指摘を止めずに警告へ回す。
// 当たるとみなすのは、変更メモと文が案件語を共有するか、どちらかがもう一方を含むときだけ。未読画像は対象外。
function coveredByIntended(sentence, intendedChanges) {
  const s = norm(sentence);
  return (intendedChanges || []).some(c => {
    const n = norm(c);
    if (!n) return false;
    if (n.length >= 4 && (s.includes(n) || n.includes(s))) return true;
    const k = keywords(n);
    return [...keywords(s)].some(w => k.has(w));
  });
}
const completionWord = new RegExp(`^(?:${done.source})$`);
const commonObject = (a, b) => [...keywords(a)].some(w => !completionWord.test(w) && keywords(b).has(w));
const actions = text => Object.keys(groups).filter(key => groups[key].test(text));
const sameAction = (a, b) => actions(a).some(g => actions(b).includes(g));
const directive = text => /ください|くれ|お願い|してね|送ってね|しておいて|書く|記入|投函|提出|コピー|持って行|持ち帰|入れ|置[くい]|送[るっ]|出して/.test(text)
  && !(/ました|済み|承知|了解|ありがとう/.test(text) && !/ください|くれ|お願い|してね|送ってね|しておいて/.test(text));

// 2026-12-04 GB-422: 照合は「同じ宛先 かつ 同じ案件」に絞る。
// (1) 別チャットの発言は、人名・一般の会議語を除いた案件語が本文と共通するときだけ照合する。
// (2) 本文の差し込み欄「（〜を入れる）」は完了報告の再指示ではないので、指示文として扱わない。
const generalWords = new Set(['MTG','ミーティング','打ち合わせ','打合せ','日程','日時','別日','Meet','URL','https','http','href','matrix','beeper','local','noopener','noreferrer','target','blank','rel','com']);
export function plainText(text) {
  return String(text ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
}
function personTokens(m, ...texts) {
  const names = [];
  const raw = String(m?.text ?? '');
  for (const x of raw.matchAll(/<a\b[^>]*>([^<]+)<\/a>/gi)) names.push(x[1]);
  names.push(m?.senderName ?? '');
  for (const t of texts) for (const x of norm(plainText(t)).matchAll(/([\p{Script=Han}\p{Script=Katakana}ー]{2,6})(?=さん|様|氏|君|ちゃん|くん)/gu)) names.push(x[1]);
  const out = new Set();
  for (const n of names) {
    const nn = norm(plainText(n));
    for (const w of keywords(nn)) out.add(w);
    for (const x of nn.matchAll(/[\p{Script=Han}\p{Script=Katakana}ー]{2,}/gu)) { out.add(x[0]); for (let i = 0; i + 2 <= x[0].length; i++) out.add(x[0].slice(i, i + 2)); }
  }
  return out;
}
function caseWords(text, names) {
  return new Set([...keywords(plainText(text))].filter(w => !names.has(w) && !generalWords.has(w) && ![...names].some(n => n.length >= 2 && w.length >= 2 && (n.includes(w) || w.includes(n)))));
}
// 同じ日付（12/7 と 12月7日 は同じ）を両方が挙げていれば、同じ予定の話として案件一致に数える。
const mentionedDates = text => new Set([...norm(text).matchAll(/(?<!\d)(\d{1,2})(?:\/|月)(\d{1,2})(?!\d)/g)].map(x => `${Number(x[1])}-${Number(x[2])}`));
export function sameCase(m, draft, content) {
  const names = personTokens(m, draft, content);
  const mine = caseWords(content, names), theirs = caseWords(draft, names);
  if ([...mine].some(w => theirs.has(w))) return true;
  const theirDates = mentionedDates(draft);
  return [...mentionedDates(content)].some(d => theirDates.has(d));
}
const templateNote = /(?:入れる|入力する|記入する|貼る|貼り付ける|差し込む|挿入する|入力|記入)\s*$/;
export function stripPlaceholders(draft) {
  return String(draft ?? '').replace(/[(（]([^()（）\n]*)[)）]/g, (all, inner) => templateNote.test(inner.trim()) ? '' : all);
}

export function splitInstructions(draft) {
  return String(draft ?? '').replace(/[(（][^()（）\n]*AI[^()（）\n]*(?:代理|返信)[^()（）\n]*[)）]/gi, '')
    .split(/\r?\n|。/).map(s => s.replace(/^\s*(?:\d+[.．、)]|[・●\-])\s*/, '').trim()).filter(Boolean);
}

function dateParts(text, base) {
  const t = norm(text); const date = new Date(base); const jst = new Date(date.getTime() + 9 * 3600000);
  const y = jst.getUTCFullYear(), m = jst.getUTCMonth(), d = jst.getUTCDate();
  const stamp = offset => new Date(Date.UTC(y, m, d + offset)).toISOString().slice(0, 10);
  let day;
  const relative = t.match(/明後日|明日|今日/);
  const explicit = t.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/);
  const weekday = t.match(/([日月火水木金土])曜/);
  if (Number.isFinite(date.getTime())) {
    if (relative) day = stamp({ 今日: 0, 明日: 1, 明後日: 2 }[relative[0]]);
    else if (explicit) day = `${explicit[1] || y}-${explicit[2].padStart(2, '0')}-${explicit[3].padStart(2, '0')}`;
    else if (weekday) day = stamp(('日月火水木金土'.indexOf(weekday[1]) - jst.getUTCDay() + 7) % 7);
  }
  const time = t.match(/(?:(午前|午後)\s*)?(\d{1,2})(?:時(?:(\d{1,2})分|(半))?|:(\d{2}))/);
  return { day, time: time ? ((time[1] ? Number(time[2]) % 12 : Number(time[2])) + (time[1] === '午後' ? 12 : 0)) * 60 + Number(time[3] || time[5] || (time[4] ? 30 : 0)) : undefined };
}
function quantities(text) {
  return norm(text).split(/[、,。;\n・]|と(?=[\p{Script=Han}\p{Script=Katakana}])/u).flatMap(clause => {
    let previous = 0;
    return [...clause.matchAll(/(\d+)\s*(部数|部|枚|通|冊|個)/g)].map(m => {
      const object = clause.slice(previous, m.index); previous = m.index + m[0].length;
      return { number: Number(m[1]), unit: m[2], object };
    });
  });
}
function address(text) {
  const t = norm(text).replace(/[‐‑‒–—―−ー]/g, '-').replace(/\s/g, '');
  return { postal: t.match(/〒?(\d{3}-\d{4})/)?.[1], street: t.match(/(?:東京都|北海道|(?:京都|大阪)府|[^。、:「」]{2,3}県)[^。、「」]*?\d+(?:丁目|番地?|号|-)\d+(?:(?:番地?|号|-)[\d]+)?/)?.[0] };
}

// 2026-12-09 指示ID 20261209-2205-000-beeper-gate-fix:
// 本文中の「（2026-12-09 21:00 金さん、…）」のような、決定・記録の日時（過去の出来事）は予定・約束の日時ではない。
// 日時の食い違い照合からは外す。予定を述べる括弧（記録語がない）は外さない。
const DECISION_STAMP = /[（(][^（）()]*?(?:\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?|\d{1,2}[\/月]\d{1,2}日?|(?:午前|午後)?\d{1,2}(?:時|:\d{2}))[^（）()]*?(?:金さん|決定|記録|承認|指示)[^（）()]*?[）)]/g;
const stripDecisionStamps = text => String(text ?? '').replace(DECISION_STAMP, '');
// 「にして」は「犠牲にしていない」のような動詞の一部にも現れる。日時の語の直後（「15時にして」「明日にして」）だけ日時変更の合図とみなす。
const DATE_CHANGE_CUE = /変えて|変更|ずらして|日時は|(?:(?:午前|午後)?\d{1,2}(?:時(?:\d{1,2}分|半)?|:\d{2})|\d{1,2}[\/月]\d{1,2}日?|今日|明日|明後日|[日月火水木金土]曜日?)\s*に\s*して/;
function sameScope(a, b, kind) {
  const objects = text => {
    let value = norm(text).replace(/\s/g, '').replace(/[‐‑‒–—―−ー]/g, '-');
    if (kind === 'address') {
      const parsed = address(value);
      for (const part of Object.values(parsed)) if (part) value = value.replace(part, '');
      value = value.replace(/住所|郵便番号|訂正|正しくは|変わりました|送って|送付/g, '');
    }
    value = value.replace(/(?:\d{4}年)?\d{1,2}月\d{1,2}日|明後日|明日|今日|[日月火水木金土]曜日?|(?:午前|午後)?\d{1,2}(?:時(?:\d{1,2}分|半)?|:\d{2})|変えて|にして|変更|ずらして|日時|指定|予定/g, '');
    return keywords(value);
  };
  const x = objects(a), y = objects(b);
  // 両方とも対象名を省略した単純な日時変更は同一対象として扱う。
  // 片方だけ対象名がある場合は、別件の一般的な日時発言を流用しない。
  if (!x.size || !y.size) return !x.size && !y.size;
  return [...x].some(w => y.has(w));
}

// 2026-12-11: send-context-check の classifyMessage は、自社の別アドレス（kim@orgiast.jp など）からの
// 発言に party:'internal' を付けるが side は 'external' のまま。これを相手発言として照合すると、
// 自社側の完了報告を「相手が実施済み」と誤認して送信を止めていた。party も自社発の判定に使い、
// normalize 後も party を保持する（スプレッドで引き継ぐ）。相手（party:'external'）の照合は従来どおり。
export function normalizeHistory(messages, { chatID, chatTitle } = {}) {
  return messages.map(m => ({ ...m, chatID: m.chatID ?? chatID, chatTitle: m.chatTitle ?? chatTitle ?? chatID,
    at: m.at ?? m.timestamp, senderID: m.senderID ?? m.senderId, senderName: m.senderName ?? m.sender,
    isSender: m.isSender ?? (m.side === 'self' || m.party === 'internal'), text: m.text ?? '', attachments: m.attachments ?? [] }));
}

export function checkPreSendReply(input) {
  const previous = memo;
  memo = { normalized:new Map(), words:new Map() };
  try { return compareReply(input); }
  finally { memo = previous; }
}

function compareReply({ draft, messages = [], now = Date.now(), windowHours = 24, targetChatID, intendedChanges }) {
  const findings = [], sentences = splitInstructions(stripPlaceholders(draft));
  const end = new Date(now).getTime(), start = end - windowHours * 3600000;
  const others = normalizeHistory(messages).filter(m => !m.isSender && (!m.at || (Date.parse(m.at) >= start && Date.parse(m.at) <= end))).sort((a,b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  const readable = m => [m.text, ...m.attachments.map(a => a.description)].filter(Boolean).join('\n');
  const add = (code, sentence, m, reason, remove = false) => findings.push({ code, sentence,
    conflictWith: { chatID: m.chatID, chatTitle: m.chatTitle, at: m.at, senderName: m.senderName, text: readable(m) },
    fix: `${remove ? 'その文を削る' : '相手の発言に合わせる'}。${reason}` });
  const dateMessages = [...others].reverse().filter(m => DATE_CHANGE_CUE.test(stripDecisionStamps(readable(m))) && Object.values(dateParts(stripDecisionStamps(readable(m)), m.at || now)).some(v => v !== undefined));
  const addressMessages = [...others].reverse().filter(m => /住所は|正しくは|訂正|変わりました|〒/.test(readable(m)) && Object.values(address(readable(m))).some(Boolean));
  // 最新の同一対象は履歴の各行ではなく、下書きの文ごとに決まる。
  const scopes = sentences.map(sentence => {
    const s = norm(sentence), unstamped = stripDecisionStamps(s);
    return { sentence, s,
      date:dateMessages.find(row => sameScope(stripDecisionStamps(readable(row)), unstamped, 'date')),
      location:addressMessages.find(row => sameScope(readable(row), s, 'address')),
    };
  });
  for (const m of others) {
    const content = norm(plainText(readable(m)));
    // 別チャットの発言は、同じ案件（人名・一般語を除いた案件語が共通）のときだけ照合する。
    if (targetChatID && String(m.chatID) !== String(targetChatID) && !sameCase(m, String(draft ?? ''), content)) continue;
    // 「ここ」は画像を参照するキャプションであり、場所を読み取った説明ではない。
    // 2026-12-03 金さん判断: 未読画像で止めるのは送り先チャット自身のものだけ。別チャットの未読画像では止めない。
    const inTarget = !targetChatID || String(m.chatID) === String(targetChatID);
    if (inTarget && m.attachments.some(a => !norm(a.description) && (!norm(m.text) || /ここ.*(?:入れて|置いて)/.test(m.text)))) {
      add('UNREAD_IMAGE', '', m, `未読の画像あり: ${m.chatTitle} ${m.at} ${m.senderName}。画像を開いて説明を付けてから再チェック`);
    }
    for (const { sentence, s, date, location } of scopes) {
      const shared = commonObject(content, s);
      const committed = /しておきます/.test(content);
      if (directive(s) && shared && sameAction(content, s) && done.test(content)) add('DONE_REINSTRUCTED', sentence, m, committed ? '相手が引き受け済みです' : '相手が実施済みです', true);
      // 引受だけで対象名を省略した返答も、同系統の方法変更なら保留する。
      if (directive(s) && committed && sameAction(content, s) && (shared || keywords(content).size === 0) && /今日中|明日|窓口で|ポストで|郵便局で/.test(s)) add('METHOD_CHANGE_AFTER_COMMIT', sentence, m, `相手が引き受け済み: ${m.text}`);
      if (directive(s) && shared && /入れて|入れました|置いて|置きました|保管|置き場所|上段|下段/.test(content) && groups.place.test(s)) {
        const places = t => [...t.matchAll(/(?:[\p{Script=Han}\p{Script=Katakana}ー]{2,})(?:の(?:上段|下段))?(?=に|へ|で)|上段|下段/gu)].map(x => x[0]);
        if (/持ち帰|戻して/.test(s) || places(s).some(p => !places(content).includes(p))) add('PLACEMENT_CONFLICT', sentence, m, '記録された置き場所と異なる指示です');
      }
      if (m === date) {
        const a = dateParts(stripDecisionStamps(content), m.at || now), b = dateParts(stripDecisionStamps(s), now);
        if (['day','time'].some(k => a[k] !== undefined && b[k] !== undefined && a[k] !== b[k])) add('DATETIME_CONFLICT', sentence, m, '最新の日時指定を反映してください');
      }
      if (quantities(content).some(a => quantities(s).some(b => a.unit === b.unit && a.number !== b.number && commonObject(a.object, b.object)))) add('QUANTITY_CONFLICT', sentence, m, '相手の数量指定と異なります');
      if (m === location) {
        const a = address(content), b = address(s);
        if (['postal','street'].some(k => a[k] && b[k] && a[k] !== b[k])) add('ADDRESS_CONFLICT', sentence, m, '最新の郵便番号・住所を反映してください');
      }
    }
  }
  const declared = Array.isArray(intendedChanges) ? intendedChanges.filter(c => norm(c)) : [];
  if (!declared.length) return { ok: findings.length === 0, findings };
  const blocking = [], waived = [];
  for (const f of findings) (f.code !== 'UNREAD_IMAGE' && f.sentence && coveredByIntended(f.sentence, declared) ? waived : blocking).push(f);
  return { ok: blocking.length === 0, findings: blocking, waived };
}

const items = result => Array.isArray(result) ? result : result?.items || [];
const participants = chat => items(chat?.participants);
export async function collectBeeperContext({ chatID, now = Date.now(), windowHours = 24, api, saveDir, imageNotes = {}, targetChat }) {
  api ||= await import('../beeper-api.mjs');
  const end = new Date(now).getTime(), start = end - windowHours * 3600000;
  if (!Number.isFinite(end) || !Number.isFinite(windowHours) || windowHours <= 0) throw new Error('履歴の取得期間が不正です');
  const recent = m => { const at = Date.parse(m.timestamp ?? m.at); return Number.isFinite(at) && at >= start && at <= end; };
  async function readMessages(id) {
    const rows = [], seen = new Set(); let cursor;
    for (let page = 0; page < 100; page++) {
      const result = await api.listMessages(id, { limit: 100, direction: 'before', ...(cursor ? { cursor } : {}) });
      const batch = items(result); rows.push(...batch);
      if (!result.hasMore || batch.some(m => Date.parse(m.timestamp ?? m.at) < start)) return rows.filter(recent);
      cursor = result.oldestCursor;
      if (!cursor || seen.has(cursor)) throw new Error('Beeper履歴の続きが取得できません');
      seen.add(cursor);
    }
    throw new Error('Beeper履歴の上限を超えました');
  }
  const target = targetChat ?? await api.getChat(chatID), targetMessages = await readMessages(chatID);
  const selfIDs = new Set([...participants(target).filter(p => p.isSelf || p.isSender).map(p => p.id ?? p.senderID), ...targetMessages.filter(m => m.isSender).map(m => m.senderID)].filter(Boolean));
  // 自社bot・本人の別アカウントはチャット間の照合からだけ除き、選択済み履歴の画像判定は変えない。
  const config = JSON.parse(fs.readFileSync(new URL('../../config/internal-senders.json', import.meta.url), 'utf8'));
  const selfNames = new Set(config.selfLineDisplayNames.map(norm));
  const excludedIDs = new Set([...selfIDs, ...config.selfParticipantIDs]);
  const senderID = p => p.senderID ?? p.id;
  const senderName = p => norm(p.senderName ?? p.fullName ?? p.displayName ?? p.name);
  const sources = [...participants(target), ...targetMessages];
  // 参加者一覧だけに表示名があり、履歴では同じIDしか取れない場合もある。
  for (const p of sources) {
    if (selfNames.has(senderName(p)) && senderID(p)) excludedIDs.add(senderID(p));
  }
  const peerKeys = p => {
    const id = senderID(p), name = senderName(p);
    if (p.isSelf || p.isSender || excludedIDs.has(id) || selfNames.has(name)) return [];
    return [id, name].filter(Boolean);
  };
  const peers = new Set(sources.flatMap(peerKeys));
  const selected = [{ chat: { ...target, id: chatID }, rows: targetMessages }];
  for (const chat of items(await api.listChats({ limit: 50 }))) {
    // 過去時刻の再現でも、現在の最終活動が未来という理由で関連チャットを除外しない。
    const lastActivity = Date.parse(chat.lastActivity ?? chat.lastActivityAt ?? chat.lastMessage?.timestamp ?? chat.updatedAt);
    if (chat.id === chatID || !Number.isFinite(lastActivity) || lastActivity < start) continue;
    const detail = chat.participants ? chat : await api.getChat(chat.id);
    if (!participants(detail).some(p => peerKeys(p).some(k => peers.has(k)))) continue;
    selected.push({ chat: detail, rows: await readMessages(chat.id) });
  }
  const messages = [];
  for (const { chat, rows } of selected) for (const row of rows) {
    const m = normalizeHistory([row], { chatID: chat.id, chatTitle: chat.title ?? chat.id })[0];
    if (selfIDs.has(m.senderID)) m.isSender = true;
    m.attachments = await Promise.all(m.attachments.map(async (attachment, i) => {
      const a = { ...attachment, description: imageNotes[`${row.id}:${i}`] ?? imageNotes[row.id] ?? attachment.description };
      if (saveDir) try {
        const bytes = await api.downloadAttachment(attachment);
        const name = createHash('sha256').update(`${chat.id}\n${row.id}\n${i}`).digest('hex');
        fs.mkdirSync(saveDir, { recursive: true });
        a.savedPath = path.join(saveDir, name);
        fs.writeFileSync(a.savedPath, bytes);
      } catch { delete a.savedPath; }
      return a;
    }));
    messages.push(m);
  }
  return messages;
}

// 未知の検査と UNVERIFIED_CLAIM は、AI 宛てでも停止する。
const AI_WARNING_CODES = new Set([
  'COMPLETION_TIME_MISSING', 'EVIDENCE_TIME_MISSING', 'COMPLETION_TIME_CONTRADICTS_NUDGE',
  'DONE_REINSTRUCTED', 'METHOD_CHANGE_AFTER_COMMIT', 'PLACEMENT_CONFLICT',
  'DATETIME_CONFLICT', 'QUANTITY_CONFLICT', 'ADDRESS_CONFLICT', 'UNREAD_IMAGE',
  'EMPTY_ACK_REPLY', 'INTERIM_NO_PROMISE',
]);

export function isAiRecipient(ids, routesConfig) {
  try {
    const { aiChats } = routesConfig === undefined ? loadRoutes() : routesConfig;
    return Array.isArray(aiChats) && aiChats.every(id => typeof id === 'string' && id.length > 0)
      && ids.some(id => aiChats.includes(id));
  } catch { return false; }
}

// extraFindings: 入口（CLI など）が本文そのものを検査した結果（UNVERIFIED_CLAIM など）。AI 宛てでも止める。
export function checkRecipientReply({ channel, chatID, roomID, routesConfig, direct = false, extraFindings = [], ...input }) {
  const ai = channel === 'beeper' && isAiRecipient([chatID, roomID], routesConfig);
  // ローカルIDで取得した履歴にもルームIDが付くことがある。宛先自身の画像を照合対象に残す。
  if (ai && direct && roomID && roomID !== chatID) {
    input.messages = input.messages.map(m => m.chatID === roomID ? { ...m, chatID } : m);
  }
  const result = checkPreSendReply(input);
  result.recipient = ai ? 'ai' : 'human';
  // 直接呼び出し（自動送信の経路）は従来どおり履歴照合だけ。断定と最初の一文の検査は CLI の経路だけで足す。
  if (!direct) {
    result.findings.push(...extraFindings);
    const first = checkFirstSentenceAnswer({ ...input, targetChatID: roomID || chatID });
    result.findings.push(...first.findings);
    for (const f of checkCompletionTime({ text: input.draft, messages: input.messages, now: input.now })) {
      if (f.severity === 'warning' && !ai) (result.warnings ??= []).push(f);
      else result.findings.push(f);
    }
  }
  if (ai) {
    result.warnings = result.findings.filter(f => AI_WARNING_CODES.has(f.code));
    result.findings = result.findings.filter(f => !AI_WARNING_CODES.has(f.code));
  }
  result.ok = result.findings.length === 0;
  return result;
}

export async function checkBeeperReply({ draft, intendedChanges, collectBeeperContext: collect = collectBeeperContext,
  routesConfig, direct = true, extraFindings, ...options }) {
  const { chatID, now } = options;
  const api = options.api ?? (collect === collectBeeperContext ? await import('../beeper-api.mjs') : undefined);
  // ルームIDを引けなければ指定IDだけで AI 宛てかを判定する。履歴の取得側は従来どおり、相手の情報が取れなければ失敗で止める。
  let targetChat;
  try { targetChat = await api?.getChat(chatID) ?? undefined; } catch { targetChat = undefined; }
  const messages = await collect({ ...options, api, ...(targetChat ? { targetChat } : {}) });
  // CLI は関連チャットも従来どおり全件照合し、直接呼び出しでは案件を絞る。
  return checkRecipientReply({ channel: 'beeper', chatID, roomID: targetChat?.id, routesConfig, direct, extraFindings,
    draft, now, messages, intendedChanges, targetChatID: direct ? chatID : undefined,
    windowHours: direct ? undefined : options.windowHours });
}
export function assertReplyCheck(result) {
  if (!result?.ok) throw Object.assign(new Error(`送信前照合で停止: ${JSON.stringify(result?.findings || [])}`), { code: 'PRE_SEND_REPLY_BLOCKED', exitCode: 4, findings: result?.findings });
  return result;
}

export async function checkChannelReply({ channel, target, draft, messages, now, ...options }) {
  if (channel === 'beeper') return checkBeeperReply({ chatID: target, draft, now, ...options });
  if (!messages) {
    // send-context-check との import 循環を作らないため、履歴取得は呼び出し側から渡す
    if (typeof options.fetchHistory !== 'function') throw Object.assign(new Error('送信前照合: 履歴を読めません（messages か fetchHistory を渡してください）'), { code: 'PRE_SEND_REPLY_BLOCKED', exitCode: 4 });
    messages = (await options.fetchHistory(channel, target, options)).messages;
  }
  const notes = options.imageNotes || {};
  const normalized = normalizeHistory(messages, { chatID: target }).map(m => ({ ...m,
    attachments: m.attachments.map((a, i) => ({ ...a, description: notes[`${m.id}:${i}`] ?? notes[m.id] ?? a.description })) }));
  return checkPreSendReply({ draft, now, messages: normalized, intendedChanges: options.intendedChanges });
}
