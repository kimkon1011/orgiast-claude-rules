import { checkProgressSummary } from './lib/check-progress-summary.mjs';
import { isKimHumanProgress, deliverHumanProgress } from './lib/auto-progress-human-inbox.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { checkOutput, pushDailyProgress } from './lib/auto-progress-daily.mjs';
import { isUnattendedRow, rowKey, originLine, isSessionProgressCheck, SESSION_CHECK_TIMEOUT_MS } from './auto-progress-ledger.mjs';
import { notifyOwner, resolveOwner } from './notify-owner.mjs';
import { resolveFleetLabel } from './lib/fleet-label.mjs';
import { reportCheckProgress } from './lib/auto-progress-heartbeat.mjs';
import { deliverDoneInbox, hasDoneInboxReceipt, usesKimDoneInbox } from './lib/auto-progress-done-inbox.mjs';

export const CHECK_ERROR_PATTERNS = [
  /Cannot find path/i,
  /パスが存在しない/,
  /is not recognized/i,
  /command not found/i,
  /No such file/i,
  /ParserError/,
  /SyntaxError/,
  /CommandNotFoundException/,
  /ItemNotFoundException/,
];

export const CHECK_TIMEOUT_MS = 30000;
export const NETWORK_CHECK_TIMEOUT_MS = 90000;
// fleet-mail.mjs --sent-status は内側 spawn が 200 秒・GAS ロック待ちで最大約183秒かかる。
// 外側の上限は内側より長く、かつ MAX_CHECK_TIMEOUT_MS 以下にする。
export const FLEET_MAIL_CHECK_TIMEOUT_MS = 210000;
export const MAX_CHECK_TIMEOUT_MS = 300000;
export const NETWORK_TRANSIENT_PATTERN = /Could not resolve host|Failed to connect|timed out/i;
// check の出力上限。64KB は gh/git 系のログ出力で簡単に超え、ENOBUFS で判定不能になっていた。
export const CHECK_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
export const UNMET_INTERVAL_MS = 6 * 3600000;
// 外部の成果を読まず、時計と定数だけで決まる典型的な判定。
// 登録時だけでなく、旧台帳を評価する watch からも同じ判定を使う。
export function isTimeOnlyCheck(command) {
  const text = String(command || '');
  if (!/Date\.(?:now|parse)|new\s+Date|Get-Date|date\s+['"]?\+%s/i.test(text)) return false;
  if (/\b(?:fs|require|import|child_process|fetch|argv|env|stdin|readFile|Test-Path|Get-Content)\b/i.test(text)) return false;
  const code = text.replace(/(['"])(?:(?!\1)[^\\]|\\.)*\1/g, match => {
    return /Date|date\s+.*%s/i.test(match) ? match.slice(1, -1) : '';
  }).replace(/(['"])(?:(?!\1)[^\\]|\\.)*\1/g, '');
  const words = code.match(/[A-Za-z_$][\w$]*/g) || [];
  const allowed = new Set(['node', 'exe', 'e', 'eval', 'process', 'exit', 'exitCode', 'Date', 'now', 'parse', 'new', 'getTime', 'valueOf', 'if', 'else', 'true', 'false', 'powershell', 'pwsh', 'NoProfile', 'Command', 'Get', 'date', 's', 'DateTime', 'datetime', 'int', 'long', 'gt', 'ge', 'lt', 'le', 'eq', 'ne', 'and', 'or', 'not', 'test']);
  return words.every(word => word === '$' || allowed.has(word));
}
export function hasCheckError(stderr) {
  return CHECK_ERROR_PATTERNS.some(pattern => pattern.test(stderr));
}

// Rewrite drive-rooted path tokens only, preserving shell escapes elsewhere.
export function normalizeCheckForBash(command) {
  return String(command).replace(/(["'])([A-Za-z]:\\[^\r\n]*?)\1|\b[A-Za-z]:\\[^\s"';&|<>]*/g,
    (match, quote, quotedPath) => quote
      ? quote + quotedPath.replace(/\\(?!["'])/g, '/') + quote
      : match.replace(/\\/g, '/'));
}
export function hasCheckCrash(stderr) {
  return /^node:internal|^\s*throw err;|^Error: Cannot find module|MODULE_NOT_FOUND|^\w*Error: .*\r?\n\s+at |No such file or directory|command not found/m.test(stderr);
}

/** 二重引用符内の $env: を bash が展開する問題の静的検査 */
export function hasBashEnvExpansion(command) {
  return /(?<!\\)\$env:/i.test(command);
}

/** squash merge 後の main では成立しない、ブランチコミット依存の着地判定。 */
export function isSquashUnsafeLandingCheck(check) {
  const command = String(check || '');
  const branchCommitAncestor = /\bmerge-base\b/i.test(command)
    && /--is-ancestor\b/i.test(command)
    && /(?<![0-9a-f])[0-9a-f]{7,40}(?![0-9a-f])/i.test(command);
  if (branchCommitAncestor) return true;

  const logsMain = /\bgit\s+log\b[^\r\n|;&]*(?:origin\/(?:main|master))\b/i.test(command);
  const pipesToGrep = /\|\s*grep\b/i.test(command);
  const identifiesPr = /\(#\d+\)/.test(command)
    || /--grep(?:=|\s+)(?:["'][^"']*)?#\d+/i.test(command);
  return logsMain && pipesToGrep && !identifiesPr;
}

/** Quoted/relative script paths are resolved against the check's working directory.
 * This is a literal source scan, not a shell parser or an audit of imported files.
 */
export function sessionStateReference(row, { home } = {}) {
  const tokens = String(row.check || '').match(/"[^"\n]*"|'[^'\n]*'|[^\s;|&<>]+/g) || [];
  for (const token of tokens) {
    let file = token.replace(/^(['"])(.*)\1$/, '$2');
    if (!/\.(?:mjs|js|ps1|py)$/i.test(file)) continue;
    file = file.replace(/\\/g, '/');
    if (home && file.startsWith('~/')) file = path.join(home, file.slice(2));
    file = path.resolve(row.checkCwd || row.cwd || process.cwd(), file);
    let source;
    try { source = fs.readFileSync(file, 'utf8'); }
    catch (error) {
      // Missing scripts are diagnosed by the existing trial execution.
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      throw error;
    }
    // Also normalize doubled backslashes in JS/Python string literals.
    const normalized = source.replace(/\\+/g, '/').toLowerCase();
    if (['appdata/local/temp/claude/', 'nightly-repo/.scratch/', '/tmp/'].some(value => normalized.includes(value))) return file;
  }
  return null;
}

export function checkPatternWarnings(command) {
  return /(?<!\\)\$(?=[/'"])/.test(String(command || '')) && /readFile|Get-Content|grep|Select-String|\.log/i.test(command)
    ? ['末尾の $ は CRLF や exit=0 rounds=1 の追加フィールドで不一致になり得ます。実際の成功行を使って検証し、改行を正規化するか exit=0(?:\\s|$) のように境界を指定してください。'] : [];
}
/**
 * addCheck の事前確認:
 * 1. 静的検査（セッション限定の中間状態・$env: 展開の検出）
 * 2. 試し実行
 * 戻り値: { ok, code, text, stderr, preflight }
 *   ok=false → 登録拒否（exit 2）
 *   preflight=already_met → exit 0 で達成済み
 *   preflight=unmet → exit 1 で未達（正常）
 *   preflight=session_state → セッション限定の中間ファイル参照を検出
 *   preflight=static_error → $env: 展開を検出
 *   preflight=stderr_error → stderr にエラー印を検出
 */
export function preflightCheck(row, { home, forceCheck = false, allowSessionState = false, spawnImpl, shellPath } = {}) {
  if (!allowSessionState && sessionStateReference(row, { home })) {
    const msg = '完了判定はセッションが書く中間ファイルではなく、外部の一次情報（公開ページ・API・gh・タスクスケジューラ等）を直接照会してください。セッションが落ちると中間ファイルが更新されず、完了を検知できません（2026-11-06 実害）。例外として登録する場合だけ --allow-session-state を指定してください。';
    return { ok: false, code: 2, text: msg, stderr: msg, preflight: 'session_state' };
  }
  for (const warning of checkPatternWarnings(row.check)) console.error(`check preflight 警告: ${warning}`);
  // 静的検査
  if (!forceCheck && isSquashUnsafeLandingCheck(row.check)) {
    const msg = 'squash マージ後はブランチのコミット SHA・件名が main に残らないため、この check は永久に未達になります。PR の着地は `git log origin/main --format=%s | grep -qF \'(#<PR番号>)\'` か `gh pr view <番号> --json state -q .state | grep -qx MERGED` で判定してください';
    return { ok: false, code: 2, text: msg, stderr: msg, preflight: 'static_error' };
  }
  if (!forceCheck && hasBashEnvExpansion(row.check)) {
    const msg = [
      `静的検査に失敗しました。check 文字列に '$env:' が含まれています。`,
      `bash が '$env' を展開し、空文字に置換されます。`,
      `PowerShell の '$env:' 変数を使う場合は、単一引用符で囲むか '\\$env:' とエスケープしてください。`,
      `例: powershell -NoProfile -Command 'if ((Get-Item $env:USERPROFILE\\\\.claude\\\\...))'`,
      `例: powershell -NoProfile -Command "if ((Get-Item \\$env:USERPROFILE\\\\.claude\\\\...))"`,
    ].join('\n');
    return { ok: false, code: 2, text: msg, stderr: msg, preflight: 'static_error' };
  }
  // 試し実行
  const result = executeCheck(row, { home, spawnImpl, shellPath });
  if (result.code === 0) {
    return { ok: true, code: 0, text: result.text, stderr: result.stderr, preflight: 'already_met' };
  }
  if (result.code !== 1 && result.code !== 3) {
    // タイムアウトは登録時に reject せず trial として通し、初回巡回で正しく判定する。
    if (result.code === null && /上限を超えました/.test(result.text)) {
      return { ok: true, code: null, text: result.text, stderr: result.stderr, preflight: 'trial_timeout' };
    }
    const msg = `check が実行できませんでした: ${result.text}`;
    return { ok: false, code: null, text: msg, stderr: result.stderr, preflight: 'exec_error' };
  }
  // 非ゼロ終了
  if (!forceCheck && hasCheckError(result.stderr || '')) {
    const tail = (result.stderr || '').slice(-500);
    const msg = [
      `check がエラーで終了しました(exit ${result.code})。stderr の末尾(500字):`,
      tail,
      '',
      '修正方法:',
      '・コマンドの構文を確認してください。',
      "・PowerShell の $env: 変数は bash に展開されます。単一引用符で囲むか \\$env: とエスケープしてください。",
      '・上記で解決しない場合は --force-check で強制登録できます。',
    ].join('\n');
    return { ok: false, code: 2, text: msg, stderr: result.stderr, preflight: 'stderr_error' };
  }
  return { ok: true, code: result.code, text: result.text, stderr: result.stderr, preflight: result.code === 1 ? 'unmet' : 'stalled' };
}
// GitHub ログ取得のようにネットワーク待ちが支配的な check は既定90秒、行の明示値を最優先にする。
// 行の値が不正・過大なときはコマンド別の既定と上限（300秒）へ丸める。check 自体を無制限にはしない。
export function resolveCheckTimeout(row) {
  const value = Number(row?.checkTimeoutMs);
  return Number.isFinite(value) && value > 0 ? Math.min(value, MAX_CHECK_TIMEOUT_MS)
    : isFleetMailCheck(row?.check) ? FLEET_MAIL_CHECK_TIMEOUT_MS
      : isNetworkCheck(row?.check) ? NETWORK_CHECK_TIMEOUT_MS
        : isSessionProgressCheck(row) ? SESSION_CHECK_TIMEOUT_MS : CHECK_TIMEOUT_MS;
}
export function isNetworkCheck(command) {
  return /(?:^|[;&|]\s*|\b)(?:git(?:\s+-[a-zA-Z0-9=\s.:\/\\\-]+)*\s+(?:fetch|ls-remote|pull|push)\b|gh\s+|curl\s+)/i.test(String(command || ''));
}
export function isFleetMailCheck(command) {
  const text = String(command || '');
  return /auto-progress-fleet-mail-check\.mjs/.test(text) || /fleet-mail\.mjs[\s\S]*--sent-status/.test(text);
}
export const oneLine = (value, limit = 240) => String(value || '').split(/\r?\n/, 1)[0].trim().slice(0, limit);
export const lastLine = value => String(value || '').trim().split(/\r?\n/).at(-1)?.trim().slice(0, 240) || '';
export function resolveCheckShell({ platform = process.platform, env = process.env, exists = fs.existsSync } = {}) {
  if (platform !== 'win32') return null;
  if (env.ORGIAST_CHECK_SHELL) return env.ORGIAST_CHECK_SHELL;
  const candidates = [
    env.ProgramFiles && path.win32.join(env.ProgramFiles, 'Git', 'bin', 'bash.exe'),
    env['ProgramFiles(x86)'] && path.win32.join(env['ProgramFiles(x86)'], 'Git', 'bin', 'bash.exe'),
    env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe'),
  ];
  return candidates.find(candidate => candidate && exists(candidate)) || null;
}
export function executeCheck(row, { home, spawnImpl = spawnSync, shellPath = resolveCheckShell() } = {}) {
  const timeout = resolveCheckTimeout(row);
  const options = { cwd: row.checkCwd || row.cwd, encoding: 'utf8',
    timeout, maxBuffer: CHECK_MAX_BUFFER_BYTES, windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', ORGIAST_HOME: home, ORGIAST_CHECK_TIMEOUT_MS: String(timeout) } };
  const run = () => shellPath ? spawnImpl(shellPath, ['-c', normalizeCheckForBash(row.check)], options)
    : spawnImpl(row.check, { ...options, shell: true });
  let result = run();
  let networkTransient = (result.error || result.status !== 0)
    && NETWORK_TRANSIENT_PATTERN.test(`${result.stdout || ''}\n${result.stderr || ''}\n${result.error?.message || ''}`);
  if (networkTransient) {
    result = run();
    networkTransient = (result.error || result.status !== 0)
      && NETWORK_TRANSIENT_PATTERN.test(`${result.stdout || ''}\n${result.stderr || ''}\n${result.error?.message || ''}`);
  }
  const gotStderr = String(result.stderr || '');
  const code = networkTransient || result.error || result.signal || (result.status !== 0 && hasCheckCrash(gotStderr)) ? null : result.status;
  // spawnSync の生メッセージ（… bash.exe ETIMEDOUT）はシェル故障に見えるため、上限超過と延長方法を書く。
  // 生の `spawnSync ... bash.exe ENOBUFS` はシェル故障に見えるため、上限と縮め方を書く。
  const overflowed = result.error?.code === 'ENOBUFS';
  const failure = result.error?.code === 'ETIMEDOUT'
    ? `check が ${options.timeout / 1000} 秒の上限を超えました（遅い check は --add-check --timeout <秒> で延長・最大 ${MAX_CHECK_TIMEOUT_MS / 1000} 秒）`
    : overflowed
      ? `check の出力が ${CHECK_MAX_BUFFER_BYTES / 1024 / 1024}MB の上限を超えました（check の出力を減らすか、末尾だけ出す形（例: 2>&1 | tail -c 4000）に直してください）`
      : oneLine(result.error?.message || gotStderr) || code;
  const timedOut = result.error?.code === 'ETIMEDOUT';
  const transientNote = networkTransient ? 'ネットワーク一過性エラー（1回再試行後）: ' : '';
  return { code, ...(timedOut ? { timedOut: true } : {}), ...(overflowed ? { overflowed: true } : {}), ...(networkTransient ? { networkTransient: true } : {}), stdout: String(result.stdout || ''), text: timedOut || overflowed ? `判定不能: ${transientNote}${failure}\n${String(result.stdout || '').trim()}` : networkTransient ? `判定不能: ${transientNote}${oneLine(result.stdout || gotStderr)}` : code === null ? `check エラー: ${failure}` : String(result.stdout || '').trim() || (code === 0 ? '達成を確認' : code === 1 ? '未達' : code === 3 ? '止まっている' : `check エラー: ${failure}`), stderr: gotStderr };
}
export { checkProgressSummary } from './lib/check-progress-summary.mjs';
export function pendingAction(row) {
  const human = !String(row.nextClaude || '').trim() && /待ち|受け取ったら|返信|貼|承認/.test([row.label, row.promise, row.nextKim].join(' '));
  if (human) return `あなたの作業待ち: ${row.label || row.promise}\n${row.ask || row.promise || ''}`;
  return `Claude の次の手: ${oneLine(row.nextClaude || 'check の実行ログと対象の受け口を調査し、原因を修正して再確認する')}${row.ask ? `\n${row.ask}` : ''}`;
}
export function queueCheckFollowup(home, row, result) {
  const file = path.join(home, '.claude', 'next-session.md');
  const marker = `<!-- auto-progress-check:${createHash('sha256').update(rowKey(row) + row.check + row.deadlineAt).digest('hex').slice(0, 20)} -->`;
  let text = ''; try { text = fs.readFileSync(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (text.includes(marker)) return;
  const item = `- [ ] [auto-progress] ${oneLine(row.label || row.promise)}: ${oneLine(result.text)}。${pendingAction(row)} ${marker}\n`;
  text = /^## 残TODO\s*$/m.test(text) ? text.replace(/(^## 残TODO\s*$)/m, `$1\n${item}`) : `${text}\n## 残TODO\n${item}`;
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text);
}
export async function checkPromise(row, { home, now, patch, io = {}, suppressNotices = false }) {
  if (isTimeOnlyCheck(row.check)) return 'time_only';
  let result;
  try {
    result = row.status === 'done' && row.checkResult === 'done'
      ? { code: 0, text: row.checkText } : await (io.executeCheck ?? executeCheck)(row, { home });
  } catch (error) { result = { code: null, ...(error.code === 'ETIMEDOUT' ? { timedOut: true } : {}), text: `check エラー: ${error.message || error}` }; }
  // 出力上限超過も「判定不能」。check エラー扱いにすると、動いている check が毎回失敗として積まれる。
  const state = result.timedOut || result.overflowed || result.networkTransient ? 'unknown' : result.code === 0 ? 'done' : result.code === 1 ? 'unmet' : result.code === 3 ? 'stalled' : 'error';
  const overdue = now >= Date.parse(row.deadlineAt);
  const changes = { lastCheckOutput: checkOutput(result.stdout ?? result.text), checkResult: state, checkText: state === 'stalled' ? lastLine(result.stdout ?? result.text) : String(result.text || ''), checkStderr: String(result.stderr || ''), lastCheckedAt: new Date(now).toISOString(),
    verdict: state === 'done' ? 'done' : state === 'stalled' ? 'stalled' : state === 'unknown' ? 'check_unknown' : state === 'error' ? 'check_error' : overdue ? 'unmet' : 'in_progress',
    ...(state === 'stalled' ? { reason: lastLine(result.stdout ?? result.text), source: 'check-stalled' } : {}),
    ...(state === 'done' ? { status: 'done', ...(!hasDoneInboxReceipt(row) ? { doneNotifyPending: true } : {}), doneAt: row.doneAt || new Date(now).toISOString() } : {}) };
  if (patch(rowKey(row), changes) === false) return 'ledger_error';
  if (state === 'stalled') { Object.assign(row, changes); return state; }
  if (changes.verdict === 'in_progress' && !isKimHumanProgress(row)) {
    Object.assign(row, changes);
    if (!suppressNotices) await pushDailyProgress(home, row, { now, patch, io });
    // 人への具体的な依頼は毎朝の進捗とは別に既存の回収経路を保つ。
    if (!pendingAction(row).startsWith('あなたの作業待ち:')) return state;
  }
  if (isKimHumanProgress(row) && (!suppressNotices || state === 'done')) {
    Object.assign(row, changes);
    if (state === 'error' || (state === 'unmet' && overdue)) (io.queueCheckFollowup ?? queueCheckFollowup)(home, row, result);
    const delivery = await deliverHumanProgress(home, row, { now, io });
    const receipt = { checkNotifiedResult: state, ...(state === 'done' ? {
      doneInboxId: delivery.id, doneInboxVerifiedAt: new Date(now).toISOString(),
      doneNotifiedAt: new Date(now).toISOString(), doneNotifyPending: false,
    } : {}) };
    if (patch(rowKey(row), receipt) === false) return 'ledger_error';
    Object.assign(row, receipt);
    if (changes.verdict === 'in_progress' && !suppressNotices) await pushDailyProgress(home, row, { now, patch, io });
    return state;
  }
  if (state === 'done') {
    if (hasDoneInboxReceipt(row)) return state;
    const next = String(row.nextClaude || '').trim();
    const checkSummary = oneLine(row.check, 240);
    const message = `✅ check 達成: ${oneLine(row.label || row.promise, 160)}\n${changes.checkText}\n確認コマンド: ${checkSummary}\n作業ID: ${row.sessionId || rowKey(row)}\n${next ? `作業全体の完了は未確認です。Claude の次の手（実行状況を確認して続行）: ${next.slice(0, 1800)}` : 'kim がすること: なし'}`;
    const delivery = await deliverDoneInbox(home, [row], message, { now, io });
    const receipt = { ...delivery.receipt, checkNotifiedResult: 'done' };
    if (patch(rowKey(row), receipt) === false) return 'ledger_error';
    Object.assign(row, changes, receipt);
    return state;
  }
  Object.assign(row, changes);
  await reportCheckProgress(home, row, result, { now, patch, io });
  if (suppressNotices || (state === 'unmet' && usesKimDoneInbox(row, home) && !pendingAction(row).startsWith('あなたの作業待ち:'))) return state;
  if (state === 'unmet') {
    const lastNotified = Date.parse(row.lastUnmetNotifiedAt || (!overdue ? row.ts : '')) || 0;
    if ((!overdue || row.checkNotifiedResult === 'unmet') && now - lastNotified < (overdue ? 24 * 3600000 : UNMET_INTERVAL_MS)) return state;
    if (overdue) (io.queueCheckFollowup ?? queueCheckFollowup)(home, row, result);
    const message = `${overdue ? `期限切れ（${row.deadlineAt}）: ${row.label || row.promise}` : `未達: ${row.label || row.promise}`}\n${checkProgressSummary(changes.checkText)}\n${pendingAction(row)}`;
    const owner = row.owner || resolveOwner({ home });
    const origin = originLine(row, { label: io.label ?? resolveFleetLabel(home), localOwner: owner, home });
    const delivery = await (io.notifyOwner ?? notifyOwner)(owner, `${origin}\n${message}`, { home, now, kind: state === 'done' && !isUnattendedRow(row, home) ? 'done-requested' : pendingAction(row).startsWith('あなたの作業待ち:') ? 'action' : 'automatic', session: row });
    if (!['dm', 'session-inbox', 'toast', 'inbox', 'deferred'].includes(delivery?.delivered)) throw new Error(delivery?.reason || 'DM not delivered');
    const notifyChanges = { lastUnmetNotifiedAt: new Date(now).toISOString(), ...(overdue ? { checkNotifiedResult: 'unmet' } : {}) };
    if (patch(rowKey(row), notifyChanges) === false) return 'ledger_error';
    Object.assign(row, notifyChanges);
    return state;
  }
  if (state !== 'done') (io.queueCheckFollowup ?? queueCheckFollowup)(home, row, result);
  // State, not volatile stdout/count/timestamps, determines duplicate delivery.
  if (row.checkNotifiedResult === state) return state;
  const message = `確認処理エラー: ${oneLine(row.label || row.promise, 80)} ${oneLine(result.stderr || changes.checkText)}\n${pendingAction(row)}（next-session.md に起票）`;
  const owner = row.owner || resolveOwner({ home });
  const origin = originLine(row, { label: io.label ?? resolveFleetLabel(home), localOwner: owner, home });
  const delivery = await (io.notifyOwner ?? notifyOwner)(owner, `${origin}\n${message}`, { home, now, kind: state === 'done' && !isUnattendedRow(row, home) ? 'done-requested' : pendingAction(row).startsWith('あなたの作業待ち:') ? 'action' : 'automatic', session: row });
  if (!['dm', 'session-inbox', 'toast', 'inbox', 'deferred'].includes(delivery?.delivered)) throw new Error(delivery?.reason || 'DM not delivered');
  patch(rowKey(row), { checkNotifiedResult: state });
  return state;
}
