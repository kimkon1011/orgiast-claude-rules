/**
 * X-0169 note投稿スクリプト
 */
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const __dirname = dirname(fileURLToPath(import.meta.url));
const ARTICLE_DIR = join(__dirname, '..', '..');
const PARTS_DIR = join(ARTICLE_DIR, 'parts');
const VIEWMODEL_PATH = join(ARTICLE_DIR, 'viewmodels', 'note.vm.mjs');
const FIXTURE_PATH = join(ARTICLE_DIR, 'fixtures', 'note-fixture.json');
const RENDERS_DIR = join(ARTICLE_DIR, 'renders');
const args = process.argv.slice(2);
const isProof = args.includes('--proof') || !process.env.NOTE_API_KEY;
async function main() {
  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf-8'));
  const title = fixture.title;
  const partFiles = fixture.parts;
  const parts = partFiles.map((name) => {
    const filePath = join(PARTS_DIR, name);
    if (!existsSync(filePath)) throw new Error(`パーツが見つかりません: ${filePath}`);
    const content = readFileSync(filePath, 'utf-8').trim();
    return { name, content };
  });
  const { renderNotePost } = await import(pathToFileURL(VIEWMODEL_PATH).href);
  const html = renderNotePost(parts, { title });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const renderPath = join(RENDERS_DIR, `note-${timestamp}.html`);
  writeFileSync(renderPath, html, 'utf-8');
  console.log(`レンダリング結果: ${renderPath}`);
  if (isProof) { console.log('--proof モード'); return; }
  const { NOTE_API_KEY, NOTE_EMBED_ID } = process.env;
  if (!NOTE_API_KEY || !NOTE_EMBED_ID) { console.error('APIキー不足'); process.exit(1); }
  const r = await fetch('https://api.note.com/v1/posts', { method:'POST', headers:{ Authorization:`Bearer ${NOTE_API_KEY}`, 'Content-Type':'application/json' }, body:JSON.stringify({ embed_id:NOTE_EMBED_ID, title, body:html, status:'draft' }) });
  if (!r.ok) throw new Error(`APIエラー: ${r.status} ${await r.text()}`);
  console.log(`投稿完了: ${(await r.json()).url || (await r.json()).id}`);
}
main().catch(e => { console.error(e); process.exit(1); });