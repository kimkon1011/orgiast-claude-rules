function dateFromParts(now, { year, month, day, hour, minute }) {
  return new Date(year ?? now.getFullYear(), (month ?? now.getMonth() + 1) - 1, day ?? now.getDate(), hour, minute, 0, 0);
}

export function extractDeadline(text, { now = new Date() } = {}) {
  const base = now instanceof Date ? new Date(now) : new Date(now);
  const source = String(text ?? '');
  let match;
  if (/今日中/.test(source)) return { deadline: dateFromParts(base, { hour: 18, minute: 0 }), raw: '今日中' };
  if (/明日中/.test(source)) {
    const deadline = dateFromParts(base, { hour: 18, minute: 0 });
    deadline.setDate(deadline.getDate() + 1);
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
    let deadline = dateFromParts(base, { month, day, hour, minute });
    if (deadline <= base) deadline = dateFromParts(base, { year: base.getFullYear() + 1, month, day, hour, minute });
    return { deadline, raw: match[0] };
  }
  match = source.match(/(\d{1,2})(?:[:：](\d{2})|時(半)?)(?:まで(?:に)?)?/);
  if (match) {
    const hour = Number(match[1]);
    const minute = match[3] ? 30 : Number(match[2] ?? 0);
    if (hour <= 23 && minute <= 59) {
      const deadline = dateFromParts(base, { hour, minute });
      if (deadline <= base) deadline.setDate(deadline.getDate() + 1);
      return { deadline, raw: match[0] };
    }
  }
  match = source.match(/(\d{1,2})日まで(?:に)?/);
  if (match) {
    let deadline = dateFromParts(base, { day: Number(match[1]), hour: 12, minute: 0 });
    if (deadline <= base) deadline = new Date(base.getFullYear(), base.getMonth() + 1, Number(match[1]), 12, 0, 0, 0);
    return { deadline, raw: match[0] };
  }
  return { deadline: null, raw: null };
}

export function prePushTime(deadline, now) {
  const remaining = deadline.getTime() - now.getTime();
  return new Date(deadline.getTime() - Math.max(30 * 60_000, remaining * 0.2));
}
