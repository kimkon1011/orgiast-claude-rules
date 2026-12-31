const DAY = 86_400_000;
const ASK = /(教えて|ご連絡|お知らせ|ご回答|ご返信|お聞かせ)(ください|いただけ|願いま|いただきたく)|いかがでしょうか|ご都合はいかがで|可否をご|までにご返信/;
const KINDS = {
  date: /いつ頃|時期|目安|納期|日程|期日|何日|スケジュール/,
  amount: /金額|費用|価格|見積|数量|何個|何点|台数|人数/,
  yesno: /可否|可能でしょうか|ご対応いただけ|よろしいでしょうか|差し支え/,
};
const ACK = /確認(して|のうえ|次第)[^。]{0,20}(ご連絡|ご回答|お返事|ご報告)|追って(ご連絡|ご案内|ご報告)|少々お待ち|今しばらくお待ち|折り返し(ご連絡|ご案内)|取り急ぎ(受領|御礼|ご連絡)|受領(いたしました|しました)|承知(いたしました|しました)/;
const ANSWER = {
  date: /\d{1,2}月\d{1,2}日|\d{4}[-/]\d{1,2}[-/]\d{1,2}|今週|来週|再来週|今月|来月|月末|年内|年明け|\d+(営業)?日(以内|後|中|程度|ほど)|\d{1,2}時/,
  amount: /\d[\d,]*\s*(円|個|点|枚|本|台|名|人|件|%)/,
  yesno: /可能です|対応(いた)?します|承ります|お受けし|実施します|難しいです|できかねます|不可|お断り/,
};

function content(body) {
  const lines = [];
  for (const line of String(body ?? '').split(/\r?\n/)) {
    if (/^\s*(?:-{2,}\s*(?:Original|元のメッセージ)|＝{5,}|-{5,}|--\s*$)/i.test(line)) break;
    if (!/^\s*>/.test(line)) lines.push(line);
  }
  return lines.join('\n').trim();
}

export function extractAskItems(body) {
  const items = [];
  for (const sentence of content(body).split(/[。\n]/)) {
    if (!ASK.test(sentence)) continue;
    // 配信停止を希望する人だけへの定型案内。別の質問や配信継続の可否確認は残す。
    if (/^\s*※?\s*今後このようなご案内が不要な場合は、?お手数ですがその旨ご返信ください\s*$/.test(sentence)) continue;
    const kind = Object.keys(KINDS).find(k => KINDS[k].test(sentence)) ?? 'free';
    items.push({ kind, text: sentence.trim().replace(/\s+/g, ' ').slice(0, 120) });
    if (items.length === 5) break;
  }
  return items;
}

// 日付だけの期限は日本時間の当日末まで有効。
export function parseExplicitDue(body, sentAt) {
  const sent = +new Date(sentAt);
  const year = new Date(sent + 9 * 3600000).getUTCFullYear();
  let earliest = Infinity;
  const dates = /(?:(\d{4})[-/](\d{1,2})[-/](\d{1,2})|(\d{1,2})月(\d{1,2})日)まで/g;
  for (const [, y, m, d, month, day] of content(body).matchAll(dates)) {
    const mm = Number(m ?? month), dd = Number(d ?? day);
    let yyyy = Number(y ?? year);
    const end = () => Date.UTC(yyyy, mm - 1, dd, 14, 59, 59, 999);
    if (!y && end() < sent) yyyy++;
    const at = end();
    const date = new Date(at);
    if (date.getUTCMonth() === mm - 1 && date.getUTCDate() === dd && at >= sent) {
      earliest = Math.min(earliest, at);
    }
  }
  return Number.isFinite(earliest) ? new Date(earliest).toISOString() : null;
}

export function classifyReply(body, askItems) {
  const text = content(body);
  if (askItems.some(({ kind }) => kind === 'free' ? text.length >= 60 : ANSWER[kind].test(text))) return 'answered';
  return ACK.test(text) ? 'ack-only' : 'unrelated';
}

export function evaluate({ sentAt, askItems, replies = [], dueDays = 3, explicitDue = null, now = Date.now() }) {
  const sent = +new Date(sentAt);
  const dueAt = explicitDue ?? new Date(sent + dueDays * DAY).toISOString();
  const statuses = replies.map(r => classifyReply(r.body, askItems));
  const status = !askItems.length ? 'none' : !statuses.length ? 'no-reply'
    : statuses.includes('answered') ? 'answered' : 'pending';
  return {
    status, dueAt, overdue: status === 'pending' && +new Date(now) > Date.parse(dueAt),
    elapsedDays: Math.floor((+new Date(now) - sent) / DAY),
    lastReplyStatus: statuses.at(-1) ?? null,
  };
}
