export const GATE_CONTRACT = {"name":"recurrence-procedure-gate","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"recurrence-procedure-gate"}]};

const heading = /^(?:#{1,6}\s*)?(?:再発防止|\[再発防止\]|【再発防止】)(?=\s|:|$)(?!\s+(?:リスト|の|を|について|という))\s*:?\s*/;
const named = value => /[\p{L}\d]/u.test(value) && !/^(?:なし|無し|未定|未記入|未実装|追加なし|未設置|追加済み?|未対応|未設定)[。.]?$/.test(value);
const checks = {
  型: named,
  横展開: value => /\d/.test(value),
  // 足したゲートと未追加のゲートを1行に並べてよい。未追加があるなら理由と次の手を同じ行に書く。
  ゲート: value => /未追加/.test(value)
    ? /理由\s*:\s*[^\s)/]/.test(value) && /次\s*:\s*[^\s)/]/.test(value)
    : named(value),
  カタログ: value => !/未追記|未追加|未加算|未対応|していない|予定|追記なし/.test(value)
    && /追記|追加|足し|足す|足した|新規登録|(?:count|件数|回数).*(?:加算|増加|\+|→|->|更新|増や|インクリメント)/i.test(value),
  効きの確認: value => /日|週|月|年|時|分後|毎回|次回|明朝|翌朝|\d+[/.-]\d+/.test(value)
    && /[一-龠ァ-ヶ]数|数え|集計|再計測|頻度|割合|率|カウント|count/i.test(value),
  正本: value => /\b[a-f\d]{7,}\b/i.test(value)
    || (/\bR-180\b/i.test(value) && !/未読|未確認|読んでいない|未参照/.test(value)),
};

// Keep code and quoted reports out of both the trigger and the evidence.
function* prose(text) {
  let fence;
  let quoteEnd;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (fence) {
      if (fence.test(line)) fence = null;
      continue;
    }
    if (quoteEnd) {
      if (line.includes(quoteEnd)) quoteEnd = undefined;
      continue;
    }
    if (/^[>＞]/.test(line) || /^(?:    |\t)/.test(raw)) continue;
    const quote = line.match(/^(?:(?:ユーザー|代表|user)(?:の発言)?[：:]\s*)?([「『])/i);
    if (quote) {
      const end = quote[1] === '「' ? '」' : '』';
      if (!line.includes(end)) quoteEnd = end;
      continue;
    }
    const marker = line.match(/^(`{3,}|~{3,})/)?.[0];
    if (marker) {
      fence = new RegExp('^' + marker[0] + '{' + marker.length + ',}$');
      continue;
    }
    yield line.normalize('NFKC').replace(/^(?:[-+*]|\d+[.)])\s+/, '').replace(/\*\*|__/g, '');
  }
}

const delegation = /委譲:\s*\d{8}-\d{4}-[\w-]+/;

export function evaluateRecurrenceProcedure(text) {
  const missing = new Set();
  let pending;
  function finish() {
    for (const key of pending ?? []) missing.add(key);
    pending = undefined;
  }
  for (let line of prose(text)) {
    if (heading.test(line)) {
      finish();
      pending = new Set(Object.keys(checks));
      line = line.replace(heading, '');
    } else if (/^#{1,6}\s/.test(line)) finish();
    if (!pending) continue;
    // Delegation exempts the 6-item check for this section (design §3-3).
    if (delegation.test(line)) { pending = undefined; continue; }
    const field = line.match(/^([^:]+?)\s*:\s*(.+)$/);
    if (field && pending.has(field[1]) && checks[field[1]](field[2])) pending.delete(field[1]);
  }
  finish();
  if (!missing.size) return { decision: 'pass' };
  return {
    decision: 'block', code: 'RECURRENCE-PROCEDURE', missing: [...missing],
    reason: `[RECURRENCE-PROCEDURE] 再発防止の不足・不備は「${[...missing].join('・')}」。kimari/R-180.md・kimari/R-081.md・kimari/R-117.md を開いてから書き直す。見本は tools/gate-remedies.md の recurrence-procedure-gate 節。`,
  };
}
