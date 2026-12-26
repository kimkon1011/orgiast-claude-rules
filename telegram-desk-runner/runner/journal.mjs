import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

// 起動ロック用の長い取引とは別ファイルにし、承認の各段階を即時に確定する。
export function openJournal(root, now) {
  const db = new DatabaseSync(join(root, 'approvals.sqlite'));
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS approvals (
      token TEXT PRIMARY KEY, lease TEXT NOT NULL, cwd TEXT NOT NULL, action TEXT NOT NULL,
      bodyHash TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS pauses (
      id TEXT PRIMARY KEY, attempts INTEGER NOT NULL, retryAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS starts (at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY, day TEXT);
    CREATE TABLE IF NOT EXISTS poll (id INTEGER PRIMARY KEY, checked INTEGER NOT NULL)`);
    if (!db.prepare('PRAGMA table_info(approvals)').all().some(c => c.name === 'knowledge')) {
      db.exec('ALTER TABLE approvals ADD COLUMN knowledge TEXT');
    }
    db.prepare('INSERT OR IGNORE INTO poll VALUES (1, ?)').run(now());
    return {
      starts() {
        db.prepare('DELETE FROM starts WHERE at<=?').run(now()-3600_000);
        return db.prepare('SELECT COUNT(*) AS n FROM starts').get().n;
      },
      started: () => db.prepare('INSERT INTO starts VALUES (?)').run(now()),
      noticeDay: () => db.prepare('SELECT day FROM notices WHERE id=1').get()?.day,
      notified: day => db.prepare('INSERT OR REPLACE INTO notices VALUES (1,?)').run(day),
      recordPause(id, retryAt) {
        return db.prepare(`INSERT INTO pauses VALUES (?, 1, ?)
          ON CONFLICT(id) DO UPDATE SET attempts=attempts+1, retryAt=excluded.retryAt
          RETURNING attempts`).get(id, Number.isFinite(retryAt) ? retryAt : 0).attempts;
      },
      defer: (id, time) => db.prepare('UPDATE pauses SET retryAt=? WHERE id=?').run(time,id),
      retryAt: id => db.prepare('SELECT retryAt FROM pauses WHERE id=?').get(id)?.retryAt ?? 0,
      quotaReset: () => db.prepare('SELECT MAX(retryAt) AS reset FROM pauses').get().reset ?? 0,
      clearPauses: id => db.prepare('DELETE FROM pauses WHERE id=?').run(id),
      lastCheck: () => db.prepare('SELECT checked FROM poll WHERE id=1').get().checked,
      checked: time => db.prepare('UPDATE poll SET checked=? WHERE id=1').run(time),
      save({ lease, cwd, action, bodyHash, info }) {
        db.prepare('INSERT INTO approvals (token, lease, cwd, action, bodyHash, knowledge) VALUES (?,?,?,?,?,?)')
          .run(lease.token, JSON.stringify(lease), cwd, action, bodyHash, JSON.stringify(info ?? null));
      },
      confirm: token => db.prepare('UPDATE approvals SET confirmed=1 WHERE token=?').run(token),
      remove: token => db.prepare('DELETE FROM approvals WHERE token=?').run(token),
      pending: () => db.prepare('SELECT * FROM approvals ORDER BY rowid').all()
        .map(record => ({ ...record, info: JSON.parse(record.knowledge), lease: JSON.parse(record.lease) })),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
