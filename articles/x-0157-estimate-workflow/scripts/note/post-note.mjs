/**
 * note投稿スクリプト — viewmodelでパーツをレンダリングし、noteに投稿する
 *
 * X-0157 営業見積ワークフロー版
 *
 * 使い方:
 *   node articles/x-0157-estimate-workflow/scripts/note/post-note.mjs [--proof]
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

  // 2. パーツファイルを読み込み
  const parts = fixture.parts.map(filename => {
    const path = join(PARTS_DIR, filename);
    if (!existsSync(path)) {
      throw new Error(`パーツファイルが見つかりません: ${path}`);
    }
    const content = readFileSync(path, 'utf-8');
    return { name: filename.replace('.md', ''), content };
  });

  // 3. viewmodel を読み込み（Windows対応: path→file:// URL）
  const { renderNotePost } = await import(pathToFileURL(VIEWMODEL_PATH).href);
  const html = renderNotePost(parts, { title });

  // 4. レンダリング結果を保存
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const renderPath = join(RENDERS_DIR, `note-${timestamp}.html`);
  writeFileSync(renderPath, html, 'utf-8');
  console.log(`✅ レンダリング保存: ${renderPath}`);

  // 5. 投稿（proofモード以外）
  if (!isProof) {
    // NOTE_API_KEY, NOTE_EMBED_ID が必要
    // 実際の投稿は note API 経由
    console.log('📝 投稿モード — 環境変数が設定されていれば投稿します');
    // TODO: note投稿ロジック
    console.log('ℹ️  実際の投稿ロジックは未実装（APIキーが必要）');
  } else {
    console.log('🔍 proofモード — レンダリングのみ完了');
    console.log(`📄 ファイル: ${renderPath}`);
  }
}

main().catch(err => {
  console.error('❌ エラー:', err.message);
  process.exit(1);
});
