import { createHash } from 'node:crypto';

const patterns = {
  zoom: /https?:\/\/(?:[\w-]+\.)*zoom\.us\/j\/(\d+)(?:\?pwd=[a-zA-Z0-9.]+)?/g,
  meet: /https?:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/g,
  teams: /https?:\/\/teams\.microsoft\.com\/l\/meetup-join\/[a-zA-Z0-9%._~/?=&:+@!-]+/g,
  webex: /https?:\/\/(?:[\w-]+\.)+webex\.com\/[a-zA-Z0-9%._~/?=&:+@!-]+/g,
};

export function extractMeetingLinks(text) {
  const links = new Map();
  for (const [service, pattern] of Object.entries(patterns)) {
    for (const [url, code] of text.matchAll(pattern)) {
      // Teams/Webex は URL 自体が識別情報なので、ログにも使えるようハッシュ化。
      const key = service + ':' + (code || createHash('sha256').update(url).digest('hex'));
      if (!links.has(key)) links.set(key, { key, url });
    }
  }
  return [...links.values()];
}

const dayMs = 86400000;
const jst = time => new Date(new Date(time).getTime() + 9 * 3600000);

export function extractEventDates(text, { now = new Date() } = {}) {
  const dates = new Map();
  const offsets = { 今日: 0, 明日: 1, 明後日: 2 };
  const pattern = /(?<!\d)(?:(\d{1,2})月(\d{1,2})日|(\d{1,2})\/(\d{1,2})(?!\d))|今日|明日|明後日/g;
  for (const [word, monthJP, dayJP, monthSlash, daySlash] of text.matchAll(pattern)) {
    const m = monthJP || monthSlash, d = dayJP || daySlash;
    const date = m ? new Date(Date.UTC(2000, Number(m) - 1, Number(d))) : jst(+new Date(now) + offsets[word] * dayMs);
    const month = date.getUTCMonth() + 1, day = date.getUTCDate();
    if (m && (month !== Number(m) || day !== Number(d))) continue;
    dates.set(month + '/' + day, { month, day });
  }
  return [...dates.values()];
}

export function dateSearchQueries({ month, day }) {
  return [month + '月' + day + '日', month + '/' + day];
}

export async function findExistingMeetingLinks({ text, now = new Date(), searchMessages,
  selfSenderIDs = [], fuwaSenderPrefix, maxPages = 5, lookbackDays = 90 }) {
  const dates = extractEventDates(text, { now });
  const queries = dates.flatMap(dateSearchQueries);
  const nowMs = +new Date(now);
  const cutoff = nowMs - lookbackDays * dayMs;
  const links = [], seen = new Set();
  let pages = 0, complete = true;
  for (const query of queries) {
    const cursors = new Set();
    let cursor, finished = false;
    for (let i = 0; i < maxPages; i++) {
      const page = await searchMessages({ query, limit: 20, cursor, direction: cursor ? 'before' : undefined });
      pages++;
      for (const msg of page.items) {
        if (msg.isSender || selfSenderIDs.includes(msg.senderID) ||
            (fuwaSenderPrefix && msg.senderID?.startsWith(fuwaSenderPrefix))) continue;
        const postedAt = Date.parse(msg.timestamp);
        if (!(postedAt >= cutoff && postedAt <= nowMs)) continue;
        const body = msg.text || '';
        const sameDay = extractEventDates(body, { now: msg.timestamp })
          .some(day => dates.some(d => d.month === day.month && d.day === day.day));
        if (!sameDay) continue;
        for (const link of extractMeetingLinks(body)) {
          const id = JSON.stringify([msg.chatID, msg.id, link.key]);
          if (seen.has(id)) continue;
          seen.add(id);
          links.push({ ...link, senderName: msg.senderName || '不明', chatID: msg.chatID,
            timestamp: msg.timestamp, messageID: msg.id });
        }
      }
      if (!page.hasMore) { finished = true; break; }
      cursor = page.oldestCursor;
      if (!cursor || cursors.has(cursor)) break;
      cursors.add(cursor);
    }
    if (!finished) complete = false;
  }
  return { links, queries, pages, complete };
}

export async function checkMeetingLinkConflict(opts) {
  const outgoing = extractMeetingLinks(opts.text);
  const dates = extractEventDates(opts.text, opts);
  if (!outgoing.length || !dates.length) return { decision: 'ok', reason: '対象外' };
  let result;
  try {
    result = await findExistingMeetingLinks(opts);
  } catch {
    return { decision: 'unknown', reason: '会議リンク検索失敗' };
  }
  const existing = result.links;
  if (existing.some(e => outgoing.some(o => o.key === e.key))) return { decision: 'ok', reason: '既存リンクと一致' };
  if (!existing.length && !result.complete) return { decision: 'unknown', reason: '会議リンク検索未完了' };
  if (!existing.length) return { decision: 'ok', reason: '該当リンクなし' };
  const first = existing.reduce((oldest, link) =>
    Date.parse(link.timestamp) < Date.parse(oldest.timestamp) ? link : oldest);
  let title = first.chatID;
  try {
    title = (await opts.readChat?.(first.chatID))?.title || title;
  } catch { /* チャット名が取得できなくても競合を知らせる */ }
  const date = dates.map(d => dateSearchQueries(d)[0]).join('・');
  const sent = jst(first.timestamp).toISOString().slice(0, 10);
  const message = date + 'の会には、' + first.senderName + ' さんが ' + sent + ' に' + title +
    'で案内した参加リンク（' + first.url + '）があります。いま送ろうとしているリンク（' +
    outgoing[0].url + '）と違います。既存のリンクを使うか、別リンクにした理由を確認してから送ってください。';
  return { decision: 'conflict', outgoing, existing, message };
}
