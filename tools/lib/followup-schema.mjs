// Pure ledger schema and row conversion; no adapters or network.
export const HEADERS = Object.freeze([
  '依頼ID', '依頼先', 'チャネル', 'chatID', '社内外', '依頼内容', '依頼日時',
  '完了条件', '完了パターン', '確認間隔分', '返答期限', '再催促分', '最大催促回数',
  '催促回数', 'エスカレーション先', '担当AI', '担当PC', '状態', '状態理由',
  '最終確認', '最終送信', '最終送信ID', '次回確認', '催促文', '案件', '備考', '更新時刻',
  '担当者区分', '居住地・最寄り', '作業場所',
  '手間チェック記録',
  '依頼種別', '依頼元', '完了の実物種別', '完了の実物', '前提',
  '金さんだけができること', '付け替え先', '成果ソース', '成果許容日数', '最終成果', '最終ジョブ結果',
]);

export const FIELDS = Object.freeze([
  'id', 'to', 'channel', 'chatId', 'scope', 'task', 'requestedAt',
  'doneWhen', 'donePattern', 'intervalMin', 'dueAt', 'renudgeMin', 'maxNudges',
  'nudgeCount', 'escalateTo', 'ownerAi', 'ownerPc', 'status', 'statusReason',
  'lastCheckedAt', 'lastSentAt', 'lastSentId', 'nextCheckAt', 'nudgeText', 'caseName', 'note', 'updatedAt',
  'assigneeRole', 'assigneeLocation', 'taskSite',
  'temaCheck',
  'requestKind', 'requestedBy', 'evidenceKind', 'evidence', 'prereq',
  'kimOnlyAction', 'reassignTo', 'outcomeSource', 'outcomeMaxDays', 'lastOutcomeAt', 'lastJobResult',
]);

export const REQUIRED_FIELDS = Object.freeze(['id', 'to', 'channel', 'task', 'requestedAt', 'doneWhen', 'ownerAi', 'requestKind', 'requestedBy']);
export function normalizeOwnerAi(s) {
  const value = String(s ?? '');
  const key = value.trim().toLowerCase();
  if (['grok', 'grobo', 'グロボ', 'grok bot'].includes(key)) return 'グロボ';
  if (['fuwa', 'ふわ', 'meta muse', 'muse'].includes(key)) return 'ふわ';
  if (['dots', 'dotto', 'どっと'].includes(key)) return 'どっと';
  return value;
}
// Google Sheets/Excel のシリアル日付（1899-12-30 起点）を ISO+09:00 に変換する。
// 日付セルがプレーン数値として読めてしまう（書式崩れ・手入力）と、返答期限の見回りが
// Date.parse(NaN) で静かに素通りする事故があったため、normalizeDate 側で検出・復元する。
function serialDateToIso(num) {
  const epochMs = Date.UTC(1899, 11, 30);
  const d = new Date(epochMs + num * 86400000);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  const h = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const se = String(d.getUTCSeconds()).padStart(2, '0');
  return `${y}-${mo}-${da}T${h}:${mi}:${se}+09:00`;
}

export function normalizeDate(s) {
  const value = String(s ?? '').trim();
  const match = value.match(/^(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] || '00'}+09:00`;
  // 4〜6桁(+小数)の素の数値は、1954〜2119年に収まるシリアル日付とみなして復元する。
  // 単なる西暦4桁（"2026" 等）は 20000 未満なので対象外。
  if (/^\d{4,6}(?:\.\d+)?$/.test(value)) {
    const num = Number(value);
    if (Number.isFinite(num) && num >= 20000 && num < 80000) return serialDateToIso(num);
  }
  return value;
}
export function normalizeRow(row = {}, { validateRequired = true } = {}) {
  const out = {};
  for (const f of FIELDS) out[f] = row[f] ?? (['intervalMin', 'renudgeMin', 'maxNudges', 'nudgeCount'].includes(f) ? 0 : '');
  for (const [field, fallback] of Object.entries({ intervalMin: 15, renudgeMin: 60, maxNudges: 3 })) {
    out[field] = row[field] == null || String(row[field]).trim() === '' ? fallback : Number(row[field]);
    if (!Number.isFinite(out[field]) || out[field] < 0) out[field] = fallback;
  }
  out.nudgeCount = Number(out.nudgeCount || 0);
  out.channel = String(out.channel || 'manual');
  out.scope = String(out.scope || 'internal');
  out.status = String(out.status || '依頼中');
  out.statusReason = String(out.statusReason || '');
  out.assigneeRole = String(out.assigneeRole || '');
  out.assigneeLocation = String(out.assigneeLocation || '');
  out.taskSite = String(out.taskSite || '');
  out.temaCheck = String(out.temaCheck || '');
  out.requestKind = String(out.requestKind || 'human');
  out.outcomeMaxDays = Number(out.outcomeMaxDays || 0);
  out.ownerAi = normalizeOwnerAi(out.ownerAi);
  for (const field of ['requestedAt', 'dueAt', 'nextCheckAt', 'updatedAt']) out[field] = normalizeDate(out[field]);
  if (validateRequired) {
    const missing = REQUIRED_FIELDS.filter((f) => !String(row[f] ?? '').trim());
    if (missing.length) {
      out.missingRequired = missing;
      out.missingRequiredLabel = `必須列不足: ${missing.map((f) => HEADERS[FIELDS.indexOf(f)]).join('・')}`;
    }
  }
  if (row._pendingSheet) out._pendingSheet = true;
  return out;
}

export const MAX_CELL_CHARS = 45_000;

export function safePrefix(text, limit) {
  if (text.length <= limit) return text;
  const end = /[\uD800-\uDBFF]/.test(text[limit - 1]) ? limit - 1 : limit;
  return text.slice(0, end);
}

export function rowToValues(row) {
  const n = normalizeRow(row, { validateRequired: false });
  return FIELDS.map((f) => {
    const v = n[f];
    const text = v == null ? '' : String(v);
    if (text.length <= MAX_CELL_CHARS) return text;
    const suffix = `…（長すぎるため省略・全${text.length}字）`;
    return safePrefix(text, MAX_CELL_CHARS - suffix.length) + suffix;
  });
}

export function valuesToRow(values = []) {
  const obj = {};
  FIELDS.forEach((f, i) => { obj[f] = values[i] ?? ''; });
  return normalizeRow(obj);
}
