import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { ledgerFields } from './followup.mjs';

// 標準出力やエラーには依頼本文が含まれ得る。既知の障害だけを分類して記録する。
function failureReason(error, stdout) {
  const message = [stdout, error?.stdout, error?.stderr].join('\n');
  if (/append lock busy/i.test(message)) return '台帳の履歴ロック競合';
  if (/\b429\b/.test(message)) return '台帳の利用制限（429）';
  if (error?.killed) return 'CLIの時間切れ';
  if (error?.code === 'NO_PC') return '担当PCが未設定';
  return stdout == null ? 'CLIの実行失敗' : 'CLIの成功応答なし';
}

// 共有DBを読むのは scan から呼ばれる collect だけ。再送は手元の記録だけで進む。
export function openLedger(root, { now = Date.now, write, signal }) {
  const db = new DatabaseSync(join(root, 'ledger.sqlite'));
  db.exec(`CREATE TABLE IF NOT EXISTS checkpoint (
      singleton INTEGER PRIMARY KEY, updatedAt TEXT NOT NULL, id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pending (
      id TEXT PRIMARY KEY, updatedAt TEXT NOT NULL, fields TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, retryAt INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS failures (
      id TEXT NOT NULL, updatedAt TEXT NOT NULL, failedAt INTEGER NOT NULL,
      reason TEXT NOT NULL, retryAt INTEGER
    )`);
  const position = db.prepare('SELECT updatedAt, id FROM checkpoint WHERE singleton=1');
  const advance = db.prepare('INSERT OR REPLACE INTO checkpoint VALUES (1, ?, ?)');
  const enqueue = db.prepare(`INSERT OR REPLACE INTO pending (id, updatedAt, fields) VALUES (?,?,?)`);
  const discard = db.prepare('DELETE FROM pending WHERE id=?');
  const next = db.prepare('SELECT * FROM pending ORDER BY retryAt, updatedAt, id LIMIT 1');
  const sent = db.prepare('DELETE FROM pending WHERE id=? AND updatedAt=?');
  const defer = db.prepare('UPDATE pending SET attempts=attempts+1, retryAt=? WHERE id=? AND updatedAt=?');
  const log = db.prepare('INSERT INTO failures VALUES (?,?,?,?,?)');

  function savePage({ rows, cursor }) {
    const last = rows.at(-1);
    if (!last || cursor?.id !== last.id || cursor.updatedAt !== last.updatedAt) throw new Error('変更位置が不正です');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        let fields;
        try {
          fields = ledgerFields(row, now());
        } catch {
          // 未対応の状態などは外へ渡さない。古い待ち行も転記しない。
          discard.run(row.id);
          log.run(row.id, row.updatedAt, now(), '依頼票の変換を拒否', null);
          continue;
        }
        enqueue.run(row.id, row.updatedAt, JSON.stringify(fields));
      }
      advance.run(cursor.updatedAt, cursor.id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  let timer, sending = Promise.resolve(), closed = false;
  async function drain() {
    clearTimeout(timer);
    while (!closed && !signal?.aborted) {
      const row = next.get();
      if (!row) return;
      const delay = row.retryAt - now();
      if (delay > 0) {
        timer = setTimeout(kick, Math.min(delay, 2_147_483_647));
        return;
      }
      let stdout;
      try {
        const fields = JSON.parse(row.fields);
        stdout = await write(fields, signal);
        const ack = JSON.parse(stdout);
        if (ack?.ok !== true || (ack.id != null && ack.id !== fields.id)
            || (ack.status != null && ack.status !== fields.status)) throw new Error();
      } catch (error) {
        if (signal?.aborted) return;
        const time = now();
        const retryAt = time + Math.min(30, 2 ** row.attempts) * 60_000;
        log.run(row.id, row.updatedAt, time, failureReason(error, stdout), retryAt);
        defer.run(retryAt, row.id, row.updatedAt);
        continue;
      }
      // 書き込み中に追記があれば、その新しい版は残す。
      sent.run(row.id, row.updatedAt);
    }
  }

  function kick() {
    if (!write || closed || signal?.aborted) return;
    sending = sending.then(drain)
      .catch(() => console.warn('台帳の送信待ちを確認できませんでした'));
  }

  async function collect(call) {
    try {
      while (!closed && !signal?.aborted) {
        const since = position.get() ?? null;
        const page = await call('changes', { since }, signal);
        if (!page.rows.length) return;
        if (since && page.cursor?.updatedAt === since.updatedAt && page.cursor.id === since.id) {
          throw new Error('変更位置が進みません');
        }
        savePage(page);
        kick();
        if (!page.hasMore) return;
      }
    } catch {
      if (!signal?.aborted) console.warn('台帳の変更取得は次の窓口確認時に再試行します');
    }
  }

  // ページの取得と台帳書き込みはどちらも作業枠を使わない。確認が重なれば順に読む。
  let collecting = Promise.resolve();
  return {
    scan(call) {
      collecting = collecting.then(() => {
        if (!closed && !signal?.aborted) return collect(call);
      });
    },
    kick,
    async settle() {
      await collecting;
      await sending;
    },
    async close() {
      closed = true;
      clearTimeout(timer);
      await collecting;
      await sending;
      db.close();
    },
  };
}
