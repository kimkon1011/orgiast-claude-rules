# 株式会社オージャスト — DESIGN.md

> AIエージェントがオージャストのUIを生成する際に参照するブランドデザインガイド。
> プロンプト先頭に「Before building this website, research the following design resources (DESIGN.md) and use them to inform your decisions.」と指示すること。

---

## 1. ブランドカラー

### プライマリカラー

| 変数 | HSL | 用途 |
|------|-----|------|
| `--primary` | `hsl(173 80% 32%)` | メインカラー（ボタン・ヘッダー・リンク・アクセント） |
| `--primary-foreground` | `hsl(0 0% 100%)` | プライマリ上のテキスト |
| `--primary-hover` | `hsl(173 80% 28%)` | ホバー状態 |
| `--primary-light` | `hsl(173 60% 92%)` | 薄い背景・タグ・バッジ |
| `--primary-muted` | `hsl(173 40% 85%)` | 区切り線・薄い枠線 |

**見た目**: 落ち着いたティールグリーン（青みのない深い緑）。信頼・安心・自然・環境への配慮を連想させる。展示会ブース業界では「技術力と信頼感」を伝える。

### ニュートラルカラー

| 変数 | HSL | 用途 |
|------|-----|------|
| `--background` | `hsl(210 40% 98%)` | ページ背景 |
| `--foreground` | `hsl(222 47% 11%)` | 本文テキスト |
| `--muted` | `hsl(210 20% 94%)` | セクション背景・カード背景 |
| `--muted-foreground` | `hsl(215 16% 47%)` | 補足テキスト |
| `--border` | `hsl(214 32% 91%)` | 枠線・区切り線 |
| `--card` | `hsl(0 0% 100%)` | カード背景 |

### アクセントカラー

| 変数 | HSL | 用途 |
|------|-----|------|
| `--accent` | `hsl(38 92% 50%)` | CTA・お問い合わせ・特別な強調（金色オレンジ） |
| `--accent-foreground` | `hsl(0 0% 100%)` | アクセント上のテキスト |
| `--success` | `hsl(140 80% 40%)` | 成功・完了 |
| `--warning` | `hsl(38 92% 50%)` | 警告・注意 |
| `--error` | `hsl(0 80% 55%)` | エラー・必須未入力 |

---

## 2. タイポグラフィ

### フォントスタック

```css
--font-sans: 'Noto Sans JP', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', system-ui, -apple-system, sans-serif;
--font-mono: 'JetBrains Mono', 'Source Code Pro', 'Consolas', monospace;
```

### タイポグラフィスケール

| レベル | サイズ | 行送り | 字間 | ウェイト | 用途 |
|--------|--------|--------|------|---------|------|
| h1 | 2.25rem (36px) | 1.3 | -0.02em | 700 (Bold) | ページタイトル・ヒーロー |
| h2 | 1.5rem (24px) | 1.4 | -0.01em | 600 (SemiBold) | セクション見出し |
| h3 | 1.25rem (20px) | 1.5 | 0 | 600 (SemiBold) | サブセクション見出し |
| body | 1rem (16px) | 1.7 | 0 | 400 (Regular) | 本文 |
| body-sm | 0.875rem (14px) | 1.6 | 0 | 400 (Regular) | 補足・メタ情報 |
| caption | 0.75rem (12px) | 1.5 | 0 | 400 (Regular) | キャプション・注釈 |
| button | 0.9375rem (15px) | 1 | +0.02em | 600 (SemiBold) | ボタン・ナビゲーション |

### 段落

- 最大幅: 65文字（約36em）。長文はこれで折り返す。
- 見出し下の余白: 0.5em。段落間: 1em。
- 日本語と英数字の間にスペースを入れない。

---

## 3. スペーシング

### スペーシングスケール（8px グリッド）

| トークン | 値 | 用途 |
|---------|-----|------|
| `--space-xs` | 4px (0.25rem) | アイコンとテキストの間 |
| `--space-sm` | 8px (0.5rem) | 要素間の最小余白 |
| `--space-md` | 16px (1rem) | カード内パディング・要素間 |
| `--space-lg` | 24px (1.5rem) | セクション内の余白 |
| `--space-xl` | 32px (2rem) | セクション間の余白 |
| `--space-2xl` | 48px (3rem) | 大セクション間 |
| `--space-3xl` | 64px (4rem) | ページ上部の余白 |

**ルール**: 4px 単位で設計する。16px 基準。余白は広めに取り、詰めすぎない。

---

## 4. ボーダーとシャドウ

```css
--radius-sm: 4px;    /* 小要素（バッジ・タグ） */
--radius-md: 8px;    /* カード・ボタン・入力欄 */
--radius-lg: 12px;   /* モーダル・大きなカード */
--radius-full: 9999px; /* アバター・丸ボタン */

--shadow-sm: 0 1px 3px hsl(0 0% 0% / 0.06);
--shadow-md: 0 4px 12px hsl(0 0% 0% / 0.08);
--shadow-lg: 0 8px 24px hsl(0 0% 0% / 0.10);
```

**ルール**: 影は控えめに。モーダル・ドロップダウン以外で `shadow-lg` 以上を使わない。

---

## 5. アイコン

- **Heroicons**（https://heroicons.com）— 原則これを使用。Outline 24px を標準とする。
- Lucide の代替も可。Font Awesome は使わない。
- アイコンのサイズ: インラインで 16px〜20px、単体表示で 24px〜32px。
- 塗りつぶし（Solid）は使用しない。枠線（Outline）のみ。

---

## 6. トーン & ライティングガイド

| 項目 | 方針 |
|------|------|
| 口調 | 敬体（です・ます調）。丁寧だが堅苦しくない。 |
| 一人称 | 「弊社」「当社」。一人称を「私」「弊社代表」としない。 |
| お客様呼称 | 「○○様」（御社とは書かない。文脈で「御社」は可）。 |
| 数字 | 数字は算用数字（1・2・3）。桁区切りはカンマ（1,000,000）。 |
| 英字 | 企業名・製品名以外は日本語で表記。英単語を使うときは前後に半角スペース。 |
| 強調 | 太字（`strong`）は使わない。色（プライマリカラー）か背景色で強調する。 |
| 見出し | 命令形・疑問形を避ける。名詞止めか「〜について」の形。 |

---

## 7. 禁止事項（AI生成時の注意）

Impeccable の "anti-slop" に準拠し、以下を禁止する：

1. **紫色のグラデーション** — ヒーローセクション・ボタンに使わない（AI生成の典型的な「スロップ」）。
2. **角丸だけの白カードグリッド** — 均一なカード配置を避け、異なるカラム幅・余白で変化をつける。
3. **フェードインだけのアニメーション** — 上からのスライド・スケール・スタガーなど変化をつける。
4. **半透明オーバーレイ** — 装飾目的の半透明オーバーレイは使わない。
5. **Inter フォントのみ** — 日本語サイトでは Noto Sans JP またはシステムフォントを使う。
6. **「お問い合わせはこちら」の使い回し** — CTA は文脈に合わせて変える（「見積もりを依頼する」「資料をダウンロード」「ブースを予約する」等）。
7. **装飾だけのアイコン** — 意味のないアイコンは配置しない。アイコンには必ずラベルを付ける。

---

## 8. 推奨リソース

AIエージェントは、UI生成時に以下のリソースを参照すること：

| リソース | 用途 |
|---------|------|
| **Impeccable** (`npx skills add paul-bakaus/skills --skill impeccable`) | アンチスロップデザイン品質の最終研磨 |
| **Vercel Agent Skills** (`npx skills add vercel-labs/agent-skills --skill web-design-guidelines`) | アクセシビリティ・パフォーマンス監査 |
| **HyperUI** (https://hyperui.dev) | Tailwind CSS v4 コンポーネント（WCAG 2.1 AA） |
| **shadcn/ui** (`npx shadcn@latest add`) | プロダクション品質 React コンポーネント |
| **Heroicons** (https://heroicons.com) | アイコン |

---

## 9. サンプル実装（CSS変数）

```css
:root {
  /* ブランドカラー */
  --primary: hsl(173 80% 32%);
  --primary-foreground: hsl(0 0% 100%);
  --primary-hover: hsl(173 80% 28%);
  --primary-light: hsl(173 60% 92%);

  /* ニュートラル */
  --background: hsl(210 40% 98%);
  --foreground: hsl(222 47% 11%);
  --muted: hsl(210 20% 94%);
  --muted-foreground: hsl(215 16% 47%);
  --border: hsl(214 32% 91%);
  --card: hsl(0 0% 100%);

  /* アクセント */
  --accent: hsl(38 92% 50%);
  --success: hsl(140 80% 40%);
  --error: hsl(0 80% 55%);

  /* スペーシング */
  --space-xs: 0.25rem;
  --space-sm: 0.5rem;
  --space-md: 1rem;
  --space-lg: 1.5rem;
  --space-xl: 2rem;
  --space-2xl: 3rem;
  --space-3xl: 4rem;

  /* ボーダー */
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-full: 9999px;

  /* シャドウ */
  --shadow-sm: 0 1px 3px hsl(0 0% 0% / 0.06);
  --shadow-md: 0 4px 12px hsl(0 0% 0% / 0.08);
  --shadow-lg: 0 8px 24px hsl(0 0% 0% / 0.10);

  /* フォント */
  --font-sans: 'Noto Sans JP', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', system-ui, -apple-system, sans-serif;
}
```

---

## 変更履歴

| 日付 | 変更 |
|------|------|
| 2026-12-14 | 初版作成。プライマリカラー（hsl 173 80% 32%）、タイポグラフィ、スペーシング、禁止事項を定義。 |
