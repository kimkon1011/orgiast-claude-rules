const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const time = value => value == null ? null : new Date(value).getTime();
const iso = value => new Date(value).toISOString();

export function quietBudgetMs(item, now) {
  if (item.urgent) return HOUR;
  const deadline = time(item.deadline);
  if (deadline == null) return 2 * HOUR;
  const remaining = deadline - time(now);
  if (remaining < 0) return 30 * MINUTE;
  return Math.min(2 * HOUR, Math.max(15 * MINUTE, remaining / 4));
}

function fallbackStarted(item, probe) {
  return Boolean(item.fallback?.firedAt) || probe.fallback !== 'not-fired';
}

function reportAction(next, reason, now) {
  return { type: 'report', reason, text: renderReport(next, reason, now) };
}

export function evaluate(item, probe, now) {
  const nowMs = time(now);
  const next = structuredClone(item);
  const actions = [];
  const oldPrimary = item.primaryStatus ?? 'unknown';
  const oldFallback = item.fallbackStatus ?? 'not-fired';
  next.primaryStatus = probe.primary;
  next.fallbackStatus = probe.fallback;
  if (probe.primaryDetail != null) next.primaryDetail = probe.primaryDetail;
  if (probe.fallbackDetail != null) next.fallbackDetail = probe.fallbackDetail;
  if (probe.evidence) next.evidence = probe.evidence;

  if (item.state === 'done' && item.completionReportedAt) return { next, actions };

  let fireReason = null;
  if (next.fallback && !fallbackStarted(item, probe)) {
    if (probe.primary === 'failed') fireReason = 'primary-failed';
    else if (time(next.fallback.latestStartAt) != null && nowMs >= time(next.fallback.latestStartAt)) fireReason = 'latest-start-passed';
  }
  if (fireReason) actions.push({ type: 'fire-fallback', reason: fireReason });

  let reason = null;
  if (next.capturedPending) {
    reason = next.unlinked || (probe.primary === 'failed' && !next.fallback) ? 'needs-action' : 'captured';
    delete next.capturedPending;
  }
  if (!reason && probe.primary === 'failed' && !next.fallback && oldPrimary !== 'failed') reason = 'needs-action';

  const completed = probe.primary === 'done' || probe.fallback === 'done';
  if (completed) {
    next.state = 'done';
    next.completedAt ??= iso(now);
    if (!item.completionReportedAt) {
      reason = 'state-change';
      next.completionReportedAt = iso(now);
    }
  } else if (probe.fallback === 'failed') {
    next.state = 'needs_action';
    if (oldFallback !== 'failed') reason = 'state-change';
  } else if (probe.fallback === 'running' || fireReason) {
    next.state = 'running';
    if (!reason && (oldFallback !== probe.fallback || fireReason)) reason = 'state-change';
  } else if (probe.primary === 'failed') {
    next.state = next.fallback ? 'result_unknown' : 'needs_action';
    if (!reason && oldPrimary !== 'failed') reason = 'state-change';
  } else if (probe.primary === 'running') {
    next.state = 'running';
  }
  if (next.unlinked && next.state !== 'done') next.state = 'needs_action';

  const overdue = time(next.deadline) != null && nowMs > time(next.deadline) && next.state !== 'done';
  const lastReport = time(next.lastReportAt) ?? time(next.createdAt) ?? nowMs;
  const lastOverdue = time(next.lastOverdueReportAt);
  if (!reason && overdue && (lastOverdue == null || nowMs - lastOverdue >= 30 * MINUTE)) {
    reason = 'overdue';
    next.lastOverdueReportAt = iso(now);
  }
  if (!reason && nowMs - lastReport >= quietBudgetMs(next, now)) reason = 'silence';

  if (reason) {
    next.lastReportAt = iso(now);
    next.lastReportReason = reason;
    if (overdue) next.lastOverdueReportAt = iso(now);
    actions.push(reportAction(next, reason, now));
  }
  return { next, actions };
}

export function jstTime(value) {
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(value));
}

const PRIMARY_TEXT = { running: '実行中', failed: '失敗', done: '完了', unknown: '不明', result_unknown: '結果未確認', needs_action: '要対応' };
const FALLBACK_TEXT = { 'not-fired': '未発動', running: '発動済み・結果待ち', failed: '失敗', done: '完了' };
const REASON_TEXT = { 'state-change': '状態が変わった', silence: '沈黙の上限（定時の途中報告）', overdue: '期限超過', captured: '台帳に自動登録', 'needs-action': '人の判断が必要', status: '状態確認' };

export const stateLabel = value => PRIMARY_TEXT[value] || '不明';
export const fallbackLabel = value => FALLBACK_TEXT[value] || '未発動';
export const reasonLabel = value => REASON_TEXT[value] || value;

function stateText(item) {
  const primary = stateLabel(item.primaryStatus ?? item.state ?? 'unknown');
  const fallback = item.fallback ? `／受け皿:${fallbackLabel(item.fallbackStatus ?? (item.fallback.firedAt ? 'running' : 'not-fired'))}` : '';
  return `${primary}${fallback}`;
}

function nextStep(item, now) {
  if (item.state === 'done') return '自動／完了済み';
  if (item.fallback?.firedAt) return `自動／受け皿を ${jstTime(item.fallback.firedAt)} に発動済み`;
  if (item.fallback?.latestStartAt) return `自動／遅くとも ${jstTime(item.fallback.latestStartAt)} に受け皿を発動`;
  if (item.fallback) return `自動／本丸失敗を検知した時刻に受け皿を発動（現在 ${jstTime(now)}）`;
  const reason = item.primaryDetail || item.fallbackDetail || '自動の受け皿が未設定';
  return `要対応（人の判断が必要: ${reason}）`;
}

export function renderReport(item, reason, now) {
  const overdue = time(item.deadline) != null && time(now) > time(item.deadline) && item.state !== 'done';
  const header = overdue ? '【期限超過】' : '【先回り報告】';
  const deadline = item.deadline ? `${jstTime(item.deadline)}（${item.deadlineSource || '出典未記載'}）` : '未設定（出典未記載）';
  const evidence = item.evidence ? String(item.evidence) : 'なし';
  const waiters = Array.isArray(item.waiters) ? item.waiters.join('、') : (item.waiter || '未設定');
  return [
    `${header}${item.title}`,
    `状態: ${stateText(item)}`,
    `次の手: ${nextStep(item, now)}`,
    `期限（出典）: ${deadline}`,
    `証拠（あれば）: ${evidence}`,
    `待っている人: ${waiters}`,
    `報告理由: ${reasonLabel(reason)}`,
  ].join('\n');
}

export function captureFromOrderFolders(folders, existingIds, now) {
  const known = new Set(existingIds);
  const cutoff = time(now) - 72 * HOUR;
  return folders.filter(folder => folder.name.startsWith('order-'))
    .filter(folder => folder.mtimeMs >= cutoff && !folder.hasDone)
    .filter(folder => (folder.exitCode != null && folder.exitCode !== 0) || folder.pidAlive === false)
    .map(folder => ({ folder, id: `order:${folder.name}` }))
    .filter(({ id }) => !known.has(id))
    .map(({ folder, id }) => ({
      id, title: folder.name, state: 'result_unknown', createdAt: iso(now), lastReportAt: iso(now),
      capturedPending: true, waiters: ['未設定'], deadline: null, deadlineSource: '自動取り込み',
      primary: { kind: 'order-folder', ref: folder.name }, primaryStatus: 'failed',
      primaryDetail: folder.exitCode != null ? `EXIT=${folder.exitCode}` : 'PID停止',
    }));
}

export function captureFromScheduledTasks(tasks, linkedRefs, now) {
  const linked = new Set(linkedRefs.filter(Boolean));
  return tasks.filter(task => task.name.startsWith('Orgiast'))
    .filter(task => ['One Time Only', '1 回のみ', '一度だけ'].includes(task.scheduleType) || nonZeroResult(task.lastResult))
    .filter(task => !linked.has(task.name))
    .map(task => ({
      id: `schtask:${task.name}`, title: task.name, state: 'needs_action', unlinked: true,
      createdAt: iso(now), lastReportAt: iso(now), capturedPending: true, waiters: ['未設定'],
      deadline: Number.isFinite(time(task.nextRun)) ? task.nextRun : null, deadlineSource: 'Windows タスク スケジューラ',
      primary: { kind: 'schtask', ref: task.name }, primaryStatus: nonZeroResult(task.lastResult) ? 'failed' : 'running',
      primaryDetail: '台帳に紐付いていない時刻指定の予約',
    }));
}

function nonZeroResult(value) {
  if (value == null || value === '') return false;
  const normalized = String(value).trim().toLowerCase();
  return !['0', '0x0', '267011', '0x41303', '未実行', 'never'].includes(normalized);
}

function parseCsvRows(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i += 1; } else quoted = !quoted;
    } else if (char === ',' && !quoted) { row.push(field); field = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
    } else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function parseScheduledTasksCsv(csvText) {
  const rows = parseCsvRows(String(csvText).replace(/^\uFEFF/, ''));
  if (rows.length < 2) return [];
  const headers = rows[0].map(value => value.trim());
  const aliases = {
    name: ['TaskName', 'タスク名'], scheduleType: ['Schedule Type', 'スケジュールの種類'],
    nextRun: ['Next Run Time', '次回の実行時刻'], lastResult: ['Last Result', '前回の結果'],
    lastRun: ['Last Run Time', '前回の実行時刻'],
  };
  const index = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, headers.findIndex(h => names.includes(h))]));
  const seen = new Set();
  return rows.slice(1)
    .map(row => Object.fromEntries(Object.entries(index).map(([key, position]) => [key, position >= 0 ? row[position] ?? '' : ''])))
    .map(task => ({ ...task, name: task.name.startsWith('\\') ? task.name.slice(1) : task.name }))
    .filter(task => task.name && !['TaskName', 'タスク名'].includes(task.name))
    .filter(task => !task.name.includes('\\'))
    .filter(task => {
      if (seen.has(task.name)) return false;
      seen.add(task.name);
      return true;
    });
}

export function maxSilenceGapMs(reportTimes, from, to) {
  const start = time(from), end = time(to);
  const points = reportTimes.map(time).filter(value => value >= start && value <= end).sort((a, b) => a - b);
  let max = 0, previous = start;
  for (const point of points) { max = Math.max(max, point - previous); previous = point; }
  return Math.max(max, end - previous);
}
