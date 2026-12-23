import { homedir } from 'node:os';
import { withoutDeskKeys } from './engine.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { digest, sensitive } from '../src/text.js';
import { validItem, validSource } from '../src/notifications.js';

export function pushCli(base = process.env.ORGIAST_HOME || homedir()) {
  const script = join(base,'.claude/nightly-repo/tools/mobile-push-queue.mjs');
  const run = async args => (await promisify(execFile)(process.execPath,[script,'--home',base,...args],
    { env:withoutDeskKeys(), timeout:30_000,maxBuffer:32*1024*1024,windowsHide:true })).stdout;
  return {
    async list() { return (await run(['--list'])).split(/\r?\n/).filter(Boolean).map(s => JSON.parse(s)); },
    async mark(ids) {
      const { marked } = JSON.parse(await run(ids.flatMap(id => ['--mark-sent',id])));
      if (!ids.every(id => marked.includes(id))) throw Error();
    },
  };
}

const suffix = '（長いので途中まで）';
export function prepareText(text) {
  if (typeof text !== 'string') return '';
  if (sensitive(text) || text.split(/\r?\n/).some(line => sensitive(line)))
    return '認証情報らしい内容があるため本文を省きました';
  const chars = Array.from(text);
  return chars.length > 4000 ? chars.slice(0,4000-suffix.length).join('') + suffix : text;
}

// 本文を保存せず、窓口の受領までは同じキーで失敗件数の通知を再試行する。
export function failureLog(db,lane) {
  db.exec(`CREATE TABLE IF NOT EXISTS bridgeFailures(
    lane TEXT, id TEXT, kind TEXT NOT NULL, failure TEXT NOT NULL, reported INTEGER DEFAULT 0,
    PRIMARY KEY(lane,id))`);
  const saved = db.prepare('SELECT 1 FROM bridgeFailures WHERE lane=? AND id=?');
  const save = db.prepare('INSERT OR IGNORE INTO bridgeFailures(lane,id,kind,failure) VALUES (?,?,?,?)');
  const pending = db.prepare('SELECT id FROM bridgeFailures WHERE lane=? AND reported=0');
  const report = db.prepare('UPDATE bridgeFailures SET reported=1 WHERE lane=? AND id=?');
  return {
    has:id => saved.get(lane,id),
    check({id,item}) {
      if (validItem(item)) return true;
      const failure = validItem({...item,createdAt:'2000-01-01',due:null}) ? '日時不正' : '本文不正';
      save.run(lane,id,item.kind,failure);
      return false;
    },
    async flush(call,signal) {
      const rows = pending.all(lane).map(({id}) => ({ id,item:{ key:lane+':'+digest(id),failed:true } }));
      await sendBatches(rows,call,signal,batch => {
        for (const {id} of batch) report.run(lane,id);
      });
    },
  };
}

export async function sendBatches(rows, call, signal, accepted) {
  for (let index=0; index<rows.length; index+=50) {
    const batch = rows.slice(index,index+50);
    const timeout = AbortSignal.timeout(25_000);
    const result = await call('notify',{ items:batch.map(r => r.item) },
      signal ? AbortSignal.any([signal,timeout]) : timeout);
    if (!Array.isArray(result?.accepted)) throw Error();
    const confirmed = batch.filter(r => result.accepted.includes(r.item.key));
    if (confirmed.length) await accepted(confirmed);
    if (confirmed.length !== batch.length) throw Error();
  }
}

export function openPushBridge(db,{ env, call, signal, cli = pushCli() }) {
  if (env.RUNNER_PC !== '000' || env.BRIDGE_PUSH !== '1') return;
  const failures = failureLog(db,'push');
  db.exec(`CREATE TABLE IF NOT EXISTS pushes(id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS pushObserved(id TEXT PRIMARY KEY)`);
  const observe = db.prepare('INSERT OR IGNORE INTO pushObserved VALUES (?)');
  const saved = db.prepare('SELECT 1 FROM pushes WHERE id=?');
  const save = db.prepare('INSERT OR IGNORE INTO pushes VALUES (?)');
  return async () => {
    const retry = [], rows = [];
    for (const r of await cli.list()) {
      if (r.sent || typeof r.id !== 'string' || !/^[\w][\w-]*$/.test(r.id)) continue;
      observe.run(r.id);
      if (failures.has(r.id)) continue;
      if (saved.get(r.id)) { retry.push(r.id); continue; }
      const item = { key:'push:' + digest(r.id), kind:'urgent', source:validSource(r.owner) ? r.owner : 'mobile',
        pc:'000', createdAt:r.queuedAt ?? r.ts ?? r.createdAt, text:prepareText([r.title,r.body].filter(Boolean).join('\n')) };
      if (failures.check({id:r.id,item})) rows.push({ id:r.id,item });
    }
    await failures.flush(call,signal);
    for (let i=0; i<retry.length; i+=50) await cli.mark(retry.slice(i,i+50));
    await sendBatches(rows,call,signal,async batch => {
      for (const { id } of batch) save.run(id);
      await cli.mark(batch.map(r => r.id));
    });
  };
}
