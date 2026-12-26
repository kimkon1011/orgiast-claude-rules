import { DatabaseSync } from 'node:sqlite';
import { postgresStore } from './postgres.js';

// 共通契約: transaction(fn) は Promise を返す。fn は同期・直列化・全件確定または全件取消。
// tx.get/put/remove/list は JSON 値を扱う。list は初回登録順。通信は取引の外で行う。
// 将来のシート版にも同じ排他と原子性が必要。セルの単純な読み書きでは代用不可。
function open(path) {
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec(`CREATE TABLE IF NOT EXISTS records (
    bucket TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
    PRIMARY KEY(bucket, key)
  )`);
  const read = db.prepare('SELECT value FROM records WHERE bucket=? AND key=?');
  const write = db.prepare(`INSERT INTO records VALUES (?,?,?)
    ON CONFLICT(bucket,key) DO UPDATE SET value=excluded.value`);
  const remove = db.prepare('DELETE FROM records WHERE bucket=? AND key=?');
  const list = db.prepare('SELECT value FROM records WHERE bucket=? ORDER BY rowid');
  const inspect = db.prepare(`SELECT
    (SELECT value FROM records WHERE bucket='noticeClock' AND key='slot') AS lastSlot,
    EXISTS (SELECT 1 FROM records WHERE bucket='waits' AND value->>'partsDue' <= ?) AS partsDue,
    EXISTS (SELECT 1 FROM records WHERE bucket='pending') AS pending,
    EXISTS (SELECT 1 FROM records WHERE bucket IN ('rows','internal') AND
      (value->>'status'='依頼中' OR value->>'statusReason'='心拍切れ')) AS ready,
    EXISTS (SELECT 1 FROM records WHERE bucket='incidents' AND value->>'status'<>'反映済み'
      AND value->>'dueAt' <= ?) AND NOT EXISTS
      (SELECT 1 FROM records WHERE bucket='daily' AND key='sent' AND value=?) AS overdue,
    EXISTS (SELECT 1 FROM records WHERE bucket='outbox') OR
    EXISTS (SELECT 1 FROM records l JOIN records r ON r.bucket IN ('rows','internal') AND r.key=l.key
      WHERE l.bucket='leases' AND l.value->>'expires' <= ?
      AND l.value->>'awaitingPickup' IS NOT 1 AND r.value->>'status'='作業中') AS busy`);
  return {
    async inspectCycle(now) {
      const { pending, ready, busy, overdue, lastSlot, partsDue } = inspect.get(now, new Date(now).toISOString(), JSON.stringify(new Date(now + 9 * 3600_000).toISOString().slice(0,10).replaceAll('-', '')), now);
      return { partsDue:!!partsDue, lastSlot:JSON.parse(lastSlot), overdue: !!overdue, pending: !!pending, ready: !!ready, busy: !!(busy || pending) };
    },
    async transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      let active = true;
      function check() {
        if (!active) throw new Error('取引は終了しました');
      }
      const tx = {
        get(bucket, key) {
          check();
          const record = read.get(bucket, String(key));
          return record && JSON.parse(record.value);
        },
        put(bucket, key, value) {
          check();
          write.run(bucket, String(key), JSON.stringify(value));
        },
        remove(bucket, key) {
          check();
          remove.run(bucket, String(key));
        },
        list(bucket) {
          check();
          return list.all(bucket).map(({ value }) => JSON.parse(value));
        },
      };
      try {
        const result = fn(tx);
        if (typeof result?.then === 'function') throw new Error('同期処理が必要です');
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        active = false;
      }
    },
    close: () => db.close(),
  };
}

export const memoryStore = () => open(':memory:');
export function fileStore(path) {
  if (!path || path === ':memory:') throw new Error('保存先が必要です');
  return open(path);
}

export function configuredStore(env) {
  if (env.DATABASE_URL?.trim()) return postgresStore({ connectionString: env.DATABASE_URL });
  if (env.VERCEL != null) throw new Error('共有保存先が必要です');
  return fileStore(env.DESK_DB_PATH);
}

// 受信履歴の全件取得は避ける。各処理で使う作業中の記録を読む。
export const workScope = { buckets: ['pcs', 'rows', 'rowClock', 'leases', 'waits', 'decisions', 'threads',
  'topics', 'incidents', 'internal', 'daily', 'outbox', 'sharedTopics', 'askAnswers', 'cmds'] };
export const answerScope = { buckets: ['askAnswers', 'askFollowups', 'rows', 'rowClock', 'outbox'] };
