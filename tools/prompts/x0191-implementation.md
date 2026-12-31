# X-0191 Semrush LLMO 8施策 サイト実装

## 目的
オージャストサイト (orgiast.jp) に Semrush LLMO 8施策を適用する実装ファイルを作成する。
記事 (docs/ai-news/20261220-x0191-semrush-llmo.md) は完了。次は実際のサイト実装ガイド。

## フォーカス（X-0191 指定）
- ブース写真動画のマルチモーダル対応
- 「展示会ブース制作の独自強み」UVP・パッセージ最適化

## 出力先
ai-visibility/x0191-semrush-llmo-implementation/

## 出力ファイル一覧

### 1. multimodal-guide.md
ブース写真・動画のマルチモーダル最適化ガイド。
- 画像alt属性の記述ルール（具体例：ブース全景・施工中・完成・ディテール）
- 動画トランスクリプトのテンプレート
- JSON-LD 構造化データ (ImageObject, VideoObject) テンプレート
- ファイル命名規則
- レスポンシブ画像の実装例
- AIクローラー向けのマルチモーダル対応チェックリスト

### 2. uvp-definition.md
UVP（独自の提供価値）明確化。
- 20語以内のUVPステートメント
- ヒーローセクションのキャッチコピー（3パターン）
- 「展示会ブース制作の独自強み」として具体的に差別化できる3軸
- Aboutページ向けのUVP展開テキスト
- UVPをサイト全体で一貫させるためのトーン＆マナーガイド
- 競合比較のための比較ポイント一覧

### 3. passage-optimization-guide.md
パッセージ単位でのコンテンツ最適化。
- 事例記事の見出し構造テンプレート (H1→H2→H3 階層)
- パッセージ抽出されやすい箇条書き・表のフォーマット
- FAQ構造化データ (FAQPage) テンプレート
- HowTo構造化データ (HowTo) テンプレート（ブース制作の流れ）
- パッセージ最適化済み事例記事のサンプル（Re:ブース事例）
- AI検索での表示を意識した要約パラグラフの書き方

### 4. schema-templates.md
AIクローラー向け構造化データの完全テンプレート集。
- Organization (企業情報)
- LocalBusiness (地域ビジネス)
- Product (Re:ブースサービス)
- ImageGallery (画像ギャラリー)
- VideoGallery (動画ギャラリー)
- Article (事例記事)
- BreadcrumbList (パンくず)
- SiteNavigationElement (サイト構造)

### 5. llmo-checklist.md
Semrush LLMO 8施策の実施チェックリスト（オージャスト版）。
- 8施策それぞれの具体的タスク一覧
- 優先順位（P0/P1/P2）
- 実施状況トラッキングテーブル
- KPI（各施策の効果測定方法）

## 品質条件
- 日本語で記述（専門用語は英語併記可）
- 実装者がコピーして使える具体例を含める
- JSON-LDは実際に貼れる完全なコードブロック
- すべて orgiast.jp の実態に合わせた内容（展示会ブース制作会社）
- DONE_CRITERIA: 5ファイルすべてが作成され、内容が実装可能な具体性を持つこと