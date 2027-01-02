// Pure logic shared by the report gate and the ledger watch.
const ID_RE = /ki-\d{14}-[0-9a-f]{4}/g;
export function parseSendTimeSource(text) {
  return [...String(text ?? '').matchAll(/\[送信時刻:\s*(金さん|先方)指定「([^」]{4,})」\]/g)]
    .map(m => ({ source: m[1] === '金さん' ? 'kim' : 'counterparty', quote: m[2] }));
}
export function findDeferredSend(text) {
  const lines = String(text ?? '').split(/(?<=\n)/); let offset = 0, fenced = false, section = false; const hits = [];
  for (const raw of lines) {
    const line = raw.replace(/\r?\n$/, '');
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; offset += raw.length; continue; }
    if (/^\s*#{1,6}\s/.test(line)) section = /なぜ|原因|事故|再発|経緯/.test(line);
    if (!fenced && !/^\s*>/.test(line) && !section) {
      for (const m of line.matchAll(/[^。！？!?、]+[。！？!?、]?/g)) {
        const s = m[0];
        if (/なぜ|原因|事故|再発|経緯|取り消|キャンセル|やめ|即時送信|送信済み|送った|場合|なら|とすれば|送ると/.test(s)) continue;
        const scheduled = /予約送信(?:に入れた|のまま|が(?:まだ)?残っている|に設定|した|\s*(?:に|は|が|を|の)?\s*(?:入れた|設定|残っている))|送信予定(?:日時|時刻|日|\s*[:：])|自動で送られる/.test(s);
        const date = /(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|(?<!\d)\d{1,2}\/\d{1,2}(?!\d)|\d{1,2}月\d{1,2}日|明日|翌日|後日)/;
        const action = /(?:送る|送ります|送信する|送信します|返信する|返信します|返信し|送られる)/;
        const dated = date.test(s) && new RegExp(date.source + '.*?(?:以降|から|の朝|に).*?' + action.source).test(s);
        const business = /(?:休み明け|営業日|営業時間).*?(?:送る|送ります|送信する|送信します|返信する|返信します)/.test(s);
        if ((scheduled || dated || business) && !/(?:送らない|送られない|送信しない|送信していない|予約しない|予約していない|予定(?:は|が)?(?:ない|ありません|なし))/.test(s)) hits.push({ sentence: s.trim(), index: offset + m.index + (s.length - s.trimStart().length) });
      }
    }
    offset += raw.length;
  }
  return hits;
}
export function evaluateSendTimingText(text) {
  const body = String(text ?? ''); const hits = findDeferredSend(body);
  const violations = hits.filter(hit => {
    const start = body.lastIndexOf('\n', hit.index - 1) + 1;
    const prevEnd = Math.max(0, start - 1); const prevStart = body.lastIndexOf('\n', prevEnd - 1) + 1;
    const prefix = body.slice(start, hit.index); const sentencePrefix = prefix.split(/[。！？!?]/).at(-1);
    return !parseSendTimeSource(body.slice(prevStart, prevEnd) + '\n' + sentencePrefix + hit.sentence).length;
  });
  return { detected: hits.length > 0, hits, violations };
}
export function validateThenActionTiming(text) { return evaluateSendTimingText(text).violations.length ? '送信時刻の指定元（金さん・先方）の原文タグが必要' : null; }
export function inboxIdsForSpec(spec) { return [...new Set([spec?.condition, ...(spec?.detect || []).map(d => d.pattern)].flatMap(s => String(s || '').match(ID_RE) || []))]; }
export function findApprovedUnsent({ items = [], inbox = {}, now = new Date(), maxLatencyHours = 2 } = {}) {
  const out = []; const time = new Date(now).getTime();
  for (const row of items) {
    if (['完了', '取り消し'].includes(row.status)) continue;
    let spec; try { spec = JSON.parse(/\[COND\]([\s\S]*?)\[\/COND\]/.exec(row.note || '')?.[1] || 'null'); } catch { continue; }
    if (!spec || !['待機中', '条件成立→起動待ち', '起動済み'].includes(spec.state) || !/送信|返信|送る|メール/.test(spec.thenAction || '')) continue;
    for (const inboxId of inboxIdsForSpec(spec)) {
      const entry = inbox[inboxId]; if (entry?.status !== 'answered') continue;
      const answeredAt = entry.answeredAt; const hours = (time - Date.parse(answeredAt)) / 3600000;
      if (!Number.isFinite(hours) || hours < 0) continue;
      const base = { id: row.id, inboxId, answeredAt, hours };
      if (hours > maxLatencyHours) out.push({ kind: 'APPROVED_UNSENT', ...base });
      if (validateThenActionTiming(spec.thenAction)) out.push({ kind: 'DEFERRED_WITHOUT_SOURCE', ...base });
    }
  }
  return out;
}
