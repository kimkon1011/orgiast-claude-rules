import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const __dirname = dirname(fileURLToPath(import.meta.url));
const ARTICLE_DIR = join(__dirname, '..', '..');
const PARTS_DIR = join(ARTICLE_DIR, 'parts');
const FIXTURE_PATH = join(ARTICLE_DIR, 'fixtures', 'note-fixture.json');
const RENDERS_DIR = join(ARTICLE_DIR, 'renders');
const isProof = process.argv.includes('--proof') || !process.env.NOTE_API_KEY;
async function main() {
  const { title, parts: partFiles } = JSON.parse(readFileSync(FIXTURE_PATH, 'utf-8'));
  const parts = partFiles.map(n => ({ name:n, content: readFileSync(join(PARTS_DIR,n),'utf-8').trim() }));
  const { renderNotePost } = await import(pathToFileURL(join(ARTICLE_DIR,'viewmodels','note.vm.mjs')).href);
  const html = renderNotePost(parts, { title });
  const ts = new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
  const rp = join(RENDERS_DIR, `note-${ts}.html`);
  writeFileSync(rp, html, 'utf-8');
  console.log(`レンダリング: ${rp}`);
  if (isProof) return console.log('--proof モード');
  const { NOTE_API_KEY, NOTE_EMBED_ID } = process.env;
  const r = await fetch('https://api.note.com/v1/posts', { method:'POST', headers:{ Authorization:`Bearer ${NOTE_API_KEY}`, 'Content-Type':'application/json' }, body:JSON.stringify({ embed_id:NOTE_EMBED_ID, title, body:html, status:'draft' }) });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  console.log(`投稿: ${(await r.json()).url||(await r.json()).id}`);
}
main().catch(e => { console.error(e); process.exit(1); });