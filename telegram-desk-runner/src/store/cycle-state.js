// DBの時刻はミリ秒。未処理がなくても次の期限を越えて空判定を使わない。
export function cycleState({ pending,ready,outbox,lastSlot,notices,parts,expiry,incident,sent },at) {
  const hour = 3600_000;
  const today = new Date(at + 9*hour).toISOString().slice(0,10);
  const morning = Date.parse(today+'T08:00:00+09:00')
    + (sent === today.replaceAll('-','') ? 24*hour : 0);
  const reminder = incident == null ? Infinity : Math.max(morning,Date.parse(incident));
  return { pending,ready,lastSlot,notices,overdue:reminder <= at,partsDue:parts != null && parts <= at,
    until:Math.min(reminder,parts ?? Infinity,expiry ?? Infinity),
    busy:pending || outbox || (expiry != null && expiry <= at) };
}
