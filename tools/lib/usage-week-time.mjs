const dateTime = String.raw`\d{4}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?(?:\s+JST)?`;
const inlineTime = new RegExp('直近成功値・(' + dateTime + ')\\s+取得');
const reasonTime = new RegExp('（取得\\s+(' + dateTime + ')(?=\\s*）|$)');

/** 旧形式の週間使用率に対応する実測時刻。直近成功値には取得試行の時刻を使わない。 */
export function weekValueTime(lines, index, fallback) {
  if (index < 0) return fallback;
  if (lines[index].includes('直近成功値')) {
    const inline = inlineTime.exec(lines[index]);
    if (inline) return inline[1];
    const reason = lines.slice(index + 1).find(line => /^(?:-\s*)?理由[：:]/.test(line));
    return reason?.match(reasonTime)?.[1];
  }

  let start = index;
  while (start > 0 && !lines[start - 1].startsWith('## ')) start--;
  let takenAt;
  for (let i = start; i < lines.length && !lines[i].startsWith('## '); i++) {
    const match = /^(?:-\s*)?(値の)?取得時刻[：:]\s*([^（]+)/.exec(lines[i]);
    if (!match) continue;
    if (match[1]) return match[2].trim();
    takenAt = match[2].trim();
  }
  return takenAt || fallback;
}
