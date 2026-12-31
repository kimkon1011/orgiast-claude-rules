// 同期のコールバックには取引開始時のスナップショットを渡す。
// 読む範囲を指定できる。指定漏れを「記録なし」として扱わない。
function apply(rows, fn, { buckets, eventId }) {
  const data = new Map();
  const changes = [];
  let active = true;
  function table(bucket, key) {
    if (!active) throw new Error('取引は終了しました');
    if ((buckets && !buckets.includes(bucket)) ||
        (bucket === 'events' && eventId != null && String(key) !== String(eventId))) {
      throw new Error('読み込み対象外です');
    }
    if (!data.has(bucket)) data.set(bucket, new Map());
    return data.get(bucket);
  }
  for (const { bucket, key, value } of rows) table(bucket, key).set(key, value);
  const tx = {
    get(bucket, key) {
      const value = table(bucket, key).get(String(key));
      return value === undefined ? undefined : JSON.parse(value);
    },
    list(bucket) {
      return Array.from(table(bucket).values(), value => JSON.parse(value));
    },
    put(bucket, key, value) {
      const json = JSON.stringify(value);
      if (json === undefined) throw new Error('JSON値が必要です');
      const records = table(bucket, key);
      if (records.get(String(key)) === json) return;
      records.set(String(key), json);
      changes.push([bucket, String(key), json]);
    },
    remove(bucket, key) {
      if (table(bucket, key).delete(String(key))) changes.push([bucket, String(key)]);
    },
  };
  try {
    const result = fn(tx);
    if (typeof result?.then === 'function') throw new Error('同期処理が必要です');
    return { result, changes };
  } finally {
    active = false;
  }
}

export function postgresStore({ connectionString = process.env.DATABASE_URL, pool } = {}) {
  if (!pool && !connectionString?.trim()) throw new Error('共有保存先が必要です');
  let db = pool, loading;
  // pg は共有DBへつなぐときだけ読む（作業役だけのPCには入れない）。
  // 文字列を直に書いた import() にして、配備時の同梱の追跡から漏れないようにする。
  async function connect() {
    if (!db) {
      loading ??= import('pg').then(({ default: pg }) => {
        db = new pg.Pool({ connectionString, max: 3, connectionTimeoutMillis: 5000 });
      });
      await loading;
    }
    return db.connect();
  }
  let initialized = false;
  return {
    // tick の空振りではテーブル初期化・ロック・履歴の転送を避け、1回の SELECT だけで判定する。
    async inspectCycle(now) {
      const client = await connect();
      try {
        const { rows: [state] } = await client.query(`SELECT
          (SELECT value::jsonb FROM desk_records WHERE bucket='noticeClock' AND key='slot') AS "lastSlot",
          EXISTS (SELECT 1 FROM desk_records WHERE bucket='waits'
            AND (value::jsonb->>'partsDue')::bigint <= $1) AS "partsDue",
          EXISTS (SELECT 1 FROM desk_records WHERE bucket='pending') AS pending,
          EXISTS (SELECT 1 FROM desk_records WHERE bucket IN ('rows','internal') AND
            (value::jsonb->>'status'='依頼中' OR value::jsonb->>'statusReason'='心拍切れ')) AS ready,
          EXISTS (SELECT 1 FROM desk_records WHERE bucket='incidents' AND value::jsonb->>'status'<>'反映済み'
            AND value::jsonb->>'dueAt' <= $2) AND NOT EXISTS
            (SELECT 1 FROM desk_records WHERE bucket='daily' AND key='sent' AND value=$3) AS overdue,
          EXISTS (SELECT 1 FROM desk_records WHERE bucket='outbox') OR
          EXISTS (SELECT 1 FROM desk_records l JOIN desk_records r ON r.bucket IN ('rows','internal') AND r.key=l.key
            WHERE l.bucket='leases' AND (l.value::jsonb->>'expires')::bigint <= $1
            AND (l.value::jsonb->>'awaitingPickup') IS DISTINCT FROM 'true'
            AND r.value::jsonb->>'status'='作業中') AS busy`, [now, new Date(now).toISOString(), JSON.stringify(new Date(now + 9 * 3600_000).toISOString().slice(0,10).replaceAll('-', ''))]);
        return { ...state, busy: state.busy || state.pending };
      } catch (error) {
        // 初回の保存前にはテーブル自体がない。
        if (error.code === '42P01') return { pending: false, ready: false, busy: false };
        throw error;
      } finally {
        client.release();
      }
    },
    async transaction(fn, scope = {}) {
      const client = await connect();
      let broken = false;
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [20261221]);
        if (!initialized) {
          await client.query(`CREATE TABLE IF NOT EXISTS desk_records (
            seq BIGSERIAL PRIMARY KEY, bucket TEXT NOT NULL, key TEXT NOT NULL,
            value TEXT NOT NULL, UNIQUE(bucket,key))`);
        }
        const { rows } = await client.query(`SELECT bucket,key,value FROM desk_records
          WHERE ($1::text[] IS NULL OR bucket = ANY($1::text[]))
          AND ($2::text IS NULL OR bucket <> 'events' OR key = $2)
          AND ($3::text[] IS NULL OR bucket <> 'noticeKeys' OR key = ANY($3::text[]))
          AND ($3::text[] IS NULL OR bucket NOT IN ('noticeQueue','outbox'))
          ORDER BY seq`, [scope.buckets ?? null, scope.eventId == null ? null : String(scope.eventId), scope.noticeKeys ?? null]);
        const { result, changes } = apply(rows, fn, scope);
        // notify は異なるキーへの追加・更新だけ。50件を1往復で確定する。
        if (scope.noticeKeys && changes.length) {
          await client.query(`INSERT INTO desk_records(bucket,key,value)
            SELECT item->>0,item->>1,item->>2 FROM jsonb_array_elements($1::jsonb) AS item
            ON CONFLICT(bucket,key) DO UPDATE SET value=excluded.value`, [JSON.stringify(changes)]);
        } else for (const params of changes) {
          if (params.length === 2) {
            await client.query('DELETE FROM desk_records WHERE bucket=$1 AND key=$2', params);
          } else {
            await client.query(`INSERT INTO desk_records(bucket,key,value) VALUES ($1,$2,$3)
              ON CONFLICT(bucket,key) DO UPDATE SET value=excluded.value`, params);
          }
        }
        await client.query('COMMIT');
        initialized = true;
        return result;
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { broken = true; }
        throw error;
      } finally {
        client.release(broken);
      }
    },
    close: async () => db?.end(),
  };
}
