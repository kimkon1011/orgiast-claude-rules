import { searchGmail } from './tools/gmail-search.mjs';
import { extractAskItems } from './tools/lib/answer-pending.mjs';
const r = await searchGmail({ user: 'seisaku-team@orgiast.jp', query: 'in:sent newer_than:10d', max: 60, withBody: true, concurrency: 6, bodyLimit: 20000 });
const byKind = {}; const samples = [];
for (const m of r.messages) {
  const items = extractAskItems(m.body || '');
  if (!items.length) { byKind.none = (byKind.none||0)+1; continue; }
  for (const it of items) byKind[it.kind] = (byKind[it.kind]||0)+1;
  if (samples.length < 12) samples.push({ s: (m.subject||'').slice(0,28), ask: items.map(i=>i.kind+':'+i.text.slice(0,40)) });
}
console.log('scanned', r.messages.length, JSON.stringify(byKind));
console.log(JSON.stringify(samples, null, 1));
