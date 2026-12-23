import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const __dirname = dirname(fileURLToPath(import.meta.url));
const D = join(__dirname, '..', '..');
const isProof = process.argv.includes('--proof') || !process.env.NOTE_API_KEY;
async function main() {
  const { title, parts: partFiles } = JSON.parse(readFileSync(join(D,'fixtures','note-fixture.json'),'utf-8'));
  const parts = partFiles.map(n => ({ name:n, content: readFileSync(join(D,'parts',n),'utf-8').trim() }));
  const { renderNotePost } = await import(pathToFileURL(join(D,'viewmodels','note.vm.mjs')).href);
  const html = renderNotePost(parts, { title });
  const ts = new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
  const rp = join(D,'renders',`note-${ts}.html`);
  writeFileSync(rp, html, 'utf-8');
  console.log(`レンダリング: ${rp}`);
  if (isProof) return console.log('--proof');
  const { NOTE_API_KEY, NOTE_EMBED_ID } = process.env;
  const r = await fetch('https://api.note.com/v1/posts', { method:'POST', headers:{ Authorization:`Bearer ${NOTE_API_KEY}`, 'Content-Type':'application/json' }, body:JSON.stringify({ embed_id:NOTE_EMBED_ID, title, body:html, status:'draft' }) });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  console.log(`投稿: ${(await r.json()).url||(await r.json()).id}`);
}
main().catch(e => { console.error(e); process.exit(1); });