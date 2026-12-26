const note = /^(?:(?:この|本)(?:メッセージ|メール|連絡|返信)は)?(?:(?:金|社長|代表)(?:さん|様)?の指示(?:で|により))?AIが(?:作成(?:・送信)?|代理で送信|下書き)(?:しています|しております)$/u;

function isNote(line) {
  const trimmed = line.trim();
  const value = trimmed.replace(/^※\s*/u, '').replace(/。$/u, '');
  if (note.test(value)) return true;

  const wrapped = (value.startsWith('（') && value.endsWith('）'))
    || (value.startsWith('(') && value.endsWith(')'));
  if (!wrapped) return false;
  let inner = value.slice(1, -1).trim();
  if (!trimmed.startsWith('※')) inner = inner.replace(/^※\s*/u, '');
  if (!trimmed.endsWith('。')) inner = inner.replace(/。$/u, '');
  return note.test(inner);
}

export function stripAiNote(text) {
  const removed = [];
  const kept = text.split(/(?<=\n)|(?<=\r)(?!\n)/u).filter(part => {
    const line = part.replace(/[\r\n]+$/, '');
    if (!isNote(line)) return true;
    removed.push(line);
    return false;
  });
  if (!removed.length) return { text, removed };
  while (kept.length && !kept.at(-1).trim()) kept.pop();
  return { text: kept.join('').replace(/[\r\n]+$/, ''), removed };
}
