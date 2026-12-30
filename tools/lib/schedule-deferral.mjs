const delayed = /帰国後|次の確認日に|期限に間に合うので(?:あと|後)で|あとで|後で|次回|後日|落ち着いたら|時間があれば/u;
const futureAction = /確認|再開|着手|対応|作業|実施|実行|登録|送信|申請|支払|手配|修正|進め|やる|やります|回す|回します/u;
const historical = /(?:していた|していました|した経緯|した事実|してしまった|してしまいました|見送った|見送りました|回した|回しました|予定だった|予定でした|確認した|確認しました|対応した|対応しました|登録した|登録しました|再開した|再開しました|着手した|着手しました)$/u;
const approvalWait = /(?:金さん|人|本人|承認者)の(?:判断|承認)待ち/u;
const preparationDone = /(?:その手前まで|承認直前まで|承認前の準備|判断前の準備)(?:は|を)?(?:完了済み|完了|実施済み)/u;

export function findScheduleDeferral(value, { field = false } = {}) {
  const prose = String(value ?? '')
    .replace(/「(?:[^「」]|「[^「」]*」)*」|『[^『』]*』|`+[^`\n]+`+/gu, ' ');
  for (const unit of prose.split(/\r?\n/)) {
    if (/^\s*>/u.test(unit)) continue;
    for (const clause of unit.split(/[。！？!?]/u)) {
      const text = clause.trim();
      if (historical.test(text)) continue;
      const label = text.match(/^(?:[-*]\s*|\d+\.\s*)?(?:次の確認日|次回確認|再開条件|状態理由|理由)\s*[:：]\s*/u);
      const content = label ? text.slice(label[0].length) : text;
      const match = delayed.exec(content);
      if (!match) continue;
      const rest = content.slice(match.index + match[0].length);
      if (!futureAction.test(rest) && !((field || label) && /^[\s、,]*(?:です)?$/u.test(rest))) continue;
      const approvalOnly = /^(?:金さん|人|本人|承認者)の(?:承認|判断)(?:後|が(?:出|取れ|済ん)たら)[、, ]*(?:に)?(?:あとで|後で)?(?:送信|支払|契約|削除|マージ|実行|再開)(?:します|する)?$/u;
      if (approvalWait.test(unit) && preparationDone.test(unit) && approvalOnly.test(content)) continue;
      return match[0];
    }
  }
  return null;
}

export function auditScheduleDeferrals(rows) {
  const fields = { nextCheckAt: '次回確認', statusReason: '状態理由', resumeCondition: '再開条件' };
  return rows.flatMap(row => {
    if (row.status === '完了') return [];
    const resumeNotes = [...String(row.note ?? '').matchAll(/^\s*再開条件\s*[:：]\s*([^\r\n]+)/gmu)]
      .map(match => match[1]).join('\n');
    return Object.entries(fields).flatMap(([key, field]) => {
      const value = key === 'resumeCondition' ? [row[key], resumeNotes].filter(Boolean).join('\n') : row[key];
      const phrase = findScheduleDeferral(value, { field: true });
      return phrase ? [{ id: row.id, field, phrase }] : [];
    });
  });
}
