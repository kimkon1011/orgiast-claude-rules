const { targetCount, readConfig, readSnapshot, readRefreshConfig, readLastRefreshAt, inRefreshHours } = require('./mobile-state.cjs');
const { newRetryState, canAttemptMobileOpen, recordMobileOpenAttempt } = require('./route');
const fs = require('node:fs');
const path = require('node:path');

// git worktree 判定（tools/reopen-lost-sessions.mjs の resolveReopenFolder と同じ基準。
// 拡張ホストでは git を呼ばず fs だけで判定する）。フォルダ自身か祖先に `.git` ファイルが
// あり内容の gitdir: が `...worktrees/...` を含む、または正規化パスが `\.claude\worktrees\`
// を含む場合に worktree。`.git` ディレクトリ（メイン checkout）に到達したら打ち切って false。
function isWorktreeFolder(folder, fsImpl = fs) {
  if (typeof folder !== 'string' || !folder) return false;
  const norm = folder.replace(/\//g, '\\').toLowerCase();
  if (norm.includes('\\.claude\\worktrees\\')) return true;
  let dir = path.resolve(folder);
  while (true) {
    const gitPath = path.join(dir, '.git');
    try {
      const stat = fsImpl.statSync(gitPath);
      if (stat.isFile()) {
        const content = fsImpl.readFileSync(gitPath, 'utf8');
        if (/gitdir\s*:\s*[^\r\n]*worktrees/i.test(content)) return true;
        return false; // 通常の gitdir ファイル（サブモジュール等）は worktree ではない
      }
      if (stat.isDirectory()) return false; // メイン checkout 配下。worktree ではない
    } catch { /* この階層に .git は無い: 親へ */ }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return false;
}

// A loopback socket is an OS-owned mutex shared by all VS Code windows. A dead
// host releases it automatically; there is no stale-file deletion race.
function createOwnershipLease(port = 39741) {
  const net = require('node:net');
  let server, pending;
  return {
    async acquire() {
      if (server?.listening) return true;
      if (pending) return pending;
      pending = new Promise((resolve, reject) => {
        const candidate = net.createServer((socket) => socket.destroy());
        candidate.once('error', (error) => {
          if (error.code === 'EADDRINUSE') resolve(false);
          else reject(error);
        });
        candidate.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
          server = candidate;
          server.unref();
          resolve(true);
        });
      }).finally(() => { pending = null; });
      return pending;
    },
    port() { return server?.address()?.port; },
    release() { if (server) server.close(); server = undefined; },
  };
}

const DEFAULT_AUTO_TITLE_PREFIXES = Object.freeze(['スマホ用セッション', '待機']);

function buildAutoTitleRe(prefixes) {
  const unique = [...new Set((Array.isArray(prefixes) ? prefixes : [prefixes])
    .filter(prefix => typeof prefix === 'string' && prefix.trim()))];
  if (!unique.length) {
    return /^(?:remote-control-|\d{3}[-｜|])+[a-z]+-[a-z]+$/i;
  }
  const escaped = unique.map(prefix => prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .map(prefix => `${prefix}[-｜|]`).join('|');
  return new RegExp(`^(?:remote-control-|${escaped}|\\d{3}[-｜|])+[a-z]+-[a-z]+$`, 'i');
}
let autoTitleRe = buildAutoTitleRe(DEFAULT_AUTO_TITLE_PREFIXES);

function setAutoTitlePrefixes(prefixes = DEFAULT_AUTO_TITLE_PREFIXES) {
  autoTitleRe = buildAutoTitleRe(prefixes);
}

// No custom title: Claude changes its natural title after the first prompt. Custom
// names suppress that signal and renameSessionTab now opens an interactive dialog.
function isWaitingTab(tab) {
  const label = typeof tab === 'string' ? tab : String(tab?.label ?? '');
  return label === 'Claude Code' || autoTitleRe.test(label);
}
function createPool({ tabs, open, publish, own = () => true, stopped = () => false, now = Date.now }) {
  let running;
  let retry = newRetryState();
  return {
    ensure(count, canOpen = () => true) {
      if (stopped()) return Promise.resolve();
      if (running) return running;
      running = (async () => {
        if (!await own() || stopped()) return;
        let waiting = tabs().filter(isWaitingTab).length;
        publish(waiting, count);
        while (!stopped() && waiting < count) {
          if (!canOpen() || !canAttemptMobileOpen(retry, now())) break;
          const opened = await open();
          retry = recordMobileOpenAttempt(retry, now(), opened);
          if (!opened) break;
          const next = tabs().filter(isWaitingTab).length;
          if (next <= waiting) break; // No acknowledged empty tab: don't blindly retry.
          waiting = next;
          publish(waiting, count);
        }
      })().finally(() => { running = null; });
      return running;
    }
  };
}
// --- 定期リフレッシュ判定（純粋関数） ---
// 待機タブのうち最古の 1 本を閉じ、補充で新セッションとして作り直す（スマホ一覧の上に出すため）。
const REFRESH_MIN_AGE_MS = 10 * 60000; // 出現から 10 分未満は対象外（レース回避）
const RC_IN_USE_THRESHOLD_MS = 30 * 60000; // RC 最終操作から 30 分未満は使用中とみなす
// tabs: [{ label, appearedAt, isActive, rcConnected, rcLastActivityAt, tab }]。force=true（URI の refresh=1）は時間帯・間隔・無効設定を無視する。
// 不足中（待機数 < target）は常に no。補充を優先する。
// openedTabs: この exthost が openMobileTab() で開いたタブの Set。自分で開いていないタブは閉じない。
function decideRefresh({ now, minutes, hoursOk, lastRefreshAt, target, tabs, force = false, openedTabs }) {
  const waiting = tabs.filter(isWaitingTab);
  if (waiting.length < target) return { refresh: false, reason: 'shortage', waiting: waiting.length };
  if (!force) {
    if (!(minutes > 0)) return { refresh: false, reason: 'disabled', waiting: waiting.length };
    if (!hoursOk) return { refresh: false, reason: 'outside-hours', waiting: waiting.length };
    if (lastRefreshAt && now - lastRefreshAt < minutes * 60000) return { refresh: false, reason: 'interval', waiting: waiting.length };
  }
  const candidates = waiting.filter((tab) => {
    // 所有記録がない場合も閉じない（安全側）。
    if (!tab.tab || !openedTabs?.has(tab.tab)) return false;
    if (tab.isActive) return false;
    if (now - tab.appearedAt < REFRESH_MIN_AGE_MS) return false;
    // RC で使用中のタブはリフレッシュ対象外
    if (tab.rcConnected) return false;
    if (tab.rcLastActivityAt && now - tab.rcLastActivityAt < RC_IN_USE_THRESHOLD_MS) return false;
    return true;
  });
  if (candidates.length === 0) return { refresh: false, reason: 'no-candidate', waiting: waiting.length };
  const tab = candidates.reduce((oldest, current) => (current.appearedAt < oldest.appearedAt ? current : oldest));
  return { refresh: true, reason: 'ok', tab, waiting: waiting.length, ageMinutes: Math.floor((now - tab.appearedAt) / 60000) };
}
// --- worktree ウィンドウの待機タブ掃除（純粋関数） ---
// git worktree 専用ウィンドウは待機タブの補充を担わないが、過去にリーズを取って作った
// 未使用待機タブは閉じて通常ウィンドウの補充に任せる。閉じるのは待機タブ（ラベル 'Claude Code'）
// かつ非アクティブなものだけ。会話が始まったタブ（ラベルが変わった・アクティブ）は絶対に閉じない。
// startup=true（ウィンドウ起動直後）は古さ不問で 1 本。それ以外は decideRefresh と同じ 10 分以上。
// tabs: [{ label, appearedAt, isActive, tab }]。閉じるタブが無ければ null。
function decideWorktreeCleanup({ tabs, now = Date.now(), startup = false, openedTabs }) {
  const waiting = tabs.filter(isWaitingTab);
  const candidates = waiting.filter((tab) => {
    // 所有記録がない場合も閉じない（安全側）。
    if (!tab.tab || !openedTabs?.has(tab.tab)) return false;
    return !tab.isActive && (startup || now - (tab.appearedAt ?? 0) >= REFRESH_MIN_AGE_MS);
  });
  if (!candidates.length) return null;
  return candidates.reduce((oldest, current) => ((current.appearedAt ?? 0) < (oldest.appearedAt ?? 0) ? current : oldest));
}
// --- 余剰待機タブの自動削減判定（純粋関数） ---
// 待機タブ（isWaitingTab）が target を超えたとき、超過分を古い順に閉じる。
// 閉じる条件:
// - isWaitingTab(tab) が真、isActive が偽
// - 出現から 10 分以上経過
// - user メッセージなし（false）または不明（undefined）。false を優先し、各区分内は古い順。
// - 1 回の実行で閉じるのは最大 maxClose（既定 10）本。target 本は必ず残す。openedTabs の記録は不問。
function decideTrimExcess({ tabs, target, now = Date.now(), maxClose = 10, minAgeMs = REFRESH_MIN_AGE_MS }) {
  if (!Array.isArray(tabs)) return [];
  const waiting = tabs.filter(isWaitingTab);
  if (waiting.length <= target) return [];
  const maxTrimCount = Math.min(waiting.length - target, maxClose);
  if (maxTrimCount <= 0) return [];

  const candidates = waiting.filter((tab) => {
    if (tab.isActive) return false;
    if (now - (tab.appearedAt ?? 0) < minAgeMs) return false;
    if (tab.hasUserMessage !== false && tab.hasUserMessage !== undefined) return false;
    return true;
  });

  candidates.sort((a, b) =>
    Number(a.hasUserMessage !== false) - Number(b.hasUserMessage !== false) ||
    (a.appearedAt ?? 0) - (b.appearedAt ?? 0));
  return candidates.slice(0, maxTrimCount);
}

// 空の Remote Control 予備はちょうどこの本数だけ残す（オーナー指定）。
const EMPTY_SPARE_KEEP = 3;
// 補充の前に、空の予備が EMPTY_SPARE_KEEP を超えていれば古い余分だけを返す。
// 空でないセッション、オーナーの返事待ち、アクティブなタブは返さない。
// session: { id, appearedAt, empty, awaitingOwner, isActive }
function selectExcessEmptySpares(sessions, { keep = EMPTY_SPARE_KEEP } = {}) {
  if (!Array.isArray(sessions) || !(keep >= 0)) return [];
  const empty = sessions.filter((session) => session
    && session.empty === true
    && session.awaitingOwner !== true
    && typeof session.id === 'string'
    && session.id);
  if (empty.length <= keep) return [];
  const closable = empty.filter((session) => !session.isActive);
  closable.sort((a, b) => (a.appearedAt ?? 0) - (b.appearedAt ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return closable.slice(0, empty.length - keep);
}

// 利用者が VS Code ウィンドウを操作中か判定する純粋関数。
// vscode.window.state.focused && vscode.window.state.active !== false。
// active が無い古い VS Code では focused だけで判定する。
function isUserActive(windowState) {
  if (!windowState) return false;
  if (windowState.focused !== true) return false;
  if (typeof windowState.active === 'boolean' && windowState.active === false) return false;
  return true;
}

module.exports = {
  get AUTO_TITLE_RE() { return autoTitleRe; },
  DEFAULT_AUTO_TITLE_PREFIXES, buildAutoTitleRe, setAutoTitlePrefixes, targetCount, readConfig, readSnapshot, createOwnershipLease, isWaitingTab, createPool, isUserActive,
  REFRESH_MIN_AGE_MS, RC_IN_USE_THRESHOLD_MS, decideRefresh, readRefreshConfig, readLastRefreshAt, inRefreshHours,
  isWorktreeFolder, decideWorktreeCleanup, decideTrimExcess, EMPTY_SPARE_KEEP, selectExcessEmptySpares,
};
