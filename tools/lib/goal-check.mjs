export const STOP_REASONS = [
  { code: 1, name: '本人のログイン・本人確認', pattern: /本人(?:の)?(?:ログイン|確認|認証)/ },
  { code: 2, name: '支払いの承認', pattern: /支払.{0,8}承認/ },
  { code: 3, name: '社外送信の最終OK', pattern: /社外送信.{0,8}(?:最終|承認|OK)/i },
  { code: 4, name: '取り消せない確定', pattern: /契約.{0,8}確定|公開.{0,8}確定|削除|権限変更/ },
  { code: 5, name: '目標の持ち主の停止指示', pattern: /(?:金さん|持ち主).{0,15}停止指示/ },
  { code: 6, name: '外部の待ち', pattern: /外部.{0,4}待ち|先方.{0,8}返信待ち|審査待ち/ },
  { code: 7, name: '方針の判断', pattern: /方針.{0,8}判断|金さん.{0,8}判断/ },
];
const ID = /\d{8}-\d{4}-[A-Za-z0-9._-]+/;
const invalid = /委任の範囲外|委任の範囲に含まれていなかった|指示に書いていない|区切り/;
const datePattern = /(?:\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?(?:[ T　]+\d{1,2}[:：]\d{2})?|\d{1,2}月\d{1,2}日(?:\s*\d{1,2}[:：]\d{2})?|\d{1,2}[:：]\d{2})/;
export function parseGoalChecks(text) {
  const body = String(text ?? '');
  return [...body.matchAll(/^[ \t]*【目標照合】[ \t]*$/gm)].map(m => {
    const index = m.index, lines = body.slice(index + m[0].length).split(/\r?\n/), fields = {};
    for (const line of lines) {
      const field = /^\s*(?:[-・]\s*)?(目標|現在地|残り|止める理由|次の作業)\s*[:：]\s*(.*)$/.exec(line);
      if (field) fields[field[1]] = field[2].trim();
      else if (line.trim() && !/^\s*$/.test(line)) break;
    }
    const rawGoal = fields['目標'] || '', source = /[（(]出典\s*[:：]\s*([^）)]+)[）)]/.exec(rawGoal)?.[1]?.trim() || '';
    const goal = rawGoal.replace(/\s*[（(]出典\s*[:：][^）)]+[）)]/, '').trim();
    const remaining = fields['残り'] || '', stopReason = fields['止める理由'] || '', next = fields['次の作業'] || '';
    const remainingNone = /^(?:なし|無し)$/.test(remaining), continuing = /^なし\s*[（(]続行中[）)]/.test(stopReason);
    const digit = /[①②③④⑤⑥⑦]/.exec(stopReason)?.[0];
    const code = digit ? '①②③④⑤⑥⑦'.indexOf(digit) + 1 : STOP_REASONS.find(r => r.pattern.test(stopReason))?.code || null;
    const reasonCode = invalid.test(stopReason) ? null : code;
    const errors = [];
    if (!goal || !source) errors.push('目標・出典が必要');
    if (!remaining) errors.push('残りが必要');
    if (!stopReason) errors.push('止める理由が必要');
    if (remaining && !remainingNone && continuing && !next) errors.push('続行中の次の作業が必要');
    if (stopReason && !continuing && !reasonCode && !(remainingNone && /^なし/.test(stopReason))) errors.push('止める理由が不正');
    if (reasonCode === 6 && (!datePattern.test(next + ' ' + stopReason) || !/(?:先方|相手|審査|外部)/.test(stopReason + next))) errors.push('外部の相手と次の確認日時が必要');
    return { goal, source, sourceOrderId: source.match(ID)?.[0] || null, position: fields['現在地'] || '', remaining, remainingNone, stopReason, reasonCode, continuing, next, nextOwner: next.match(/(?:担当\s*[:：]?\s*)?\b\d{3}\b/)?.[0] || '', nextDue: next.match(datePattern)?.[0] || '', index, line: body.slice(0,index).split('\n').length, errors };
  });
}
export function findRemainingWork(text) {
  const lines = String(text ?? '').split(/(?<=\n)/), hits = []; let offset = 0, fenced = false, excluded = false, tableColumn = -1;
  for (const [i, raw] of lines.entries()) {
    const line = raw.replace(/\r?\n$/, '');
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; offset += raw.length; continue; }
    if (/^\s*#{1,6}\s/.test(line)) excluded = /事故|原因|経緯|なぜ|再発|真因|分析|やること/.test(line);
    if (!fenced && !excluded && !/^\s*>/.test(line)) {
      if (/^\s*\|/.test(line)) {
        const cells = line.split('|').slice(1,-1).map(x => x.trim());
        const col = cells.findIndex(x => /残り(?:の)?工程|掲載までの残り|この先|次の作業/.test(x));
        if (col >= 0 && tableColumn < 0 && /^\s*\|[\s|: -]+\|\s*$/.test((lines[i + 1] || '').trim())) tableColumn = col;
        else if (tableColumn >= 0 && !cells.every(x => /^[-: ]+$/.test(x))) {
          const value = cells[tableColumn] || '';
          if (value && !/(?:契約|承認|判断|本人確認|本人の?ログイン|支払|公開|掲載|送信)[^|。]{0,12}(?:で止めている|で止めた|待ち|は押さない|を押さない|押していない)|接続の後/.test(line) && !/^(?:—|–|-|なし|完了)$/.test(value) && !/事故|原因|経緯|なぜ|再発|真因|分析/.test(line)) hits.push({ sentence: line.trim(), index: offset, line: i + 1 });
        }
      } else {
        tableColumn = -1;
        for (const m of line.matchAll(/[^。！？!?\n]+[。！？!?]?/g)) {
          const s = m[0];
          if (/事故|原因|経緯|なぜ|再発|真因|分析|場合|なら|とすれば|止めていない|止まっていない|掲載完了|公開した|全工程完了|\b[45]\d{2}\b|エラー|障害|落ち|タイムアウト|上限|認証切れ|ログイン切れ|接続できない|Codex|Claude|Gemini|API|CLI|PC|サーバー/i.test(s)) continue;
          if (/(?:手前|直前の画面)で止め(?:た|ている)|で止まっています|開始前です|委任の範囲(?:[（(][^）)]*[）)])?に含まれていなかったので止めた/.test(s)) hits.push({ sentence: s.trim(), index: offset + m.index, line: i + 1 });
        }
      }
    }
    offset += raw.length;
  }
  return hits;
}
export function evaluateStopReport(text) {
  const body = String(text ?? ''), checks = parseGoalChecks(body), hits = findRemainingWork(body), violations = [];
  const section = index => body.slice(0,index).match(/^##\s+.*$/gm)?.length || 0;
  for (const hit of hits) if (!checks.some(c => section(c.index) === section(hit.index))) violations.push({ kind: 'NO_GOAL_CHECK', ...hit });
  for (const check of checks) {
    if (check.remaining && !check.remainingNone && !check.continuing && !check.reasonCode) violations.push({ kind: 'STOP_WITHOUT_REASON', sentence: check.stopReason, index: check.index, line: check.line });
    if (check.errors.length) violations.push({ kind: 'INVALID_GOAL_CHECK', sentence: check.stopReason, index: check.index, line: check.line, errors: check.errors });
  }
  return { checks, hits, violations };
}
