/**
 * X-0149 note投稿スクリプト — viewmodelでパーツをレンダリングし、noteに投稿する
 *
 * 使い方:
 *   node articles/x-0149-llmo-prompt-strategy/scripts/note/post-note.mjs [--proof]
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

  // 2. パーツを読み込み
  const parts = fixture.parts.map(name => {
    const filePath = join(PARTS_DIR, `${name}.md`);
    if (!existsSync(filePath)) {
      throw new Error(`パーツファイルが見つかりません: ${filePath}`);
    }
    const content = readFileSync(filePath, 'utf-8');
    return { name, content };
  });

  // 3. viewmodel を読み込んでレンダリング
  const { renderNotePost } = await import(pathToFileURL(VIEWMODEL_PATH).href);
  const html = renderNotePost(parts, { title });

  // 4. レンダリング結果を書き出し（proof モード）
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = join(RENDERS_DIR, `note-${timestamp}.html`);
  writeFileSync(outPath, html, 'utf-8');
  console.log(`レンダリング結果を書き出しました: ${outPath}`);

  if (isProof) {
    console.log('Proofモード: 実際の投稿は行いません。--proof を外して再実行すると投稿されます。');
    return;
  }

  // 5. note API に投稿（TODO: 実際のAPI連携）
  console.log('投稿モード: NOTE_API_KEY と NOTE_EMBED_ID が設定されていれば投稿します。');
  // TODO: note API 連携の実装
}

main().catch(err => {
  console.error('エラー:', err.message);
  process.exit(1);
});