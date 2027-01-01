import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function readPinnedSessions(base = join(homedir(), '.claude')) {
  const file = join(base, 'pinned-sessions.json');
  let raw;
  try { raw = readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const config = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (config?.version !== 1 || !Array.isArray(config.sessions)) throw Error(`固定セッション設定が不正です: ${file}`);
  const unique = new Map();
  for (const row of config.sessions) {
    if (typeof row?.sessionId !== 'string' || !/^[\w-]+$/.test(row.sessionId) ||
        typeof row.cwd !== 'string' || !row.cwd.trim() || typeof row.title !== 'string' || !row.title.trim()) {
      throw Error(`固定セッションの項目が不正です: ${file}`);
    }
    unique.set(row.sessionId, row);
  }
  return [...unique.values()];
}

export function pinnedIds(base) {
  return new Set(readPinnedSessions(base).map(row => row.sessionId));
}

export function isPinned(id, base) {
  return pinnedIds(base).has(id);
}
