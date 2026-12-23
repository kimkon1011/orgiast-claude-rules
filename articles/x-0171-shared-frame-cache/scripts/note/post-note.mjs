/**
 * X-0171 note投稿スクリプト — viewmodelでパーツをレンダリングし、noteに投稿する
 *
 * 使い方:
 *   node articles/x-0171-shared-frame-cache/scripts/note/post-note.mjs [--proof]
 *   --proof を付けるとrenders/にHTMLを書き出すのみ（実際の投稿はしない）
 *
 * 実際の投稿には NOTE_API_KEY と NOTE_EMBED_ID が必要。
 * 環境変数が無い場合は自動的に--proofモードになる。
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

// 引数パース
const args = process.argv.slice(2);
const isProof = args.includes('--proof') || !process.env.NOTE_API_KEY;

async function main() {
  // 1. fixture を読み込み
  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf-8'));
  const title = fixture.title;
  const partFiles = fixture.parts;

  // 2. パーツを読み込み
  const parts = partFiles.map((name) => {
    const filePath = join(PARTS_DIR, name);
    if (!existsSync(filePath)) {
      throw new Error(`パーツが見つかりません: ${filePath}`);
    }
    const content = readFileSync(filePath, 'utf-8').trim();
    return { name, content };
  });

  // 3. viewmodel で HTML を生成
  const { renderNotePost } = await import(pathToFileURL(VIEWMODEL_PATH).href);
  const html = renderNotePost(parts, { title });

  // 4. renders/ に書き出し
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const renderPath = join(RENDERS_DIR, `note-${timestamp}.html`);
  writeFileSync(renderPath, html, 'utf-8');
  console.log(`レンダリング結果: ${renderPath}`);

  if (isProof) {
    console.log('--proof モード: 投稿はしません。');
    return;
  }

  // 5. note に投稿
  const { NOTE_API_KEY, NOTE_EMBED_ID } = process.env;
  if (!NOTE_API_KEY || !NOTE_EMBED_ID) {
    console.error('NOTE_API_KEY と NOTE_EMBED_ID が必要です。--proof でレンダリングのみ行えます。');
    process.exit(1);
  }

  const response = await fetch(`https://api.note.com/v1/posts`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${NOTE_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      embed_id: NOTE_EMBED_ID,
      title,
      body: html,
      status: 'draft',
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`note投稿APIエラー: ${response.status} ${error}`);
  }

  const result = await response.json();
  console.log(`投稿完了: ${result.url || result.id}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});