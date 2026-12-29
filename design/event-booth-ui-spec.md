# 展示会ブースサイトUI実装SPEC

> **X-0128**: デザインリソースをエージェントに渡してUI改善
> 関連: `docs/ai-news-x0140-ai-agent-free-design-resources.md`, `design/DESIGN.md`

---

## 1. 概要

本SPECは、株式会社オージャストの展示会ブース紹介サイトのUIを、AIエージェントに無料デザインリソース（Impeccable、Vercel Agent Skills、HyperUI、Magic UI、shadcn/ui等）を事前に渡して構築するための実装計画である。

### 前提

- 各AIエージェントへの指示の先頭に以下のブロックを固定配置する：

```markdown
Before building this website, research the following design resources and use them to inform your decisions:

1. **DESIGN.md** (project root) — Orgiast brand colors, typography, spacing, tone
2. **Impeccable** — Anti-slop design language, 24 commands for polish/audit/distill
3. **Vercel Agent Skills** — Web design guidelines, React best practices, WCAG audit
4. **HyperUI** (https://hyperui.dev) — Free Tailwind CSS v4 components, WCAG 2.1 AA
5. **shadcn/ui** (https://ui.shadcn.com) — Production-grade React component library
```

---

## 2. ページ構成

| # | ページ | 優先度 | 主コンポーネント |
|---|--------|--------|----------------|
| 1 | トップページ（ヒーロー＋実績サマリ） | P0 | HeroSection, StatsGrid, FeaturedBooths |
| 2 | ブース一覧（カテゴリフィルタ＋グリッド） | P0 | CategoryFilter, BoothGrid, BoothCard |
| 3 | ブース詳細（写真・スペック・CTA） | P0 | ImageGallery, SpecTable, InquiryForm |
| 4 | 実績一覧（ポートフォリオ） | P1 | PortfolioGrid, PortfolioCard, Testimonial |
| 5 | 会社概要・問い合わせ | P1 | ContactForm, MapEmbed, FAQAccordion |
| 6 | ブログ・コラム | P2 | ArticleList, ArticleCard, CategoryNav |

---

## 3. デザインリソース割り当て

各ページで使用するデザインリソースと、その適用箇所を定義する。

### 3.1 共通（全ページ）

| リソース | 適用箇所 |
|---------|---------|
| **DESIGN.md** | カラー変数・タイポグラフィ・スペーシングの基礎設定 |
| **Vercel Agent Skills** | アクセシビリティ（WCAG 2.1 AA）・Reactベストプラクティス |
| **Impeccable `polish`** | 全ページ完成後の最終品質研磨 |
| **Impeccable `audit`** | スロップ検出（紫グラデーション・均一カード等） |

### 3.2 ページ別

| ページ | リソース | 適用 |
|--------|---------|------|
| トップ | **HyperUI** `hero-section` | ヒーローセクションのレイアウト |
| トップ | **HyperUI** `stats` | 実績数値の表示 |
| ブース一覧 | **HyperUI** `card-grid` + `filter` | フィルタ＋カードグリッド |
| ブース一覧 | **Magic UI** `magnetic-card` | カードホバーアニメーション |
| ブース詳細 | **shadcn/ui** `tabs` + `carousel` | スペック切り替え・写真カルーセル |
| ブース詳細 | **HyperUI** `testimonial` | お客様の声 |
| 問い合わせ | **shadcn/ui** `form` | フォームコンポーネント |
| ブログ | **HyperUI** `blog-card` | 記事カード |

---

## 4. コンポーネント設計

### 4.1 BoothCard

```
+---------------------------+
| [画像]                     |
|                           |
| ブース名                  |
| サイズ | 用途タグ         |
| ★★★★☆ 4.5 (12件)       |
|                           |
| [詳細を見る ▸]            |
+---------------------------+
```

- **DESIGN.md**: カラー・スペーシング・シャドウ
- **HyperUI**: カード基本レイアウト
- **Magic UI**: ホバー時のスケールアニメーション（1.02x）
- **Vercel Agent Skills**: キーボード操作・フォーカス管理

### 4.2 HeroSection

```
+------------------------------------------+
|                                           |
|  展示会ブース制作の                       |
|  プロフェッショナル                       |
|  ワンストップで実現します                 |
|                                           |
|  [ブースを見る] [無料相談]               |
|                                           |
|  累計 500+ | 対応会場 200+ | 継続率 95%  |
|                                           |
+------------------------------------------+
```

- **DESIGN.md**: プライマリカラー背景（薄いティール）＋前景テキスト
- **HyperUI**: ヒーローレイアウト
- **禁止**: 紫グラデーション・半透明オーバーレイ・フェードインのみのアニメーション

### 4.3 InquiryForm

```
+---------------------------+
| お見積もり・お問い合わせ   |
|                           |
| 会社名     [___________]  |
| お名前     [___________]  |
| メール     [___________]  |
| 電話番号   [___________]  |
| ブースサイズ [▼ 選択]    |
| メッセージ [___________]  |
|                           |
| [送信する]                |
|                           |
| プライバシーポリシー      |
+---------------------------+
```

- **DESIGN.md**: フォームカラー・フォーカスリング
- **shadcn/ui**: Form + Input + Select + Button
- **HyperUI**: レイアウト参考
- **Vercel Agent Skills**: フォームバリデーション・エラーメッセージ

---

## 5. 実装手順

### Phase 1: デザイン基盤（30分）

1. DESIGN.md をプロジェクトルートに配置
2. CSS変数を `globals.css` に定義
3. Tailwind設定にカスタムカラーを追加
4. Impeccable + Vercel Agent Skills をインストール

### Phase 2: 共通コンポーネント（1時間）

1. ヘッダー（ナビゲーション + ロゴ）
2. フッター（会社情報 + リンク）
3. レイアウト（コンテナ・グリッド）
4. ボタン（プライマリ・セカンダリ・アウトライン）
5. CTAセクション（汎用）

### Phase 3: ページ実装（P0: 2時間）

1. トップページ（ヒーロー + 実績 + 注目ブース）
2. ブース一覧（フィルタ + グリッド）
3. ブース詳細（ギャラリー + スペック + フォーム）

### Phase 4: 品質検査（30分）

1. Impeccable `audit` — スロップ検出
2. Impeccable `polish` — 最終研磨
3. Vercel Agent Skills — アクセシビリティ監査
4. Playwright CLI — ブラウザ実機検証（3画面幅）

### Phase 5: P1・P2ページ（後日）

---

## 6. 品質基準

| 項目 | 基準 | 確認方法 |
|------|------|---------|
| スロップ検出 | Impeccable audit で警告0 | `npx impeccable audit <url>` |
| アクセシビリティ | WCAG 2.1 AA 準拠 | Vercel Agent Skills 監査 |
| レスポンシブ | 3画面幅（375/768/1280px）対応 | Playwright CLI 実機確認 |
| ブランド一貫性 | DESIGN.md の全トークンが反映 | 目視 + 変数確認 |
| LCP | 2.5秒以内 | chrome-devtools LCP測定 |

---

## 7. 継続的改善

1. **新規ページ生成時**: プロンプト先頭にリソースブロックを固定配置
2. **既存ページ改善時**: Impeccable `detect` + `polish` で品質向上
3. **月次監査**: Vercel Agent Skills でアクセシビリティ回帰チェック
4. **DESIGN.md更新**: ブランド変更時に合わせて更新

---

## 8. 関連資産

| 資産 | 関係 |
|------|------|
| `design/DESIGN.md` | ブランドデザインガイド（カラー・フォント・スペーシング） |
| `docs/ai-news-x0140-ai-agent-free-design-resources.md` | 30の無料デザインリソースの調査・比較 |
| `docs/ai-news-x0072-design-reference-sites.md` | デザインリファレンスサイト一覧 |
| `apps/booth-conversation-ai/` | shadcn/ui 使用の既存アプリ |
| `apps/booth-stamp-rally/` | スタンプラリーUI（CSS変数設計の参考） |
