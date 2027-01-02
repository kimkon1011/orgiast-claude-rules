import { createHash } from 'node:crypto';

export const hash = value => createHash('sha256').update(value).digest('hex');
export const ledgerId = (title, owner) => hash(JSON.stringify([owner, title])).slice(0, 16);
export const jstDay = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
export const validId = id => typeof id === 'string' && /^[a-zA-Z0-9][\w.-]*$/.test(id);
const filled = value => typeof value === 'string' && !!value.trim();
const DAY = 86400000;
const PRIVATE_ARG = /(?:^|\s)(?:--?(?:cookie|token|password|api[-_]key|secret)|-b|-u)$/i;

export function requireValid(ok, reason) {
  if (!ok) throw new LedgerError(reason);
}
export class LedgerError extends Error {}

// Never include input, subprocess stderr, response headers or bodies in errors.
export function safeText(value) {
  requireValid(filled(value) && !/[\r\n\0]|(?:cookie|authorization|password|secret|token|api[-_ ]?key|パスワード|トークン)["']?\s*[:=： ]|\b(?:Bearer|Basic)\s+|(?:gh[pousr]_|github_pat_|sk-|AIza|eyJ)[\w.-]{10,}|https?:\/\/[^/\s]*@|[?&](?:sig|key|code|auth|signature)=/i.test(value),
    '空欄・改行・秘密を含む値は記録できません');
  return value.trim();
}

export function parseProbe(kind, raw, done, authEnv) {
  const probe = { kind };
  const value = safeText(raw);
  if (kind === 'command') {
    // JSON argv preserves spaces and Windows paths. Never invoke a shell.
    const argv = value.startsWith('[') ? JSON.parse(value) : value.split(/\s+/);
    requireValid(Array.isArray(argv) && argv.length && argv.every(filled), 'command は実行ファイルと引数の配列');
    requireValid(!argv.some(arg => PRIVATE_ARG.test(arg)), '認証情報を引数に含めないでください');
    probe.argv = argv.map(safeText);
    if (done.startsWith('regex:')) new RegExp(done.slice(6), 'u');
    requireValid(!/^(regex|contains):$/.test(done), '完了条件の検索値が必要です');
  } else if (kind === 'url-contains' || kind === 'file-regex') {
    const [target, ...rest] = value.split('|');
    const pattern = rest.join('|') || done;
    requireValid(filled(pattern), '検索値が必要です');
    if (kind === 'url-contains') {
      const url = new URL(target);
      requireValid(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password, 'URL が不正です');
      for (const name of url.searchParams.keys()) {
        requireValid(!/(?:token|cookie|secret|auth|password|key|signature|^sig$|^code$|session)/i.test(name),
          '認証情報は URL に含めず環境変数を使ってください');
      }
      if (authEnv) {
        requireValid(/^[A-Za-z_]\w*$/.test(authEnv) && url.protocol === 'https:', '認証は HTTPS と環境変数名のみ');
        probe.authEnv = authEnv;
      }
      probe.url = url.href;
      probe.contains = pattern;
    } else {
      new RegExp(pattern, 'u');
      probe.file = target;
      probe.regex = pattern;
    }
  } else {
    requireValid(kind === 'manual-evidence', 'probe-kind が不正です');
    probe.description = value;
  }
  return probe;
}

export function register(previous, fields, at) {
  const { title, owner, probe } = fields;
  const id = ledgerId(title, owner);
  const record = previous ?? { id, status: 'open', createdAt: at, warnCount: 0,
    history: [], routesTried: [], pushes: [], cycle: 0 };
  requireValid(record.id === id, '台帳の識別子が一致しません');
  const reset = previous && (record.status === 'closed' || JSON.stringify(record.probe) !== JSON.stringify(probe));
  const next = { ...record, ...fields, warnCount: record.warnCount + 1, warnedAt: at,
    history: [...record.history, { type: 'warn', at, prompted: !!fields.prompted }] };
  if (reset) {
    Object.assign(next, { status: 'open', cycle: record.cycle + 1, unchanged: 0, stage: null,
      value: undefined, closedAt: undefined, evidence: undefined });
    for (const key of ['place', 'preparedAt', 'steps', 'verifyProbe', 'groboRequestId', 'humanStep']) next[key] = fields[key];
  }
  return next;
}

export function readiness(row, request, now) {
  const missing = [];
  if (!validId(row.groboRequestId) || request?.status !== 'stopped'
    || (request.id && request.id !== row.groboRequestId)) missing.push('groboRequestId (stopped)');
  if (!filled(row.place) || (/^https?:/i.test(row.place) && !URL.canParse(row.place))) missing.push('place');
  if (!Array.isArray(row.steps) || !row.steps.length || row.steps.length > 3 || !row.steps.every(filled)) missing.push('steps (1〜3手)');
  const age = now - Date.parse(row.preparedAt);
  if (!(age >= 0 && age <= 30 * 60000)) missing.push('preparedAt (30分以内)');
  if (!filled(row.verifyProbe)) missing.push('verifyProbe');
  if (row.status !== 'open') missing.push('open');
  return { ready: !missing.length, missing };
}

export function isDone(row, value) {
  if (row.probe.kind === 'manual-evidence') {
    return filled(value) && !/^(?:報告|登録|連絡|依頼|確認|対応|APIを作成|明日追います)(?:だけ|した|しました|済み?)?[。！!]?$/u.test(value.trim());
  }
  if (row.probe.kind !== 'command') return row.done === 'false' ? value === false : value === true;
  if (row.done.startsWith('regex:')) return new RegExp(row.done.slice(6), 'u').test(value);
  if (row.done.startsWith('contains:')) return value.includes(row.done.slice(9));
  return value === row.done;
}

const stages = ['owner', 'other-seat', 'grobo-request', 'human-push'];
export function measure(row, value, { now, stopped, alternate, ready }) {
  const at = new Date(now).toISOString();
  const previous = row.value;
  const done = isDone(row, value);
  const baseline = previous === undefined;
  const changed = !baseline && previous !== value;
  const unchanged = changed || baseline ? 0 : (row.unchanged ?? 0) + 1;
  const urgent = Date.parse(row.deadline) - now < 7 * DAY;
  let stage = 'owner';
  let reason = baseline ? '初回観測' : '差分なし';
  if (done) {
    stage = 'closed';
    reason = '完了条件に一致';
  } else if (changed) {
    stage = 'progress';
    reason = '実測値が変化';
  } else if (row.humanStep) {
    stage = 'human-push';
    reason = '人の段';
  } else if (baseline && !stopped) {
    // There is no previous value to compare. A stopped poller still needs immediate rerouting.
    stage = 'baseline';
  } else {
    let level = stopped || unchanged >= 2 ? 1 : 0;
    if (stopped) reason = 'ポーラー停止';
    else if (unchanged >= 2) reason = '連続で差分なし';
    if (urgent && unchanged) {
      level = Math.max(level, Math.min(3, Math.max(0, stages.indexOf(row.stage)) + 1));
      reason = '期限まで7日未満・差分なし';
    }
    stage = stages[level];
    if (stage === 'other-seat' && !alternate) {
      stage = 'grobo-request';
      reason += '・振替先の心拍停止';
    }
  }
  if (stage === 'human-push' && !ready.ready) {
    stage = 'grobo-request';
    reason += '・本人への準備未完了';
  }
  const target = stage === 'owner' ? row.owner : stage === 'other-seat' ? alternate : null;
  const event = { type: 'tick', at, previous: previous ?? null, value, changed, baseline, unchanged, stage, reason, target };
  const next = { ...row, stage, value, unchanged, history: [...row.history, event] };
  if (changed) next.cycle++;
  if (done) Object.assign(next, { status: 'closed', closedAt: at });
  const result = { id: 'RL-' + row.id, owner: row.owner, ...event, next: done ? null : row.next };
  if (row.humanStep || stage === 'human-push' || stage === 'grobo-request') result.readiness = ready;
  return { next, result };
}

export function orderProposal(row, target, now) {
  const stamp = new Date(now + 9 * 3600000).toISOString().replace(/\D/g, '');
  const suffix = target === row.owner ? '' : '-to' + target + '-r1';
  const id = stamp.slice(0, 8) + '-' + stamp.slice(8, 12) + '-' + row.owner + '-RL-' + row.id + '-' + row.cycle + suffix;
  const body = [
    '指示ID: ' + id, 'RL-' + row.id + ' ' + row.title, '担当: ' + target,
    '実測: ' + JSON.stringify(row.probe) + ' / 完了条件: ' + row.done,
    '次の一手: ' + row.next, '試した経路: ' + JSON.stringify(row.routesTried),
    '社外送信・支払い・削除・契約・権限変更には金さんの承認が必要です。',
  ];
  if (row.deadline) body.push('期限: ' + row.deadline);
  return { id, body: body.join('\n') };
}

export function planPush(row) {
  const methods = ['mobile-push', 'chat-via-fuwa', 'calendar-15min'];
  const method = methods.find(m => !row.pushes.some(p => p.method === m));
  if (!method) return { skipped: '全方法を使用済み' };
  const prefix = { 'mobile-push': '金さんへ', 'chat-via-fuwa': 'ふわへ、金さんが利用中のチャットで次の1行を案内',
    'calendar-15min': '担当席へ、15分の予定の説明欄に次を記載' };
  const body = [prefix[method], row.title, row.place, row.steps.join(' → '), '完了後の確認はAIが実施（' + row.verifyProbe + '）'].join(' ／ ');
  const bodyHash = hash(body);
  if (row.pushes.some(p => p.bodyHash === bodyHash)) return { skipped: '同文を作成済み' };
  return { method, body, bodyHash };
}

export function summaryLine(rows, awaiting, now) {
  const day = jstDay(now);
  let moved = 0, warned = 0, prompted = 0;
  for (const row of rows) {
    const today = row.history.filter(e => jstDay(Date.parse(e.at)) === day);
    const first = row.history.find(e => e.changed || e.stage === 'closed');
    if (today.some(e => e.changed || e.stage === 'closed')) moved++;
    else if (today.some(e => e.type === 'warn' || e.type === 'tick' || e.type === 'probe-error')) warned++;
    if (first && today.includes(first) && row.history.slice(0, row.history.indexOf(first) + 1).some(e => e.prompted)) prompted++;
  }
  let waiting = '未取得';
  if (Array.isArray(awaiting) && !awaiting.some(item => item.warning)) {
    const oldest = awaiting.map(item => Date.parse(item.waitingSince)).sort((a, b) => a - b)[0];
    waiting = awaiting.length ? awaiting.length + '件・最古 ' + (Number.isFinite(oldest) ? new Date(oldest).toISOString() : '未取得') : '0件・最古 なし';
  }
  return '実体が動いた ' + moved + '件／警告だけ ' + warned + '件／指摘で初めて動いた ' + prompted + '件／金さん待ちの総量 ' + waiting;
}
