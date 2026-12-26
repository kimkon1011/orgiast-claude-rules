import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { exclusions, inboxCli, promotedReport } from './backlog.mjs';
import { digest } from '../src/text.js';
import { validSource } from '../src/notifications.js';
import { failureLog, openPushBridge, prepareText, sendBatches } from './push-bridge.mjs';

const rootDir = join(import.meta.dirname,'../.desk-runner');
const file = root => join(root,'bridges.sqlite');
const start = db => db.prepare('SELECT since FROM installation').get().since;
function targets(rows,since) {
  return rows.map(r => promotedReport(r) ? { ...r, kind:'info' } : r)
    .filter(r => r.status === 'open' && ['info','deadline','urgent'].includes(r.kind)
    && !(Date.parse(r.createdAt) <= since) && typeof r.id === 'string' && r.id);
}

function prepare(r) {
  const kind = r.urgent ? 'urgent' : r.kind;
  const text = prepareText(r.text);
  const reason = kind === 'info' && text === r.text && typeof r.text === 'string' && exclusions.find(([,re]) => re.test(r.text.normalize('NFKC')))?.[0];
  const item = { key:'inbox:' + digest(r.id), source:validSource(r.source) ? r.source : 'inbox',
    pc:/^\d{3}$/.test(r.from) ? String(r.from) : '000', kind, createdAt:r.createdAt,
    ...(reason ? { text:'自動の記録', omitted:true } : { text, due:r.due }) };
  return { id:r.id, item, reason:reason || null };
}

export function openBridges(root,{ env, call, now=Date.now, signal, push, log=console.warn }) {
  if (env.RUNNER_PC !== '000' || (env.BRIDGE_INBOX !== '1' && env.BRIDGE_PUSH !== '1')) return;
  const db = new DatabaseSync(file(root));
  const sendPush = openPushBridge(db,{ env,call,signal,cli:push });
  let inbox, pushing, next = 0;
  if (env.BRIDGE_INBOX === '1') {
    db.exec(`CREATE TABLE IF NOT EXISTS installation(singleton INTEGER PRIMARY KEY, since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS observed(id TEXT PRIMARY KEY, kind TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, kind TEXT NOT NULL, reason TEXT)`);
    db.prepare('INSERT OR IGNORE INTO installation VALUES (1,?)').run(now());
    const since = start(db);
    const failures = failureLog(db,'inbox');
    const observe = db.prepare('INSERT OR IGNORE INTO observed VALUES (?,?)');
    const saved = db.prepare('SELECT 1 FROM receipts WHERE id=?');
    const save = db.prepare('INSERT OR IGNORE INTO receipts VALUES (?,?,?)');
    inbox = async rows => {
      const current = targets(rows,since);
      db.exec('BEGIN');
      try {
        for (const r of current) observe.run(r.id,r.urgent ? 'urgent' : r.kind);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      const batch = current.filter(r => !saved.get(r.id) && !failures.has(r.id))
        .map(prepare).filter(failures.check);
      await failures.flush(call,signal);
      await sendBatches(batch,call,signal,confirmed => {
        for (const r of confirmed) save.run(r.id,r.item.kind,r.reason);
      });
    };
  }
  return {
    inbox,
    tick() {
      if (sendPush && !pushing && now() >= next && !signal?.aborted) {
        next = now()+600_000;
        pushing = sendPush().catch(() => log('スマホ通知の引き継ぎは再試行します')).finally(() => { pushing = null; });
      }
      return pushing;
    },
    async close() { await pushing; db.close(); },
  };
}

export function reconcile(rows,receipts,since,observed=[],failures=[]) {
  const current = targets(rows,since);
  const kinds = { info:0,deadline:0,urgent:0 }, reasons = {};
  const known = new Map(observed.map(r => [r.id,r.kind]));
  const confirmed = new Set(receipts.map(r => r.id));
  const failed = failures.length, failureTypes = {};
  for (const {id,failure} of failures) {
    confirmed.add(id);
    failureTypes[failure] = (failureTypes[failure] ?? 0)+1;
  }
  let sent = 0, omitted = 0, waiting = 0;
  for (const r of receipts) {
    if (!r.reason) sent++;
    else { omitted++; reasons[r.reason] = (reasons[r.reason] ?? 0)+1; }
  }
  for (const r of current) if (!known.has(r.id)) {
    known.set(r.id,r.urgent ? 'urgent' : r.kind);
  }
  for (const id of known.keys()) if (!confirmed.has(id)) waiting++;
  for (const kind of known.values()) kinds[kind]++;
  const total = known.size;
  return { kinds,reasons,failureTypes,total,sent,omitted,failed,waiting,ok:total === sent+omitted+failed+waiting };
}

export async function countBridge(root,cli) {
  const db = new DatabaseSync(file(root),{ readOnly:true });
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name));
    const inbox = tables.has('installation');
    const rows = inbox ? await cli.list() : [];
    const receipts = inbox ? db.prepare('SELECT * FROM receipts').all() : [];
    const observed = inbox ? db.prepare('SELECT * FROM observed').all() : [];
    const failures = tables.has('bridgeFailures') ? db.prepare('SELECT * FROM bridgeFailures').all() : [];
    if (tables.has('pushObserved')) {
      for (const r of db.prepare('SELECT o.id,p.id AS sent FROM pushObserved o LEFT JOIN pushes p USING(id)').all()) {
        const entry = { id:'push:'+r.id,kind:'urgent' };
        observed.push(entry);
        if (r.sent) receipts.push(entry);
      }
      for (const r of failures) if (r.lane === 'push') r.id = 'push:'+r.id;
    }
    return reconcile(rows,receipts,inbox ? start(db) : Infinity,observed,failures);
  } finally { db.close(); }
}

if (import.meta.main) {
  try {
    if (process.argv[2] !== '--count' || process.env.RUNNER_PC !== '000') throw Error();
    const c = await countBridge(rootDir,inboxCli());
    console.log('種類別',c.kinds,'省いた型',c.reasons,'送れなかった型',c.failureTypes);
    console.log('対象',c.total,'送った',c.sent,'省いた',c.omitted,'送れなかった',c.failed,'順番待ち',c.waiting);
    if (!c.ok) process.exitCode = 1;
  } catch { console.error('窓口担当の橋の記録を確認できませんでした'); process.exitCode = 1; }
}
