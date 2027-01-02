const HOUR = 3_600_000;

function issuedTime(heading) {
  const match = heading.match(/発行[：:]\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\d:])/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '00'] = match;
  const pad = value => value.padStart(2, '0');
  const iso = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${minute}:${second}Z`;
  const ms = Date.parse(iso);
  // 存在しない日付や24時の自動繰り上げを除外してからJSTに合わせる。
  return Number.isFinite(ms) && new Date(ms).toISOString() === iso.replace('Z', '.000Z')
    ? ms - 9 * HOUR : null;
}

export function parseCards({ pc, text }) {
  const cards = [];
  const lines = (text ?? '').split(/\r?\n/);
  let start = -1;
  let fence = '';
  for (let i = 0; i <= lines.length; i++) {
    const line = lines[i];
    if (i < lines.length) {
      if (fence) {
        if (line.trim().startsWith(fence) && /^`+$/.test(line.trim())) fence = '';
        continue;
      }
      fence = line.match(/^\s*(`{3,})/)?.[1] ?? '';
      if (!line.startsWith('## ')) continue;
    }
    if (start >= 0) {
      const heading = lines[start];
      const id = heading.match(/^## 実行カード\s+(EC-\d+-\d+)(?![\w-])/)?.[1];
      if (id) {
        const body = lines.slice(start + 1, i).join('\n');
        const grobo = body.split('\n').some(row => /実行者[：:].*グロボ/.test(row)
          && !/しない|しません|不要|禁止|ではない|以外|させない|できない/.test(row));
        const audience = body.includes('【金さんへ】') ? 'kim' : grobo ? 'grobo' : null;
        const closed = /取り下げ|[へに]\s*差し替え|差し替え済み|へ統合|完了|実行しない|渡さない|送らない/.test(heading);
        cards.push({ pc, id, issuedAt: issuedTime(heading), heading, body, audience, closed });
      }
    }
    start = i;
  }
  return cards;
}

const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const numberPrefix = /^[^\S\r\n]*(?:\d+[.)]|\(\d+\)|\d+[^\S\r\n]+)[^\S\r\n]*/gm;

function normalize(text) {
  return text.replace(/<\/?(?:li|p|div|br)\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, entity => entities[entity])
    .replace(/\*\*|`/g, '')
    .replace(/^[^\S\r\n]*[-・*][^\S\r\n]*/gm, '')
    .replace(numberPrefix, '')
    .replace(/\s+/g, '');
}

function cardContent(body) {
  const marker = '【金さんへ】';
  const heading = body.match(/^[ \t　*-]*(?:文面(?:・添付)?[：:][ \t　*]*)?【金さんへ】/m);
  const pos = heading ? heading.index + heading[0].length : body.indexOf(marker);
  const inlineOnly = !heading && pos >= 0;
  const after = pos < 0 ? body : body.slice(inlineOnly ? pos + marker.length : pos);
  const content = after.split(/^[ \t　]*-[ \t　]*(?:完了条件|承認後に|期限)/m, 1)[0];
  const fenced = content.match(/^[ \t　]*`{3,}[^\n]*\n([\s\S]*?)^[ \t　]*`{3,}[ \t　]*$/m);
  if (fenced) return fenced[1];
  // 説明文中の宛名しかない場合、囲みのない指示自体は証拠にしない。
  return inlineOnly ? '' : content;
}

function searchPrefix(raw) {
  return [...raw.replace(numberPrefix, '').trim()].slice(0, 30).join('');
}

function bodyEvidence(body) {
  const content = cardContent(body).trim();
  const evidence = [];
  for (const raw of content.split(/\n|(?<=[。！？])/)) {
    const sentence = normalize(raw);
    if ([...sentence].length < 20) continue;
    evidence.push({ sentence, query: searchPrefix(raw) });
    if (evidence.length === 3) break;
  }
  if (!evidence.length) {
    const sentence = normalize(content);
    if (sentence) evidence.push({ sentence, query: searchPrefix(content) });
  }
  return evidence;
}

export async function judgeDelivery({ cards, now, search, kimChats, groboChats,
  graceMs = 2 * HOUR, maxAgeMs = 7 * 24 * HOUR }) {
  const result = { undelivered: [], unchecked: [], undated: 0, checked: 0 };
  for (const { pc, id, issuedAt, audience, closed, body = '' } of cards) {
    if (closed || !audience) continue;
    if (!Number.isFinite(issuedAt)) {
      result.undated++;
      continue;
    }
    const age = now - issuedAt;
    if (age <= graceMs || age > maxAgeMs) continue;
    const chats = audience === 'kim' ? kimChats : groboChats;
    async function lookup(query) {
      const response = await search(query);
      const messages = Array.isArray(response) ? response : response?.items ?? response?.messages;
      if (!Array.isArray(messages)) throw new Error('検索結果の形式が不正');
      return messages.filter(m => chats.includes(m.chatID ?? m.chatId ?? m.roomId)
        && new Date(m.timestamp).getTime() >= issuedAt)
        .map(m => m.text ?? m.content ?? '');
    }
    try {
      const messages = await lookup(id);
      const exact = new RegExp(`(?<![\\w-])${id}(?![\\w-])`);
      const mentioned = messages.some(text => exact.test(text));
      let delivered = mentioned;
      if (audience === 'kim') {
        const evidence = bodyEvidence(body).filter(({ sentence }) => sentence !== id);
        const containsBody = text => {
          const post = normalize(text);
          return evidence.some(({ sentence }) => post.includes(sentence));
        };
        delivered = messages.some(containsBody);
        for (const { query } of evidence) {
          if (delivered) break;
          delivered = (await lookup(query)).some(containsBody);
        }
      }
      if (!delivered) {
        const entry = { key: `${pc}/${id}`, pc, id, audience, ageHours: Math.floor(age / HOUR) };
        if (mentioned) entry.mentionedOnly = true;
        result.undelivered.push(entry);
      }
      result.checked++;
    } catch (error) {
      result.unchecked.push({ pc, id, reason: error?.message ?? String(error) });
    }
  }
  return result;
}
