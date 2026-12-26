const maxRequest = /最大(?:限の|の)?出力|フルパワー|マックスで|(?<![a-zA-Z])MAX(?![a-zA-Z]|プラン)|\beffort(?:\s+|\s*:\s*)max(?![a-zA-Z])/;

export function wantsMax(row) {
  const matches = text => maxRequest.test((text ?? '').normalize('NFKC'));
  return matches(row.task) || matches(row.doneWhen) || !!row.history?.some(e =>
    e.who === 'owner' && ['request','append'].includes(e.kind) && matches(e.text));
}
