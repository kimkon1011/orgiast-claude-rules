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

#### 色の使い分けルール（目立たせたい時に使う色）

| 伝えたい印象 | 使う色変数 | 使用箇所の例 | 使わないほうが良い場面 |
|-------------|-----------|-------------|----------------------|
| **信頼・安心・プロフェッショナル** | `--primary`（背景）／ `--primary-light`（薄い背景） | メインビジュアル背景、見出しの下線、リンクテキスト | 緊急通知・エラー表示（警告色と誤認される） |
| **行動を促す・特別感** | `--accent`（金色オレンジ） | CTAボタン（「見積もり依頼」「資料請求」）、価格表示の強調、バッジ | 通常のナビゲーションリンク（多用すると落ち着きを損なう） |
| **成功・完了・安全** | `--success` | フォーム送信完了メッセージ、ステータス表示「対応済み」 | 装飾目的（緑＝OKの慣習を壊さない） |
| **注意・警告** | `--warning` | 必須項目の注意書き、締切間近の表示 | エラー（エラーは専用の `--error` を使う） |
| **エラー・必須未入力** | `--error` | バリデーションエラー、必須項目のアスタリスク | ブランドカラーとしての装飾（使わない） |
| **補足・控えめ** | `--muted-foreground` | 日付・作成者・メタ情報、注釈 | 本文テキスト（可読性が不足） |
| **区切り・枠** | `--border` | カードの枠線、テーブルの区切り線、フォームの入力欄枠 | アクティブなフォーカス状態（フォーカスリングには `--primary` を使う） |

**ルール**: 1ページに強調色は2色まで。アクセント（金色）は1箇所だけ使う。プライマリとアクセントを同時に1つのカード・ボタンに重ねない。

#### 避けるべき色の組み合わせ

| 禁止パターン | 理由 | 代案 |
|------------|------|------|
| プライマリ（緑）＋ アクセント（金）を同一ボタンに使う | どちらが行動を促すか不明瞭になる | ボタンはアクセント単色、枠線だけプライマリにする |
| `--error` を装飾的なバッジに使う | ユーザーに誤った危機感を与える | 警告なら `--warning`、情報なら `--primary-light` |
| 白背景に白っぽい `--muted` テキスト | コントラスト不足でWCAG違反 | 補足テキストは `--muted-foreground`（hsl 215 16% 47%） |
| `--primary` と `--success` を隣接させる | 色味が似ており区別がつきにくい | 成功表示はアイコン（チェックマーク）で補足する |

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

## 10. コンポーネント使用ガイド

各コンポーネントの「使い方」「こんな時は使わない」「使用例コード」を定義する。
AIエージェントがUIを生成する際、このセクションに従ってコンポーネントを選択・適用すること。

### 10.1 ボタン（Button）

| 項目 | 内容 |
|------|------|
| **使い方** | プライマリアクション（CTA）には `--accent` 背景＋白テキスト。セカンダリアクションには `--primary` 背景。無効時は `opacity: 0.5` にする。 |
| **こんな時は使わない** | ナビゲーションリンク（`<a>` でよい）。同一ページ内に3つ以上の異なるスタイルのボタンを置かない。 |
| **サイズ** | 標準: 42px高さ。モバイル: 最小44px高さ（タップターゲット）。 |
| **ホバー** | 明度を10%下げる（`filter: brightness(0.9)`）。シャドウはつけない。 |

```tsx
// 使用例: CTAボタン（プライマリアクション）
<button className="bg-[var(--accent)] text-[var(--accent-foreground)] h-[42px] px-6 rounded-[var(--radius-md)] font-semibold text-[15px] tracking-[0.02em] hover:brightness-90 transition-all">
  見積もりを依頼する
</button>

// 使用例: セカンダリボタン
<button className="bg-[var(--primary)] text-[var(--primary-foreground)] h-[42px] px-6 rounded-[var(--radius-md)] font-semibold text-[15px] tracking-[0.02em] hover:brightness-90 transition-all">
  詳細を見る
</button>

// 使用例: アウトラインボタン
<button className="border border-[var(--border)] text-[var(--foreground)] h-[42px] px-6 rounded-[var(--radius-md)] font-semibold text-[15px] hover:bg-[var(--muted)] transition-all">
  キャンセル
</button>
```

### 10.2 カード（Card）

| 項目 | 内容 |
|------|------|
| **使い方** | ブース一覧・実績一覧・ブログ記事一覧の各アイテムを包む。背景 `--card`（白）、枠線 `--border`。 |
| **こんな時は使わない** | ページのメインコンテンツ領域をカードで囲まない。フォーム全体をカードで囲まない。3列以上の均一グリッドにしない（2列 or 不等幅）。 |
| **パディング** | `--space-md`（16px）〜 `--space-lg`（24px）。 |
| **ホバー** | `shadow-sm` → `shadow-md` に変更。スケールは1.02xまで。 |

```tsx
// 使用例: ブースカード
<div className="bg-[var(--card)] border border-[var(--border)] rounded-[var(--radius-md)] p-[var(--space-md)] hover:shadow-[var(--shadow-md)] hover:scale-[1.02] transition-all">
  <img src="/booth-thumb.jpg" alt="ブース名" className="rounded-[var(--radius-sm)] mb-[var(--space-sm)]" />
  <h3 className="text-[var(--foreground)] text-[1.25rem] font-semibold mb-[var(--space-xs)]">ブース名</h3>
  <p className="text-[var(--muted-foreground)] text-[0.875rem]">3m×3m | 小間ブース</p>
  <div className="mt-[var(--space-sm)]">
    <span className="inline-block bg-[var(--primary-light)] text-[var(--primary)] px-2 py-0.5 rounded-[var(--radius-sm)] text-[0.75rem]">新着</span>
  </div>
</div>
```

### 10.3 フォーム入力（Input / Textarea / Select）

| 項目 | 内容 |
|------|------|
| **使い方** | お問い合わせ・見積もり依頼フォーム。ラベルは常に上部に配置（プレースホルダーをラベル代わりにしない）。 |
| **こんな時は使わない** | 検索バー（専用デザインが必要）。表示専用の情報（`<p>` でよい）。 |
| **フォーカス** | フォーカスリングに `--primary`（2px, オフセット2px）。 |
| **エラー** | 枠線を `--error` に変更。エラーメッセージは `--error` 色のテキストで入力欄の直下に表示。 |

```tsx
// 使用例: フォームフィールド
<div className="mb-[var(--space-md)]">
  <label className="block text-[var(--foreground)] text-[0.9375rem] font-medium mb-[var(--space-xs)]">
    会社名 <span className="text-[var(--error)]">*</span>
  </label>
  <input
    type="text"
    className="w-full h-[42px] px-[var(--space-sm)] border border-[var(--border)] rounded-[var(--radius-md)] text-[var(--foreground)] bg-[var(--background)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:ring-offset-2 transition-all"
    placeholder="株式会社オージャスト"
  />
  <p className="text-[var(--error)] text-[0.75rem] mt-[var(--space-xs)]">会社名を入力してください</p>
</div>
```

### 10.4 見出しセクション（Heading Section）

| 項目 | 内容 |
|------|------|
| **使い方** | 各セクションのタイトル領域。h2 + 補足テキスト + 必要に応じてCTAリンク。 |
| **こんな時は使わない** | h2だけで済む小セクション。装飾目的のセクションタイトル。 |
| **下線** | h2の下に `--primary-light` の1px線または薄い背景を敷く。グラデーション線は使わない。 |

```tsx
// 使用例: セクション見出し
<div className="mb-[var(--space-xl)]">
  <h2 className="text-[1.5rem] font-semibold text-[var(--foreground)] tracking-[-0.01em] mb-[var(--space-sm)]">
    制作実績
  </h2>
  <p className="text-[var(--muted-foreground)] text-[0.875rem] mb-[var(--space-md)]">
    累計500件以上の展示会ブース制作実績から厳選した事例をご紹介します。
  </p>
  <div className="w-12 h-[3px] bg-[var(--primary)] rounded-full"></div>
</div>
```

### 10.5 ナビゲーション（Navigation / Header）

| 項目 | 内容 |
|------|------|
| **使い方** | 全ページ共通のグローバルナビゲーション。左にロゴ、右にリンク＋CTAボタン。 |
| **こんな時は使わない** | モバイルでハンバーガーメニューを省略しない。リンクが5個以上ある場合はドロップダウンまたはメガメニューを検討する。 |
| **固定** | スクロール時のヘッダー固定は `position: sticky; top: 0;`。背景は `--background` ＋ `backdrop-filter: blur(8px)`。 |
| **アクティブ** | 現在地のリンクは `--primary` 色または下線。 |

```tsx
// 使用例: ヘッダーナビゲーション
<header className="sticky top-0 bg-[var(--background)]/90 backdrop-blur-md border-b border-[var(--border)] z-50">
  <nav className="max-w-[1200px] mx-auto px-[var(--space-md)] h-[64px] flex items-center justify-between">
    <a href="/" className="text-[var(--primary)] font-bold text-[1.25rem]">オージャスト</a>
    <div className="flex items-center gap-[var(--space-md)]">
      <a href="/booths" className="text-[var(--foreground)] hover:text-[var(--primary)] transition-colors">ブース一覧</a>
      <a href="/results" className="text-[var(--foreground)] hover:text-[var(--primary)] transition-colors">実績</a>
      <a href="/contact" className="bg-[var(--accent)] text-[var(--accent-foreground)] h-[38px] px-4 rounded-[var(--radius-md)] font-semibold text-[0.9375rem] flex items-center hover:brightness-90 transition-all">
        お問い合わせ
      </a>
    </div>
  </nav>
</header>
```

### 10.6 バッジ / タグ（Badge / Tag）

| 項目 | 内容 |
|------|------|
| **使い方** | 状態表示（新着・おすすめ）、カテゴリタグ、ステータスラベル。 |
| **こんな時は使わない** | クリック可能なアクション（ボタンで代用）。3つ以上並べて情報過多にしない。 |
| **スタイル** | 背景 `--primary-light`、テキスト `--primary`（情報系）。アクセント系は `--accent` 背景＋白テキスト。 |

```tsx
// 使用例: 情報バッジ
<span className="inline-flex items-center bg-[var(--primary-light)] text-[var(--primary)] text-[0.75rem] font-medium px-2 py-0.5 rounded-[var(--radius-sm)]">
  新着
</span>

// 使用例: アクセントバッジ（特別表示）
<span className="inline-flex items-center bg-[var(--accent)] text-[var(--accent-foreground)] text-[0.75rem] font-medium px-2 py-0.5 rounded-[var(--radius-sm)]">
  おすすめ
</span>
```

### 10.7 ヒーローセクション（Hero Section）

| 項目 | 内容 |
|------|------|
| **使い方** | トップページ最上部。大見出し + サブテキスト + CTAボタン2つ + 統計数字。 |
| **こんな時は使わない** | 下層ページ（内部ページはシンプルなページタイトルでよい）。背景画像が必須でない場合。 |
| **背景** | 薄い `--primary-light` 背景。または画像＋グラデーションオーバーレイ（禁止: 紫色グラデーション）。 |
| **高さ** | デスクトップ: 500px〜600px。モバイル: 画面高さの60%以上。 |

```tsx
// 使用例: ヒーローセクション
<section className="bg-[var(--primary-light)] py-[var(--space-3xl)] px-[var(--space-md)]">
  <div className="max-w-[1200px] mx-auto text-center">
    <h1 className="text-[2.25rem] font-bold text-[var(--foreground)] tracking-[-0.02em] mb-[var(--space-md)]">
      展示会ブース制作の<br />プロフェッショナル
    </h1>
    <p className="text-[var(--muted-foreground)] text-[1rem] max-w-[36em] mx-auto mb-[var(--space-lg)]">
      企画・設計から施工・撤去まで、ワンストップで実現します。
    </p>
    <div className="flex gap-[var(--space-sm)] justify-center mb-[var(--space-xl)]">
      <a href="/booths" className="bg-[var(--primary)] text-[var(--primary-foreground)] h-[42px] px-6 rounded-[var(--radius-md)] font-semibold flex items-center hover:brightness-90 transition-all">
        ブースを見る
      </a>
      <a href="/contact" className="bg-[var(--accent)] text-[var(--accent-foreground)] h-[42px] px-6 rounded-[var(--radius-md)] font-semibold flex items-center hover:brightness-90 transition-all">
        無料相談
      </a>
    </div>
    <div className="flex gap-[var(--space-xl)] justify-center">
      <div><strong className="text-[var(--primary)] text-[1.5rem]">500+</strong><p className="text-[var(--muted-foreground)] text-[0.875rem]">累計実績</p></div>
      <div><strong className="text-[var(--primary)] text-[1.5rem]">200+</strong><p className="text-[var(--muted-foreground)] text-[0.875rem]">対応会場</p></div>
      <div><strong className="text-[var(--primary)] text-[1.5rem]">95%</strong><p className="text-[var(--muted-foreground)] text-[0.875rem]">継続率</p></div>
    </div>
  </div>
</section>
```

### 10.8 実績統計表示（Stats）

| 項目 | 内容 |
|------|------|
| **使い方** | トップページのヒーロー下部または「実績」セクション。数字を大きく表示し、ラベルを小さく添える。 |
| **こんな時は使わない** | 数値が3つ未満の場合。信頼できる根拠がない数字を表示しない。 |
| **数字** | `--primary` 色で太字。ラベルは `--muted-foreground`。アニメーションはカウントアップのみ許可。 |

### 10.9 アコーディオン / FAQ

| 項目 | 内容 |
|------|------|
| **使い方** | FAQセクション、スペックの折りたたみ表示。 |
| **こんな時は使わない** | 重要なナビゲーション（ユーザーが見落とす）。開いた状態がデフォルトで良い情報。 |
| **アクセシビリティ** | `aria-expanded` を適切に設定。キーボードで開閉できること。 |

```tsx
// 使用例: FAQアコーディオン
<details className="border-b border-[var(--border)] py-[var(--space-sm)] group">
  <summary className="text-[var(--foreground)] font-medium cursor-pointer list-none flex justify-between items-center">
    見積もりは無料ですか？
    <span className="text-[var(--primary)] transition-transform group-open:rotate-180">▼</span>
  </summary>
  <p className="text-[var(--muted-foreground)] text-[0.875rem] mt-[var(--space-sm)] pb-[var(--space-sm)]">
    はい、無料です。お気軽にお問い合わせください。
  </p>
</details>
```

---

## 11. コンポーネント選択フローチャート

UIを生成する際、以下のフローでコンポーネントを選択する：

```
ユーザーに見せたい情報は？
├── 行動を促したい → ボタン（§10.1）
│   ├── 最重要 → アクセント（金色）CTA
│   └── 次点 → プライマリ（緑）ボタン
├── 複数アイテムの一覧 → カード（§10.2）
│   ├── 横並び → 最大2列（不等幅可）
│   └── 縦積み → 1列＋左にラベル
├── ユーザーに入力を促す → フォーム（§10.3）
├── ページの導入 → ヒーロー（§10.7）
├── 数値で信頼を示す → 統計表示（§10.8）
├── よくある質問 → アコーディオン（§10.9）
└── 状態・属性の表示 → バッジ（§10.6）
```

---

## 変更履歴

| 日付 | 変更 |
|------|------|
| 2026-12-23 | §1.1 色の使い分けルール・避けるべき組み合わせを追加。§10 コンポーネント使用ガイド（Button, Card, Form, Heading, Nav, Badge, Hero, Stats, FAQ）を新設。§11 コンポーネント選択フローチャートを追加。 |
| 2026-12-14 | 初版作成。プライマリカラー（hsl 173 80% 32%）、タイポグラフィ、スペーシング、禁止事項を定義。 |
