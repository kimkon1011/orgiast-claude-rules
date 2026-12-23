#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { isEntry } from './is-entry.mjs';

const mapFile = fileURLToPath(new URL('../fleet-pc-map.json', import.meta.url));
const hour = 3600000;
function read(file, fallback) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch (e) { if (e.code === 'ENOENT' && fallback !== undefined) return fallback; throw e; }
}
function pcFromHostname(host, pcMap = JSON.parse(read(mapFile))) {
  const name = host.toLowerCase();
  const keys = Object.keys(pcMap).filter(key => !key.startsWith('_'));
  return keys.find(key => key.toLowerCase() === name)
    ?? keys.find(key => pcMap[key]?.hostname?.toLowerCase() === name)
    ?? keys.find(key => pcMap[key]?.aliases?.some(alias => alias.toLowerCase() === name))
    ?? host;
}
export function locations({ env = process.env, home = env.ORGIAST_HOME || os.homedir(), gbReports = env.ORGIAST_GB_REPORTS || path.join(home, 'gb-reports'), hostname = os.hostname, pcMap } = {}) {
  const local = path.join(home, '.claude');
  const pc = env.ORGIAST_PC?.trim() || read(path.join(local, 'fleet-pc-id'), '').split(/\r?\n/)[0].trim() || pcFromHostname(hostname(), pcMap);
  if (/[/\\:\x00-\x1f]/.test(pc) || /^\.+$/.test(pc)) throw Error('PC番号が不正です');
  return { home, local, pc, gbReports, dir: path.join(gbReports, 'send-consistency') };
}
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function metadata(row) {
  const out = {};
  for (const key of ['to','subject','subjectHash','draftId','at','where']) {
    const v = row[key];
    if (typeof v === 'string' || typeof v === 'number') out[key] = v;
    if (key === 'to' && Array.isArray(v)) out.to = v.filter(x => typeof x === 'string');
  }
  return out;
}
export function publish(deps = {}) {
  const { local, pc, dir } = locations(deps);
  const now = new Date(deps.now ?? Date.now());
  const sentHistory = read(path.join(local, 'sent-registry.jsonl'), '').split(/\r?\n/).filter(s => s.trim()).map(JSON.parse)
    .filter(r => now - Date.parse(r.at) >= 0 && now - Date.parse(r.at) <= 14*24*hour).map(metadata);
  const queue = JSON.parse(read(path.join(local, 'reply-queue', 'queue.json'), '{}'));
  const scheduledSends = Object.values(queue.items ?? queue)
    .filter(r => !['sent','done','rejected','expired'].includes(r.state ?? r.status))
    .map(r => metadata({ ...r, to: r.to || r.thread, draftId: r.draftId || r.id, where: 'reply-queue:' + r.id }));
  // Gmail 下書きは送信時にゲートが直接読むため共有しない。
  const snapshot = { pc, publishedAt: now.toISOString(), sentHistory, scheduledSends, otherDrafts: [] };
  writeJson(path.join(dir, pc + '.json'), snapshot);
  return snapshot;
}
export function collect(deps = {}) {
  const pcMap = deps.pcMap ?? JSON.parse(read(mapFile));
  const { local, dir, pc } = locations({ ...deps, pcMap });
  const now = new Date(deps.now ?? Date.now());
  let files;
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort(); }
  catch (error) {
    // ゲートの自動収集では共有先が未接続なら手元のキャッシュを残す。
    if (error.code !== 'ENOENT' || deps.preserveCache) throw error;
    files = [];
  }
  const missing = Object.keys(pcMap).filter(k => !k.startsWith('_') && !files.includes(k + '.json'));
  const result = { checkedAt: now.toISOString(), labels: [], missing, stale: [], sentHistory: [], scheduledSends: [], otherDrafts: [] };
  for (const file of files) {
    const label = file.slice(0,-5);
    try {
      const snapshot = JSON.parse(read(path.join(dir, file)));
      const age = now - Date.parse(snapshot.publishedAt);
      if (snapshot.pc !== label || !(age >= 0 && age <= 26*hour)) throw Error('invalid snapshot');
      const rows = ['sentHistory','scheduledSends','otherDrafts'].map(key => [key, snapshot[key].map(metadata)]);
      result.labels.push(label);
      for (const [key, items] of rows) {
        // 自席のキューはゲートが直接読む。古い自席の予約を復活させない。
        if (deps.skipLocalQueue && label === pc && key === 'scheduledSends') continue;
        for (const item of items) result[key].push(item);
      }
    } catch { result.stale.push(label); }
  }
  writeJson(path.join(local, 'send-consistency-fleet.json'), result);
  return result;
}
if (isEntry(import.meta.url)) {
  const command = process.argv[2];
  if (command === 'publish') console.log('published', publish().pc);
  else if (command === 'collect') console.log('collected', collect().labels);
  else { console.error('usage: send-consistency-fleet.mjs publish|collect'); process.exitCode = 2; }
}
