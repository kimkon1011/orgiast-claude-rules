import { randomUUID } from 'node:crypto';
import { digest, sensitive, visible, telegramText } from './text.js';
import { queue } from './outbox.js';

const hour = 3600_000;
const local = ms => new Date(ms + 9 * hour);
const hours = [8, 13, 18];
const day = ms => local(ms).toISOString().slice(0,10);
const stamp = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d(?:T[\d:.+-]+Z?)?$/.test(s) && Number.isFinite(Date.parse(s));
export const validSource = s => typeof s === 'string' && /^[a-zA-Z0-9][\w.+:-]{0,39}$/.test(s) && !sensitive('出どころ ' + s);
export function validItem(i) {
  if (i?.failed !== undefined) return i.failed === true && Object.keys(i).length === 2
    && typeof i.key === 'string' && /^(inbox|push):[a-f0-9]{64}$/.test(i.key);
  return i && typeof i.key === 'string' && /^[\w.:/-]{1,160}$/.test(i.key)
    && validSource(i.source) && typeof i.pc === 'string' && /^\d{3}$/.test(i.pc)
    && ['urgent','info','deadline'].includes(i.kind) && stamp(i.createdAt)
    && (i.due == null || i.due === '' || stamp(i.due))
    && typeof i.text === 'string' && i.text.trim().length > 0 && !i.text.includes('\0')
    && Array.from(i.text).length <= 4000 && !sensitive(i.text) && !sensitive(telegramText(i.text))
    && (i.omitted === undefined || (i.kind === 'info' && i.omitted === true));
}

function dueTime(s) {
  if (!s) return Infinity;
  if (s.includes('T') && !/(?:Z|[+-]\d\d:?\d\d)$/.test(s)) return Date.parse(s + '+09:00');
  return Date.parse(s.length === 10 ? s + 'T23:59:00+09:00' : s);
}
function dueLabel(item) {
  if (!item.due) return '';
  const d = local(dueTime(item.due));
  return (d.getUTCMonth()+1) + '/' + d.getUTCDate() + ' ' + d.getUTCHours() + ':' +
    String(d.getUTCMinutes()).padStart(2,'0') + 'まで ';
}
function clean(text) {
  const plain = text.replace(/https?:\/\/\S+|\b(?:ki-\d{14}-[\da-f]{4}|T-\d+|PR#\d+|pending|answered|open|failed|done|running|closed)\b|(?:[a-z]:[\\/]|\\\\|~\/|(?<![\w\d])\/)[^\s、。]+/gi,
    part => /^https?:\/\//i.test(part) ? part : '');
  return visible(plain.trim() || '詳細は省きました', '詳細は省きました');
}

export async function notify(store, items, env, now = Date.now()) {
  const chatId = String(env.OWNER_TELEGRAM_ID);
  if (!/^[1-9]\d*$/.test(chatId)) throw Error();
  const keys = items.map(i => digest(i.key));
  return store.transaction(tx => {
    const counts = tx.get('noticeStats',day(now)) ?? { urgent:0, reports:0 };
    const rates = new Map();
    const pending = [];
    let immediate = 0;
    for (const [index,i] of items.entries()) {
      if (tx.get('noticeKeys',keys[index])) continue;
      tx.put('noticeKeys',keys[index],true);
      if (i.failed) { pending.push({ failed:true }); continue; }
      if (i.omitted) { pending.push({ omitted:true }); continue; }
      const urgent = i.kind === 'urgent' || (i.kind === 'deadline' && dueTime(i.due) <= now + 24*hour);
      const item = { source:i.source, pc:i.pc, text:clean(telegramText(i.text)), due:i.due, createdAt:i.createdAt };
      if (urgent) {
        const times = rates.get(i.source) ?? (tx.get('noticeRates',i.source) ?? []).filter(t => t > now-hour);
        if (times.length < 3) {
          times.push(now);
          rates.set(i.source,times);
          const h = local(now).getUTCHours();
          queue(tx,{ type:'message',chatId,threadId:env.RECEPTION_THREAD_ID,
            card:{ silent:h >= 23 || h < 7, text:'【急ぎ】' + dueLabel(item) + item.text +
              '\n出どころ：' + i.source + '（' + i.pc + '）' } });
          counts.urgent++;
          immediate++;
          continue;
        }
        item.overflow = true;
      }
      pending.push(item);
      counts.reports++;
    }
    for (const [source,times] of rates) tx.put('noticeRates',source,times);
    if (pending.length) { const id = randomUUID(); tx.put('noticeQueue',id,{ id, pending }); }
    tx.put('noticeStats',day(now),counts);
    return { accepted:items.map(i => i.key), immediate };
  },{ buckets:['noticeKeys','noticeStats','noticeRates','noticeQueue','outbox'], noticeKeys:keys });
}

function preview(chars) {
  if (chars.length <= 200) return chars.join('');
  const end = chars.lastIndexOf('。',199);
  return chars.slice(0,end >= 99 ? end + 1 : 199).join('') + '…（続きあり）';
}

function render(items, omitted, failed) {
  const groups = new Map();
  for (const i of items.sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt))) {
    if (!groups.has(i.source)) groups.set(i.source,[]);
    groups.get(i.source).push(i);
  }
  const title = '報告のまとめ（' + items.length + '件）';
  const full = [];
  const entries = [];
  for (const [source,group] of groups) {
    const header = source + '（' + group.length + '件）';
    full.push(header);
    const rows = [];
    const seen = new Map();
    const overflow = group.filter(i => i.overflow).length;
    let added = false;
    for (const i of group) {
      if (i.overflow) {
        full.push(dueLabel(i) + i.text);
        if (!added) rows.push({ line:'ほか' + overflow + '件の急ぎ（' + source + '）', count:overflow });
        added = true;
        continue;
      }
      const chars = Array.from(i.text.replace(/\s+/g,' '));
      const normalized = chars.slice(0,60).join('')
        .replace(/(?<![\d-])(?:\d{4}[-/])?\d{1,2}\/\d{1,2}(?!\d)|(?<![\d-])\d{4}-\d\d-\d\d(?!\d)/g,'<日付>')
        .replace(/(?<!\d)\d{1,2}:\d\d(?::\d\d)?(?!\d)/g,'<時刻>')
        .replace(/(?<![-\p{Nd}]) ?\p{Nd}+(?=件|回|時間|分|日|通|人)/gu,'<数>');
      const key = JSON.stringify([i.due || '',normalized]);
      const row = seen.get(key);
      if (row) {
        row.count++;
        full[row.index] = row.body + '（同じ内容 ×' + row.count + '回・最新を表示）';
      } else {
        const latest = { line:dueLabel(i) + preview(chars), shortened:chars.length > 200,
          count:1, body:dueLabel(i) + i.text, index:full.length };
        seen.set(key,latest);
        rows.push(latest);
        full.push(latest.body);
      }
    }
    for (const row of rows) {
      if (entries.length >= 24) break;
      const line = row.line + (row.body !== undefined && row.count > 1 ? ' ×' + row.count + '回' : '');
      entries.push({ lines:row === rows[0] ? [header,line] : [line], count:row.count, shortened:row.shortened });
    }
  }
  const notes = [];
  if (omitted) notes.push('自動の記録 ' + omitted + '件は省きました');
  if (failed) {
    const line = '送れなかった連絡 ' + failed + '件';
    notes.push(line);
    full.push(line);
  }

  // 出どころの見出しは最初の報告と一緒に外し、残件数と案内も含めて判定する。
  let left = items.length - entries.reduce((sum,row) => sum + row.count,0);
  for (;;) {
    const lines = [title,...entries.flatMap(row => row.lines)];
    if (left) lines.push('ほか' + left + '件');
    lines.push(...notes);
    if (left || entries.some(row => row.shortened))
      lines.push('続きと全部の文は、このまとめに「くわしく」と返信すると出ます');
    const text = lines.join('\n');
    if (lines.length <= 25 && Array.from(text).length <= 3500) return { text, full:full.join('\n') };
    left += entries.pop().count;
  }
}

export function summarySlot(now) {
  return hours.includes(local(now).getUTCHours()) ? String(Math.floor(now/hour)) : null;
}

export function summarize(tx, now, env, slot) {
  if (tx.get('noticeClock','slot') === slot) return false;
  tx.put('noticeClock','slot',slot);
  for (const b of tx.list('bundles')) if (b.expires <= now) tx.remove('bundles',b.slot);
  const batches = tx.list('noticeQueue');
  const pending = batches.flatMap(batch => batch.pending);
  const items = pending.filter(i => !i.omitted && !i.failed);
  const failed = pending.filter(i => i.failed).length;
  if (!items.length && !failed) return false;
  const { text, full } = render(items,pending.length-items.length-failed,failed);
  const chatId = String(env.OWNER_TELEGRAM_ID);
  if (!/^[1-9]\d*$/.test(chatId)) throw Error();
  tx.put('bundles',slot,{ slot,expires:now+168*hour,full,chatId });
  queue(tx,{ type:'message',chatId,threadId:env.RECEPTION_THREAD_ID,bundle:slot,card:{ text,silent:true } });
  for (const batch of batches) tx.remove('noticeQueue',batch.id);
  return true;
}

const status = /^連絡の状況[？?。]?$/;
const detail = /^(?:くわしく|詳しく|.*の全文)[？?。]?$/;
export const noticeQuestion = e => status.test(e.text.trim()) || (e.replyId && detail.test(e.text.trim()));
export function answerNotice(tx,event,now,reply) {
  if (status.test(event.text.trim())) {
    const counts = tx.get('noticeStats',day(now));
    const asks = tx.list('waits').filter(w => w.kind === 'ask' && w.chatId === event.chatId).length
      + (tx.get('sharedTopics',event.chatId)?.waiting ?? 0);
    const stopped = tx.list('waits').filter(w => w.chatId === event.chatId && w.stopped).length;
    const next = hours.find(h => h > local(now).getUTCHours()) ?? 8;
    reply('今日の急ぎ' + (counts?.urgent ?? 0) + '通・未決' + asks + '件・報告' + (counts?.reports ?? 0) + '件（次のまとめは' + next + '時）'
      + (stopped ? '\n送れずに止めたカード ' + stopped + '件' : ''));
    return true;
  }
  if (!event.replyId || !detail.test(event.text.trim())) return false;
  const b = tx.list('bundles').find(b => b.chatId === event.chatId && b.messageId === event.replyId && b.hash === event.replyHash);
  if (!b && !event.bundleReply) return false;
  reply(b?.expires > now ? b.full : 'このまとめの保存期間は過ぎました');
  return true;
}
