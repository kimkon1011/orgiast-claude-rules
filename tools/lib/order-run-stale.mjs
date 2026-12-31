import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const marker = 'STALE-RELEASED.json';
const ignored = new Set(['PID.txt', 'LAUNCH.lock', 'LAUNCH-BREAKAWAY.txt', 'prompt.txt', marker]);
const releaseReason = '完了記録(DONE/EXIT)も心拍も無いまま規定時間超過→実行中扱いを解除（プロセスは停止しない）';

export function encodeProjectDir(dir) {
  return dir.replace(/[^A-Za-z0-9]/g, '-');
}

function mtime(file) {
  return fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
}

function newest(dir, accept, descend = true) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }
  let latest = 0;
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isFile() && accept(entry.name)) latest = Math.max(latest, mtime(file));
    if (descend && entry.isDirectory()) latest = Math.max(latest, newest(file, accept, false));
  }
  return latest;
}

export function lastHeartbeatMs({ caseDir, projectsDir }) {
  return Math.max(
    newest(caseDir, name => !ignored.has(name)),
    newest(path.join(projectsDir, encodeProjectDir(caseDir)), name => name.endsWith('.jsonl')),
  );
}

export function launchedMs(caseDir) {
  return Math.max(mtime(path.join(caseDir, 'LAUNCH.lock')), mtime(path.join(caseDir, 'PID.txt')));
}

export function staleMinutes() {
  return Number(process.env.ORDER_POLL_STALE_MINUTES) || 90;
}

export function staleGuard({
  caseDir, id, pc, now = Date.now(), minutes = staleMinutes(),
  projectsDir = process.env.ORDER_POLL_PROJECTS_DIR || path.join(os.homedir(), '.claude', 'projects'),
  log = () => {},
}) {
  const launch = launchedMs(caseDir);
  const file = path.join(caseDir, marker);
  const limit = minutes * 60000;
  let heartbeat = 0;
  const result = (released, reason) => ({ released, reason, lastHeartbeatMs: heartbeat, launchedMs: launch });
  if (['DONE.txt', 'EXIT.txt'].some(name => fs.existsSync(path.join(caseDir, name)))) {
    return result(false, 'finished');
  }
  const previous = fs.statSync(file, { throwIfNoEntry: false });
  if (previous && previous.mtimeMs >= launch) return result(true, 'already-released');
  if (now - launch < limit) return result(false, 'recent-launch');

  heartbeat = lastHeartbeatMs({ caseDir, projectsDir });
  const hb = Math.max(heartbeat, launch);
  if (now - hb < limit) return result(false, 'recent-heartbeat');

  const pidFile = path.join(caseDir, 'PID.txt');
  const pid = fs.existsSync(pidFile) ? fs.readFileSync(pidFile, 'utf8').trim() : '';
  const record = {
    releasedAt: new Date(now).toISOString(), id, pc, pid,
    launchedAt: new Date(launch).toISOString(), lastHeartbeatAt: new Date(hb).toISOString(),
    staleMinutes: minutes, reason: releaseReason,
  };
  const reports = path.join(os.homedir(), 'gb-reports');
  fs.mkdirSync(reports, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
  fs.appendFileSync(path.join(reports, `stale-release-${pc}.log`), JSON.stringify(record) + '\n');
  log(`stale-release: ${id} pid=${pid} ${releaseReason}`);
  return result(true, 'stale');
}
