
import { listRemoteSessions, remoteHeaders } from './tools/mobile-standby-status.mjs';
const listed = await listRemoteSessions({ headers: remoteHeaders() });
const arr = Array.isArray(listed) ? listed : (listed.sessions || listed.data || []);
const s = arr.find(x => x.id === 'cse_01Q9uE1q9rrpyEh3BVG89LZv');
console.log(JSON.stringify({
  title: s?.title,
  status: s?.status,
  bucket: s?.status_bucket,
  connection: s?.connection_status,
  worker: s?.worker_status,
  updated: s?.updated_at,
  last_event: s?.last_event_at,
}));
