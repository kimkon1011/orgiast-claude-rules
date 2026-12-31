// 台帳と同じ JST の暦で日付を決め、期限は絶対時刻で返す。
const JST_MS = 9 * 60 * 60_000;

export function extractDeadline(text, { now = new Date() } = {}) {
  const base = new Date(now);
  const jst = new Date(base.getTime() + JST_MS);
  const year = jst.getUTCFullYear();
  const monthIndex = jst.getUTCMonth();
  const today = jst.getUTCDate();
  function dateFromParts({ year: y = year, month = monthIndex + 1, day = today, hour, minute }) {
    return new Date(Date.UTC(y, month - 1, day, hour, minute) - JST_MS);
  }
  const source = String(text ?? '');
  let match;
  if (/今日中/.test(source)) return { deadline: dateFromParts({ hour: 18, minute: 0 }), raw: '今日中' };
  if (/明日中/.test(source)) {
    const deadline = dateFromParts({ hour: 18, minute: 0 });
    deadline.setUTCDate(deadline.getUTCDate() + 1);
    return { deadline, raw: '明日中' };
  }
  match = source.match(/(\d{1,2})[月\/](\d{1,2})日?(?:\s*(\d{1,2})(?:[時:：](\d{2})?|時半))?(?:まで(?:に)?)?/);
  if (match) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    const hasTime = match[3] !== undefined;
    const half = hasTime && /時半/.test(match[0]);
    const hour = hasTime ? Number(match[3]) : 12;
    const minute = half ? 30 : Number(match[4] ?? 0);
    let deadline = dateFromParts({ month, day, hour, minute });
    if (deadline <= base) deadline = dateFromParts({ year: year + 1, month, day, hour, minute });
    return { deadline, raw: match[0] };
  }
  match = source.match(/(\d{1,2})(?:[:：](\d{2})|時(半)?)(?:まで(?:に)?)?/);
  if (match) {
    const hour = Number(match[1]);
    const minute = match[3] ? 30 : Number(match[2] ?? 0);
    if (hour <= 23 && minute <= 59) {
      const deadline = dateFromParts({ hour, minute });
      if (deadline <= base) deadline.setUTCDate(deadline.getUTCDate() + 1);
      return { deadline, raw: match[0] };
    }
  }
  match = source.match(/(\d{1,2})日まで(?:に)?/);
  if (match) {
    let deadline = dateFromParts({ day: Number(match[1]), hour: 12, minute: 0 });
    if (deadline <= base) deadline = dateFromParts({ month: monthIndex + 2, day: Number(match[1]), hour: 12, minute: 0 });
    return { deadline, raw: match[0] };
  }
  return { deadline: null, raw: null };
}

export function prePushTime(deadline, now) {
  const remaining = deadline.getTime() - now.getTime();
  return new Date(deadline.getTime() - Math.max(30 * 60_000, remaining * 0.2));
}

function formatDate(date) {
  return new Date(date.getTime() + JST_MS).toISOString().slice(0, 16).replace('T', ' ');
}

function nextPromiseId(now, ledgerText) {
  const prefix = `P-${formatDate(now).replace(/[- :]/g, '').slice(0, 8)}-${formatDate(now).replace(/[- :]/g, '').slice(8, 12)}-`;
  let maximum = 0;
  for (const match of ledgerText.matchAll(/P-\d{8}-\d{4}-(\d{2})/g)) {
    if (match[0].startsWith(prefix)) maximum = Math.max(maximum, Number(match[1]));
  }
  return `${prefix}${String(maximum + 1).padStart(2, '0')}`;
}

function rowOf({ id, now, deadline, executor, from, doneWhen, prePush, chat, declarer = 'ふわ', targetId = '' }) {
  const cells = [id, formatDate(now), declarer, targetId, formatDate(deadline), executor, from, doneWhen, formatDate(prePush), chat ?? ''];
  return `| ${cells.map(cell => String(cell).replaceAll('|', '／').replace(/[\r\n]+/g, ' ')).join(' | ')} |`;
}

function appendRow(text, row) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const trimmed = text.replace(/[\r\n]*$/, '');
  return `${trimmed}${trimmed ? newline : ''}${row}${newline}`;
}

/** 受付と見張りが共用する台帳追記。時刻と IO は呼び出し側で渡す。 */
export async function registerPromise({ from, executor, doneWhen, chat, now, receivedAt = now,
  deadline = extractDeadline(from, { now: receivedAt }).deadline, declarer = 'ふわ', targetId = '', dryRun = false }, io) {
  if (!deadline) throw new Error('期限が抜けません。期限を1つ書いてください。');
  const before = await io.read();
  const id = nextPromiseId(now, before);
  const prePush = prePushTime(deadline, receivedAt);
  const row = rowOf({ id, now, deadline, executor, from, doneWhen, prePush, chat, declarer, targetId });
  if (!dryRun) {
    await io.write(appendRow(before, row));
    const after = await io.read();
    if (after.split(/\r?\n/).filter(line => line === row).length !== 1) {
      throw new Error('台帳の読み戻しが追記内容と一致しません');
    }
  }
  return { id, row, deadline, prePush };
}
