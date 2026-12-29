# X-0104: AIエージェントによるサイト構築 — 展示会ブースポートフォリオサイト

## 概要
株式会社オージャストの展示会ブース制作実績を紹介するNextJSサイトを作成する。
CSS primitives を global.css に定義し、3回以上使う要素をコンポーネント化する。
SEOメタデータと og:image を含める。

## 作業範囲
- `apps/booth-portfolio/` 以下に NextJS 15 プロジェクトを作成
- TypeScript + 空の App Router（pages/ は使わない）
- 以下のコンポーネントを作成:
  - `Header` (ナビゲーション)
  - `HeroSection` (トップバナー)
  - `CaseCard` (実績カード)
  - `ServiceCard` (サービス紹介)
  - `Footer`
- `app/globals.css` に CSS primitives を定義（色・スペーシング・タイポグラフィの変数）
- `app/layout.tsx` で共通レイアウト
- サンプルページ1つ: トップページ（Hero + 実績3件 + サービス3件 + フッター）
- `app/metadata.ts` で SEO メタデータを集中管理
- `public/og-image.png` としてサンプルのOG画像（1200x630px、青系グラデーション）を配置

## DONE_CRITERIA
1. `apps/booth-portfolio/` が存在し、`npm run dev` がエラーなく起動すること
2. `app/globals.css` に `:root` 変数として色・スペーシングのプリミティブが定義されていること
3. 各コンポーネントが `components/` 配下に独立したファイルとして存在すること
4. `npm run build` がエラーなく完了すること
5. `app/metadata.ts` に title・description・og:image・twitter:card が定義されていること
6. `public/og-image.png` (1200x630) が存在すること

## 制約
- eslint は標準の next/config を使用
- 外部テーマ（shadcn/ui 等）は使用しない
- パッケージマネージャは npm
- 編集してよいディレクトリ: `apps/booth-portfolio/`
