import { evaluatePlace } from './personal-auth-places.mjs';

function issuedAt(heading) {
  const stamp = heading.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?!\d)/)?.[0];
  if (!stamp) return NaN;
  const iso = stamp.replace(' ', 'T');
  const ms = Date.parse(iso + ':00Z');
  // 存在しない日付の繰り上がりも除く。
  if (!Number.isFinite(ms) || !new Date(ms).toISOString().startsWith(iso)) return NaN;
  return ms - 9 * 3_600_000;
}

export function scanAskCards({ pc, text, now, places = [] }) {
  const findings = [];
  let undated = 0;
  let heading = '';
  let marked = false;
  const lines = (text ?? '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('## ')) heading = line.slice(3).trim();
    if (!line.startsWith('```')) {
      marked = line.includes('【金さんへ】');
      continue;
    }
    const start = ++i;
    while (i < lines.length && lines[i].trim() !== '```') i++;
    const card = marked && i < lines.length;
    marked = false;
    if (!card || /取り下げ|渡さない|送らない|差し替え済み/.test(heading)
      || lines[start].trim().startsWith('【取り下げ')) continue;
    const issued = issuedAt(heading);
    if (!Number.isFinite(issued)) {
      undated++;
      continue;
    }
    if (now - issued > 48 * 3_600_000) continue;
    const rejects = evaluatePlace(lines.slice(start, i).join('\n'), { places }).findings
      .filter(f => f.severity === 'reject');
    if (!rejects.length) continue;
    const label = heading.match(/EC-[\w-]+/)?.[0] ?? heading;
    const codes = rejects.map(f => f.code);
    findings.push({ key: [pc, label, codes.join('+')].join('/'), pc, label, codes,
      messages: rejects.map(f => f.message) });
  }
  return { findings, undated };
}
