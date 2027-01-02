import { checkCompletionTime } from './completion-time-check.mjs';
import { inboundKind, isOwnMessage } from './newer-inbound.mjs';
// 送信前の8項目。外部I/Oを持たず、取得不能と空の履歴を区別する。
export const normalizeSubject = value => String(value ?? '').normalize('NFKC').replace(/(?:(?:re|fwd?)\s*:|\s)/gi, '').toLowerCase();
export const addresses = value => (Array.isArray(value) ? value : [value]).flatMap(v => String(v ?? '').split(/[,;]+/)).map(v => (v.match(/<([^>]+)>/)?.[1] || v).trim().toLowerCase()).filter(Boolean);
const personalOrInternal = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.co.jp', 'ymail.ne.jp', 'icloud.com', 'me.com', 'outlook.com',
  'outlook.jp', 'hotmail.com', 'hotmail.co.jp', 'live.jp', 'live.com', 'msn.com', 'aol.com', 'nifty.com',
  'docomo.ne.jp', 'ezweb.ne.jp', 'au.com', 'softbank.ne.jp', 'i.softbank.jp', 'proton.me', 'protonmail.com', 'orgiast.jp',
]);
export function orgDomains(value) {
  const domains = new Set();
  for (const address of addresses(value)) {
    const domain = address.match(/^[^\s@]+@([\w-]+(?:\.[\w-]+)+)$/)?.[1];
    if (domain && !personalOrInternal.has(domain)) domains.add(domain);
  }
  return domains;
}
export function stripSalutation(text) {
  const lines = String(text ?? '').trim().split(/\r?\n/);
  let start = lines.findIndex(line => /^\s*(?:いつもお世話に|お世話になっております|お世話になります)/.test(line));
  if (start < 0) {
    start = 0;
    while (start < lines.length) {
      const line = lines[start].trim();
      if (line && !/(?:様|御中|さん)$/.test(line)
        && !/^[^、。！？]*(?:株式会社|有限会社|合同会社|合資会社|一般社団法人|（株）|\(株\)|㈱)[^、。！？]*$/.test(line)) break;
      start++;
    }
  }
  return lines.slice(start).join('\n').trim();
}
// required: 常に照合。optional: readerを持たない経路だけ警告、readerの取得失敗は停止。
// LINEはSupabase、BeeperはローカルAPIの履歴readerが既に存在するため、未対応と決めつけない。
const commonSupport = { sentHistory: 'required', recentSent: 'required', followupLedger: 'required', scheduledSends: 'required', otherPcState: 'required', directives: 'required', calendarEvents: 'required', requiredCc: 'required', draftReadAt: 'required' };
export const CHANNEL_ITEM_SUPPORT = Object.freeze({
  gmail: Object.freeze({ ...commonSupport, otherDrafts: 'required', threadMessages: 'required' }),
  discord: Object.freeze({ ...commonSupport, otherDrafts: 'unsupported', otherPcState: 'unsupported', threadMessages: 'required' }),
  line: Object.freeze({ ...commonSupport, otherDrafts: 'unsupported', otherPcState: 'unsupported', threadMessages: 'optional', draftReadAt: 'optional' }),
  beeper: Object.freeze({ ...commonSupport, otherDrafts: 'unsupported', otherPcState: 'unsupported', threadMessages: 'optional', draftReadAt: 'optional' }),
});
export const CONSISTENCY_ITEM = Object.freeze({ sentHistory: 1, followupLedger: 1, scheduledSends: 2, otherDrafts: 2, otherPcState: 2, calendarEvents: 3, requiredCc: 3, directives: 5, threadMessages: 7, draftReadAt: 7, recentSent: 8 });
const sameTo = (a, b) => addresses(a).some(v => addresses(b).includes(v));
const bodyOf = row => String(row.text ?? row.body ?? '');
const atOf = row => Date.parse(row.at ?? row.sentAt ?? row.timestamp ?? '');
export function similarity(a, b) {
  const grams = s => { const t = String(s).normalize('NFKC').replace(/\s/g, ''); return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2))); };
  if (!a || !b) return 0;
  if (a === b) return 1;
  const x = grams(a), y = grams(b);
  return x.size + y.size ? 2 * [...x].filter(g => y.has(g)).length / (x.size + y.size) : 0;
}
export const sameBody = (a, b) => similarity(a, b) >= .8;
export function datesIn(text, now, futureYear = false) {
  const year = new Date(Number(now) + 9 * 3600000).getUTCFullYear();
  const re = /(?:(\d{4})[\/年-])?(\d{1,2})[\/月-](\d{1,2})(?:日)?(?:\s*[（(]?([日月火水木金土])(?:曜日|曜)?[）)]?)?(?:\s*(\d{1,2})(?::|時)(\d{1,2})?(?:分)?)?/g;
  return [...String(text).matchAll(re)].flatMap(m => {
    const make = y => Date.UTC(y, +m[2] - 1, +m[3], +(m[5] || 0) - 9, +(m[6] || 0));
    let y = +(m[1] || year);
    if (!m[1]) {
      const candidates = [year - 1, year, year + 1];
      y = futureYear ? candidates.filter(v => make(v) + 86400000 > +now).sort((a,b) => make(a)-make(b))[0] : candidates.sort((a,b) => Math.abs(make(a)-now)-Math.abs(make(b)-now))[0];
    }
    const at = make(y), local = new Date(at + 9 * 3600000);
    if (local.getUTCMonth() !== +m[2] - 1 || local.getUTCDate() !== +m[3]) return [];
    return [{ at, raw: m[0], weekday: m[4], actualWeekday: '日月火水木金土'[local.getUTCDay()], timed: Boolean(m[5]), key: `${+m[2]}/${+m[3]}` }];
  });
}
function facts(text, now) {
  return {
    date: datesIn(text, now).map(d => d.key),
    time: [...text.matchAll(/(\d{1,2})(?::|時)(\d{1,2})?(?:分)?/g)].map(m => `${+m[1]}:${+(m[2] || 0)}`),
    amount: [...text.matchAll(/([\d,]+(?:\.\d+)?)(万)?円/g)].map(m => String(Number(m[1].replace(/,/g,'')) * (m[2] ? 10000 : 1))),
    quantity: [...text.matchAll(/(\d+)\s*(個|名|人|台|本|枚|件)/g)].map(m => `${+m[1]}${m[2]}`),
  };
}
function conflict(a, b, now) {
  const x = facts(a, now), y = facts(b, now);
  return Object.keys(x).filter(k => x[k].length && y[k].length && x[k].some(v => !y[k].includes(v)));
}
// チャット系DMは1つの履歴に別件が混ざるため、話題のアンカーで比べる相手を絞る。
const KATAKANA_STOPWORDS = new Set(['ドキュメント', 'メール', 'メッセージ', 'ファイル', 'フォルダ', 'リンク', 'チャット', 'スプレッドシート', 'シート', 'データ', 'スケジュール', 'チェック', 'テスト', 'ツール', 'セッション', 'レーン', 'アカウント', 'ブラウザ', 'ログイン', 'マイページ',
  // 会社名・サービス名・一般語は話題の手がかりにならない（2026-11-30: スタッフ・アイミツだけで別案件が同話題判定された実害）
  'スタッフ', 'アイミツ', 'オージャスト', 'イベント', 'ブース', 'サービス', 'プラン', 'アプリ', 'サイト', 'ページ', 'フォーム', 'リスト', 'レンタル', 'メンバー', 'チーム', 'ボット', 'コピー', 'スマホ', 'オンライン', 'スマートフォン', 'アシスタント', 'クライアント', 'プロジェクト', 'タスク', 'メモ', 'レポート', 'グループ', 'ライン', 'ドライブ', 'カレンダー', 'ミーティング', 'オフィス',
	  // 一般語で別案件の話題一致を招くもの（2026-11-30: ビッグ・ホール等がビッグパレット等の一部として誤検出）
	  'ホール', 'ネット', 'グレー', 'ビッグ', 'ホテル', 'パート', 'アルバイト']);
// カタカナ語のうち、長い複合語の先頭部分として現れることが多いもの。
// 本文に「ビッグパレット」のような長いカタカナ語が含まれる場合、先頭一致する短いカタカナ語（ビッグ）は
// 話題アンカーから除外する（sameTopic が別件どうしを同一話題と誤判定するのを防ぐ）。
const KATAKANA_PREFIX_STOPWORDS = new Set([
  'ビッグ', 'ホール', 'ネット', 'ホテル', 'グレー', 'パート',
]);
// 2026-12-06 t1896u: 「ID」「JST」だけの一致で別件を同話題と判定していたため追加。
const LATIN_STOPWORDS = new Set(['AI', 'PR', 'DM', 'URL', 'PC', 'OK', 'CC', 'PDF', 'ID', 'JST', 'UTC', 'API', 'CLI', 'MCP', 'LLM', 'CSV']);
// 社内チャットの本文は「佐藤さん、」のように宛名で始まるため、宛名は同じ相手との全メッセージで共通となり話題を絞れない。
// 先頭の宛名だけを取り除いてから抽出する（1回だけ・先頭だけ。途中の「○○様」は従来どおりアンカーにする）。
// 様/さんの直後に区切り（空白・読点・カンマ・句点）か文末が続くときだけ宛名とみなす。
// そうしないと「センコー様の打合せは…」のように冒頭の案件名＋様まで剥がれて、同話題の比較自体が消える。
const LEADING_SALUTATION = /^\s*[^\s、。,]{1,12}(?:様|さん)(?=[\s、,。]|$)/u;
export function topicAnchors(text) {
  const t = String(text ?? '').normalize('NFKC').replace(LEADING_SALUTATION, '');
  const anchors = new Set();
  for (const m of t.matchAll(/\b\d{6}[A-Z]{3}\b/g)) anchors.add(m[0]);
  for (const m of t.matchAll(/([一-龠々ァ-ヶー]{2,})(?:様|さん)/g)) anchors.add(m[1]);
  for (const m of t.matchAll(/株式会社([^\s、。]{2,})/g)) anchors.add(m[1]);
  for (const m of t.matchAll(/([^\s、。]{2,})株式会社/g)) anchors.add(m[1]);
  const katakanaTokens = [...t.matchAll(/[ァ-ヶー]{3,}/g)].map(m => m[0]);
  for (const token of katakanaTokens) {
    if (KATAKANA_STOPWORDS.has(token)) continue;
    if (KATAKANA_PREFIX_STOPWORDS.has(token)) continue;
    // Remove short katakana tokens that are a prefix of a longer katakana token
    // in the same text (e.g. 'ビッグ' when 'ビッグパレット' is also present).
    if (token.length < 4 && katakanaTokens.some(other => other.length > token.length && other.startsWith(token))) continue;
    anchors.add(token);
  }
  const outsideUrls = t.replace(/https?:\/\/\S+/g, '');
  for (const m of outsideUrls.matchAll(/\b[A-Z]{2,}[A-Za-z0-9]*\b/g)) if (!LATIN_STOPWORDS.has(m[0])) anchors.add(m[0]);
  return anchors;
}
export function sameTopic(a, b) {
  const x = topicAnchors(a);
  return [...topicAnchors(b)].some(v => x.has(v));
}
export function checkSendConsistency(input = {}, opts = input.opts || {}) {
  const findings = [], now = new Date(input.now ?? Date.now()).getTime(), text = String(input.text ?? '');
  const add = (code, item, where, expected, actual, message = code, extra = {}) => findings.push({ code, item, where, expected, actual, message, ...extra });
  for (const f of checkCompletionTime({ text, messages: input.threadMessages, now })) {
    const severity = opts.aiBodyHash ? 'warning' : f.severity;
    add(f.code, 7, f.sentence, '完了時刻の明記', f.fix, f.message, severity ? { severity } : {});
  }
  for (const field of input.unverified || []) {
    add(`UNVERIFIED_${field}`, CONSISTENCY_ITEM[field] || 3, field, '照合済み', '取得不能', '実装済みの読み取りに失敗したため停止');
  }
  for (const field of input.degraded || []) add(`DEGRADED_${field}`, CONSISTENCY_ITEM[field] || 3, field, '照合済み', '取得が時間切れ', `未確認: ${field}（取得が時間切れ。他の重複照合は実施済み）`, { severity: 'warning' });
  for (const item of input.unavailable || []) {
    const field = item.field || 'Gmail';
    add(`UNAVAILABLE_${field}`, CONSISTENCY_ITEM[field] || 3, `${item.account ? `${item.account} ` : ''}${field}`, '照合済み', item.reason, `この席では取得できません: ${item.reason}`, { severity: 'warning' });
  }
  for (const field of input.unsupported || []) {
    // Windowsタスクが存在しない席でも、予約台帳の読み取り失敗は別途停止する。
    if (field === 'scheduledSends') {
      add('UNSUPPORTED_scheduledSends', 2, field, '照合済み', '読み取り未対応', '未確認: scheduledSends（この席にWindowsタスクスケジューラが無い）', { severity:'warning' });
      continue;
    }
    const support = CHANNEL_ITEM_SUPPORT[input.channel]?.[field];
    const warning = support === 'optional' || support === 'unsupported';
    add(`${warning ? 'UNSUPPORTED' : 'UNVERIFIED'}_${field}`, CONSISTENCY_ITEM[field] || 3, field, '照合済み', '読み取り未対応', `未確認: ${field}（${input.channel}は読み取り未対応）`, warning ? { severity: 'warning' } : {});
  }
  const subjectMatches = row => Boolean(normalizeSubject(input.subject)) && normalizeSubject(row.subject) === normalizeSubject(input.subject);
  const readAt = Date.parse(input.draftReadAt);
  const unseenSubject = (row, at) => !(readAt > at && readAt <= now)
    && (subjectMatches(row) || (normalizeSubject(input.subject) && input.subjectHash && row.subjectHash === input.subjectHash));
  // 時刻不明でも件名一致は止める。本文・ID等の照合期間は変えない。
  const inWindow = (at, windowMs, subjectOnlyMatch) => Number.isFinite(at)
    ? at <= now && now - at <= windowMs
    : subjectOnlyMatch;
  const inboundAfter = row => {
    if (input.channel !== 'gmail' || !input.threadId || row.threadId !== input.threadId) return false;
    const inThread = message => message.threadId === input.threadId && (!message.account || !input.account || message.account === input.account);
    if (!inThread(row)) return false;
    const sentAt = atOf(row);
    const isSelf = message => message.side === 'self' || message.isSelf === true || message.isSender === true || message.direction === 'outbound';
    const messages = (input.threadMessages || []).filter(inThread);
    const sentTimes = [sentAt, ...messages.filter(isSelf).map(atOf), ...(input.sentHistory || []).filter(inThread).map(atOf)];
    if (sentTimes.some(at => !Number.isFinite(at) || at > now)) return false;
    const lastSentAt = Math.max(...sentTimes);
    return messages.some(message => !isSelf(message) && message.side === 'external'
      && sameTo(message.sender, input.to) && atOf(message) > lastSentAt && atOf(message) <= now);
  };
  const dedupeKey = typeof input.dedupeKey === 'string' && input.dedupeKey.length > 0 ? input.dedupeKey : undefined;
  // 個別の重複キーがある定型通知でも、同文の再送は止める。台帳には本文を残さない。
  const exactAiBody = row => Boolean(opts.aiBodyHash && text && (row.bodyHash === opts.aiBodyHash || bodyOf(row) === text));
  const recipients = mail => new Set([...addresses(mail.to), ...addresses(mail.cc)]);
  const current = recipients(input), domains = orgDomains([...current]);
  const body = stripSalutation(text), reported = new Set();
  function checkOrganization(row, windowMs) {
    if (input.threadId && row.threadId === input.threadId) return;
    if (!domains.size || !inWindow(atOf(row), windowMs, false) || (row.id && reported.has(row.id))) return;
    const previous = recipients(row);
    if (previous.size === current.size && [...previous].every(address => current.has(address))) return;
    const domain = [...orgDomains([...previous])].find(d => domains.has(d));
    if (!domain || !(subjectMatches(row) || sameBody(body, stripSalutation(bodyOf(row))))) return;
    if (row.id) reported.add(row.id);
    const where = [row.at ?? row.sentAt ?? row.timestamp, row.to, row.subject || row.id].join(' ');
    add('DUP_SAME_ORG', 1, where, '未送信', row.subject || row.id,
      `同じ会社（@${domain}）へ同じ用件を別の宛先（${row.to}）で送信済みです。宛先の変更なら、先に送った分の扱いを金さんに確認してください（両方送るには明示の承認が必要）`);
  }
  for (const row of input.recentSent || []) {
    checkOrganization(row, 600000);
    const at = atOf(row);
    const dedupeMatch = dedupeKey ? row.dedupeKey === dedupeKey : false;
    if (now >= at && now - at <= 600000 && ((input.draftId && row.draftId === input.draftId) || (sameTo(input.to, row.to) && (exactAiBody(row) || dedupeMatch || (!dedupeKey && (subjectMatches(row) || (normalizeSubject(input.subject) && input.subjectHash && row.subjectHash === input.subjectHash) || sameBody(text, bodyOf(row)))))))) add('DUP_SENT_BY_USER', 8, `${row.at || row.sentAt} From: ${row.sender || row.from || row.account || '不明'}`, '未送信', row.subject || row.draftId || row.subjectHash, '直前10分に同じ宛先・件名が送信済みです');
  }
  for (const row of input.sentHistory || []) {
    checkOrganization(row, 14 * 86400000);
    const duplicateId = input.draftId && row.draftId === input.draftId;
    const at = atOf(row);
    const dedupeMatch = dedupeKey ? row.dedupeKey === dedupeKey : false;
    const similarBody = sameBody(text,bodyOf(row));
    const subjectOnlyMatch = !dedupeKey && unseenSubject(row, at) && !inboundAfter(row);
    const recent = inWindow(at, 14*86400000, subjectOnlyMatch);
    if (duplicateId || (recent && sameTo(input.to,row.to) && (exactAiBody(row) || dedupeMatch || (!dedupeKey && (similarBody || subjectOnlyMatch))))) add('DUP_ALREADY_SENT',1,row.where || row.account || row.draftId || row.at,'未送信',row.subject || row.draftId || bodyOf(row),'同じ用件を送信済み');
  }
  for (const row of input.scheduledSends || []) if (!['sent','done','completed','送信済み','完了'].includes(row.status) && ((input.draftId && row.draftId === input.draftId) || (sameTo(input.to,row.to) && subjectMatches(row)))) add('DUP_SCHEDULED',2,row.where || row.path || row.draftId,'送信予定なし',row.subject || row.draftId,'別の送信予定が残っています');
  for (const row of input.otherDrafts || []) if (!(input.draftId && row.draftId === input.draftId && (!row.account || !input.account || row.account === input.account)) && sameTo(input.to,row.to) && subjectMatches(row)) add('DUP_OTHER_DRAFT',2,row.where || row.account || row.draftId,'他の下書きなし',row.draftId,'同じ用件の下書きが残っています');
  for (const line of text.split(/\r?\n/)) {
    for (const d of datesIn(line, now, true)) if (d.weekday && d.weekday !== d.actualWeekday) add('DATE_WEEKDAY_MISMATCH',3,line,d.actualWeekday,d.weekday,'日付と曜日が不一致');
    for (const sentence of line.split(/[。？?！!\r]/)) {
      if (!/候補|締切|〆切|期限|まで|開催|日程|ご都合/.test(sentence) ||
          /いただいた|送付した|ありがとう|先日|過ぎて|過ぎた|超過|遅れて/.test(sentence)) continue;
      let offset = 0;
      for (const d of datesIn(sentence, now)) {
        offset = sentence.indexOf(d.raw, offset) + d.raw.length;
        const after = sentence.slice(offset).trimStart();
        if (/^(?:入社|付|発行|取得|受領|時点|現在|以降|から|に[^、,。\d\s]{0,24}?(?:ました|でした|した|った|いた|んだ|けた|れた|えた)(?=$|[、,のでがとこも]))/.test(after)) continue;
        if ((d.timed ? d.at : d.at + 86400000) <= now) add('DATE_PAST',6,sentence,'未来の日付',d.raw,'期日が過ぎています');
      }
    }
  }
  const names = Array.isArray(input.knownNames) ? input.knownNames : Object.values(input.knownNames || {}).flat();
  const nameKey = v => String(v).replace(/[\s　様]/g,'');
  // 表示名の先頭の【…】・[…]・［…］タグを取り除く。
  const stripBracketTag = v => String(v).trim().replace(/^(?:【[^【】]+】|\[[^\[\]]+\]|［[^［］]+］)/u, '').trim();
  const nameMatches = (salutation, known) => {
    const actual = nameKey(salutation), expected = nameKey(known);
    const noTag = stripBracketTag(known);
    const surname = noTag.match(/^([一-龠々]{1,4})[ \u3000]+[一-龠々]{1,4}(?:様)?$/u)?.[1];
    // 表示名が「株式会社イベント21グエン カン リン」のように会社名＋氏名になっている場合は、氏名部分の完全一致だけ許す。
    const companyPrefixed = actual.length >= 3 && expected.length > actual.length && expected.endsWith(actual)
      && /(株式会社|有限会社|合同会社|一般社団法人|一般財団法人|[（(]株[)）]|[（(]有[)）])/u.test(expected.slice(0, -actual.length));
    // 姓名の間に空白が無い表示名（例: 上原佳純）で、宛名が先頭2〜4字の漢字と一致し、
    // かつ表示名の漢字部分が4〜6字なら姓として一致扱い。宛名が1字だけの場合は一致扱いにしない。
    const cjkNoSpaceMatch = /^[一-龠々]{2,4}$/u.test(actual)
      && /^[一-龠々]{4,6}$/u.test(noTag)
      && noTag.startsWith(actual);
    return actual === expected || actual === nameKey(noTag)
      || actual === surname || companyPrefixed || cjkNoSpaceMatch;
  };
  // Only a short, standalone salutation is an addressee. A sentence that happens
  // to mention "...様" (for example a payer's name) must not become a name check.
  for (const m of text.matchAll(/^\s*([^\n、。]{1,20}?)\s*様\s*[、。]?\s*$/gm)) if (names.length && !names.some(n => nameMatches(m[1], n))) add('NAME_MISMATCH',3,m[0],names.join('／'),m[1],'宛名が過去の氏名と不一致');
  for (const cc of addresses(input.requiredCc)) if (!addresses(input.cc).includes(cc)) add('CC_MISSING',3,'CC',cc,addresses(input.cc).join(',') || 'なし','必須CCがありません');
  for (const event of input.calendarEvents || []) {
    if (!(event.sameCase || (event.caseId && event.caseId === input.caseId) || (event.subject && normalizeSubject(event.subject) === normalizeSubject(input.subject)))) continue;
    const eventText = event.text || event.start?.dateTime || event.start?.date || event.start || '';
    if (conflict(text,eventText,now).length) add('CAL_MISMATCH',3,`${event.summary || event.subject}: ${eventText}\n本文: ${text}`,eventText,text,'同じ案件の予定と不一致');
  }
  const scoped = ['isGroup', 'addresseeIds', 'aiChat', 'ignoreSenderIds'].some(key => input[key] !== undefined);
  for (const row of input.threadMessages || []) {
    const body = bodyOf(row), self = isOwnMessage(row);
    const chatTopicFilter = ['discord', 'line', 'beeper'].includes(input.channel);
    const declaredChange = Array.isArray(input.intendedChanges) && input.intendedChanges.length > 0;
    if (self && !declaredChange && !/変更|訂正|改めて/.test(text) && (!chatTopicFilter || (sameTopic(body, text) && !body.startsWith('おはようございます。毎日の業務状況報告です。'))) && conflict(body,text,now).length) add('CONTRADICTS_PAST',4,`過去: ${body}\n本文: ${text}`,body,text,'変更の説明がありません');
    const kind = scoped ? inboundKind(row, input.draftReadAt, input)
      : (!self && atOf(row) > readAt ? 'blocking' : null);
    if (kind) {
      const timestamp = row.at || row.timestamp || (scoped ? row.ts : undefined);
      if (kind === 'others') add('INBOUND_NEWER_OTHER',7,body,input.draftReadAt,timestamp,'停止対象外の新着があります',{severity:'warning'});
      else add('INBOUND_NEWER',7,body,input.draftReadAt,timestamp,'下書き確認後に新着があります');
      if (conflict(body,text,now).length) add('INBOUND_CONFLICT',7,`新着: ${body}\n本文: ${text}`,body,text,'新着と本文が不一致');
    }
  }
  for (const d of input.directives || []) if (!d.since || Date.parse(d.since) <= now) {
    try { const match = text.match(new RegExp(d.pattern,'mu')); if (match) add('DIRECTIVE_NOT_APPLIED',5,match[0],d.message,'注記が残存',d.message); }
    catch { add('UNVERIFIED_directives',5,d.id,'有効な正規表現',d.pattern,'指示設定が不正'); }
  }
  return { ok: !findings.some(f => f.severity !== 'warning'), findings };
}
export function formatConsistencyFindings(findings) {
  return ['送信前の整合性チェック: 送信を止めました', ...findings.map(f => `(${f.item}) 食い違い: ${String(f.where).replace(/\r?\n/g,' / ')} 期待=${f.expected} 実際=${f.actual} [${f.code}${f.severity === 'warning' ? ' 警告' : ''}]`)].join('\n');
}
