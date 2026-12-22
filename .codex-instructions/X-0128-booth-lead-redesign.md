# X-0128: booth-lead アプリのデザインリファクタリング

## 目的
apps/booth-lead/ のスタイル（style.css）を、design/DESIGN.md のブランドガイドラインに従ってリファクタリングする。現在の Google/Material 風の青色テーマ（#1a73e8）を、オージャストのブランドカラー（ティールグリーン）に置き換え、「AIっぽさ」を排除する。

## 参照する設計書
- design/DESIGN.md — ブランドカラー・タイポグラフィ・スペーシング・禁止事項

## 作業範囲
**変更するファイル**: apps/booth-lead/style.css のみ
**変更しないファイル**: apps/booth-lead/index.html, apps/booth-lead/app.js （HTML構造・JSロジックは一切変更しない）

## 具体的な変更内容

### 1. CSS変数（:root）の置き換え

DESIGN.md §9 の CSS 変数定義を使用する：

```css
:root {
  /* ブランドカラー */
  --primary: hsl(173 80% 32%);           /* ティールグリーン */
  --primary-hover: hsl(173 80% 28%);
  --primary-light: hsl(173 60% 92%);
  --primary-foreground: hsl(0 0% 100%);

  /* ニュートラル */
  --background: hsl(210 40% 98%);
  --foreground: hsl(222 47% 11%);
  --muted: hsl(210 20% 94%);
  --muted-foreground: hsl(215 16% 47%);
  --border: hsl(214 32% 91%);
  --card: hsl(0 0% 100%);

  /* アクセント（金色オレンジ） */
  --accent: hsl(38 92% 50%);
  --success: hsl(140 80% 40%);
  --warning: hsl(0 80% 55%);

  /* スペーシング（8px グリッド） */
  --space-xs: 0.25rem;
  --space-sm: 0.5rem;
  --space-md: 1rem;
  --space-lg: 1.5rem;
  --space-xl: 2rem;
  --space-2xl: 3rem;
  --space-3xl: 4rem;

  /* ボーダー半径 */
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-full: 9999px;

  /* シャドウ（控えめに） */
  --shadow-sm: 0 1px 3px hsl(0 0% 0% / 0.06);
  --shadow-md: 0 4px 12px hsl(0 0% 0% / 0.08);
  --shadow-lg: 0 8px 24px hsl(0 0% 0% / 0.10);

  --font: 'Noto Sans JP', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', system-ui, -apple-system, sans-serif;
  --tap-size: 48px;
}
```

### 2. カラー参照の置き換え
- `--primary` 系 → ティールグリーン（hsl 173 80% 32%）
- `--accent` → 金色オレンジ（hsl 38 92% 50%）— CTA・重要なアクションに使用
- `--warning` / `--warning-dark` → 赤系（hsl 0 80% 55%）— エラー表示・削除・危険アクション
- `--orange` → 削除し `--accent` で統一
- `--bg` → `--background`
- `--bg-card` → `--card`
- `--text` → `--foreground`
- `--text-secondary` → `--muted-foreground`
- `--text-light` → 削除
- `--border-light` → 削除

### 3. 禁止事項（DESIGN.md §7）の遵守
- ❌ 紫色のグラデーションを使わない
- ❌ 角丸だけの白カードグリッドを避ける（stat-card に変化をつける）
- ❌ フェードインだけのアニメーションにしない
- ✅ 影は控えめに（shadow-md 以上はモーダル・ドロップダウンのみ）

### 4. 具体的なスタイル調整

#### ヘッダー
- `.app-title` の色を `--primary`（ティールグリーン）に
- タブのアクティブ色を `--primary` に
- タブホバー背景を `--primary-light` に

#### ボタン
- `.btn-primary`: 背景 `--primary`、ホバー `--primary-hover`
- `.btn-secondary`: 背景 `--card`、枠線 `--border`、ホバー `--muted`
- `.btn-danger`: 背景 `--warning`（赤系）
- ボタンの角丸は `--radius-sm`（4px）に統一

#### カード（stat-card, campaign-section, recording-controls）
- 背景 `--card`、枠線なし、影は `--shadow-sm`
- 角丸は `--radius-md`（8px）
- 統計の色:
  - stat-total: `--primary`
  - stat-hot: `--warning`（赤）
  - stat-warm: `--accent`（金色オレンジ）
  - stat-cold: `--muted-foreground`
  - stat-avg: `--success`（緑）

#### フォーム
- 入力欄のフォーカス枠線色を `--primary` に
- フォーカスシャドウを `--primary-light` に

#### テーブル
- th の背景を `--primary-light`、色を `--primary`
- ホバー行の背景を `--primary-light`

#### スコアゲージ
- `.score-hot` → `--warning` 系
- `.score-warm` → `--accent` 系
- `.score-cold` → `--muted-foreground` 系

#### AIサマリー
- 背景 `--primary-light`、タイトル色 `--primary`

#### トースト
- 通常背景 `#323232` → 変更なし（ダークトースト）
- エラートースト: `--warning`
- 成功トースト: `--success`

### 5. レイアウト調整
- 全体的に余白を広めに（DESIGN.md §3 のスペーシングスケールに合わせる）
- 最大幅の調整（タブレット以上で余白を持たせる）
- セクション間の余白を `--space-lg` 〜 `--space-xl` に統一

### 6. 品質要件
- すべての機能が維持されていること（HTML構造・クラス名は変更しない）
- WCAG 2.1 AA のコントラスト比を満たすこと
- レスポンシブデザインを維持すること
- 印刷スタイルを維持すること