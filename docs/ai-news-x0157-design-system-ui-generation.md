# AIニュース提案 [X-0157]: デザインシステム指定で本番品質UIを生成

**適切なデザインシステムやリファレンスをAIに与えてUIを生成し、ブラウザでのE2E検証まで任せる。株式会社オージャストのブース・イベント関連サイトやデジタル展示UIでデザインシステムを指定して生成・改善を試す。**

観測日: 2026-12-16
出典:
- Shadcn/UI Design System — https://ui.shadcn.com (shadcn)
- Astryx (Meta) — https://github.com/meta/astryx (Meta)
- Tailwind CSS Design Tokens — https://tailwindcss.com/docs/theme (Tailwind Labs)
- Radix UI Primitives — https://www.radix-ui.com (WorkOS)
- Design Token W3C Community Group — https://design-tokens.github.io/community-group/format/
- Playwright Component Testing — https://playwright.dev/docs/test-components (Microsoft)
- Storybook + Playwright interaction testing — https://storybook.js.org (Storybook)
- Chromatic Visual Regression — https://www.chromatic.com (Chromatic)

---

## 1. 問題: AIが生成するUIはデザインシステムを考慮しない

Claude / GPT / Gemini のいずれでUIを生成しても、以下の問題が起きる:

- **一貫性の欠如** — 同じプロジェクト内でボタンのスタイルがページごとに異なる（角丸4pxと8pxが混在、プライマリカラーが2系統）
- **コンポーネントの重複** — 同じ機能（モーダル、ドロップダウン、タブ）が異なる実装で複数回生成される
- **ブランドからの乖離** — 企業カラー・タイポグラフィ・スペーシングがプロンプトでざっくり指定されるだけで、細部（hover/focus/active状態、アニメーション、アクセシビリティ）が未定義になる
- **プロトタイプ品質止まり** — 見た目は整っているが、エッジケース（ローディング状態、エラー状態、空状態、キーボード操作）が未実装で本番投入できない
- **修正が全体に波及しない** — 「ボタンの色を変えて」と指示すると1ページだけ直して終わり、他のページのボタンは元のまま

**根本原因**: AIは1回の生成で「その場限りのUI」を作る。デザインシステム（共有トークン＋コンポーネントカタログ＋実装ルール）を明示的に与えない限り、一貫性のあるUIを複数回の生成で維持できない。

---

## 2. 解決策: デザインシステムをプロンプトの第一級市民にする

### 2.1 3層のデザインシステム情報をプロンプトに注入する

| 層 | 内容 | 形式例 | AIへの渡し方 |
|----|------|--------|-------------|
| **Layer 1: Design Tokens** | 色・タイポグラフィ・スペーシング・シャドウ・角丸の値 | JSON / CSS custom properties / Tailwind config | プロンプト先頭の固定ブロック |
| **Layer 2: Component Library** | 使うコンポーネント名・Props・状態・コード例 | コードスニペット / Storybook stories / React TSX | 参照ファイルとして添付 |
| **Layer 3: Interaction Rules** | アニメーション・トランジション・アクセシビリティ・レスポンシブルール | プレーンテキストのルール一覧 | プロンプト後半の「制約」ブロック |

#### Layer 1: Design Tokens（設計トークン）

```json
{
  "color": {
    "primary": "#1A56DB",
    "primaryHover": "#1648C0",
    "primaryActive": "#123A9E",
    "neutral": "#F3F4F6",
    "neutralHover": "#E5E7EB",
    "textPrimary": "#111827",
    "textSecondary": "#6B7280",
    "background": "#FFFFFF",
    "surface": "#F9FAFB",
    "border": "#D1D5DB",
    "error": "#DC2626",
    "success": "#16A34A"
  },
  "typography": {
    "fontFamily": "'Inter', 'Noto Sans JP', sans-serif",
    "heading1": "bold 2.25rem/1.2",
    "heading2": "bold 1.5rem/1.3",
    "heading3": "semibold 1.25rem/1.4",
    "body": "normal 1rem/1.5",
    "small": "normal 0.875rem/1.5",
    "caption": "normal 0.75rem/1.5"
  },
  "spacing": {
    "xs": "4px",
    "sm": "8px",
    "md": "16px",
    "lg": "24px",
    "xl": "48px",
    "2xl": "96px"
  },
  "borderRadius": {
    "sm": "4px",
    "md": "8px",
    "lg": "12px",
    "full": "9999px"
  },
  "shadow": {
    "sm": "0 1px 2px rgba(0,0,0,0.05)",
    "md": "0 4px 6px rgba(0,0,0,0.07)",
    "lg": "0 10px 15px rgba(0,0,0,0.1)"
  }
}
```

#### Layer 2: Component Library（コンポーネントカタログ）

各コンポーネントを「名前・Props一覧・状態別バリアント・コード例」で定義する:

```tsx
// Button コンポーネント仕様
interface ButtonProps {
  variant: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  icon?: 'left' | 'right' | 'only';
  children: React.ReactNode;
  onClick?: () => void;
}

// 使用例（AIがこれをコピーして実装する）
<Button variant="primary" size="md">
  お問い合わせ
</Button>
<Button variant="secondary" size="sm" icon="left">
  資料をダウンロード
</Button>
<Button variant="primary" size="lg" loading>
  送信中...
</Button>
```

#### Layer 3: Interaction Rules（インタラクションルール）

```
===== デザインルール =====
【状態】
- すべてのクリック可能要素に hover/focus/active の3状態を実装する
- disabled 状態は opacity: 0.5 + cursor: not-allowed
- loading 状態はスピナーアイコン + テキスト維持 + 操作不可

【アニメーション】
- トランジションは 150ms ease-in-out で統一
- モーダル/ドロワーは開くとき 200ms ease-out、閉じるとき 150ms ease-in
- ページ内スクロールアニメーションは使用しない

【アクセシビリティ】
- すべてのフォーム要素に aria-label または関連する <label> を持つ
- フォーカスリングは outline: 2px solid primary / outline-offset: 2px
- 色だけで意味を伝えない（エラーは赤＋アイコン＋テキスト）

【レスポンシブ】
- ブレークポイント: sm(640px) / md(768px) / lg(1024px) / xl(1280px)
- モバイルファーストで記述する
- タッチターゲットは最小 44x44px
=====
```

### 2.2 デザインシステムを「参照ファイル」として渡すワークフロー

最も実用的な方法は、**デザインシステム情報を独立したファイル**として保存し、AIに「このファイルを読んでUIを生成せよ」と指示すること:

```
あなたはオージャストのブース制作会社サイトのUIを生成するエンジニアです。

【参照ファイル】
- DESIGN_TOKENS.json — ブランドカラー・タイポグラフィ・スペーシング
- COMPONENTS.md — 使用可能なコンポーネント一覧とコード例
- RULES.md — アニメーション・アクセシビリティ・レスポンシブルール

【タスク】
上記のデザインシステムに従って、以下のページを実装してください:
- /booth-gallery: 展示会ブースの実績ギャラリーページ
- 3列グリッドで写真＋タイトル＋簡単な説明
- フィルター機能（業種別 / 年別）
- クリックでモーダル詳細表示
```

---

## 3. E2E検証: 生成されたUIがデザインシステムに従っているか自動チェック

### 3.1 Playwright Component Testing

Playwright のコンポーネントテストで、各コンポーネントのスタイルが Design Tokens と一致するか検証する:

```ts
// button.spec.tsx — Button コンポーネントのデザインシステム準拠テスト
import { test, expect } from '@playwright/experimental-ct-react';
import Button from './Button';

test('プライマリボタンの色がデザイントークンと一致する', async ({ mount }) => {
  const component = await mount(<Button variant="primary">送信</Button>);
  await expect(component).toHaveCSS('background-color', 'rgb(26, 86, 219)'); // #1A56DB
  await expect(component).toHaveCSS('border-radius', '8px'); // md
  await expect(component).toHaveCSS('font-family', /Inter/);
});

test('ホバー時に色が変化する', async ({ mount }) => {
  const component = await mount(<Button variant="primary">送信</Button>);
  await component.hover();
  await expect(component).toHaveCSS('background-color', 'rgb(22, 72, 192)'); // #1648C0
});

test('disabled状態が正しい', async ({ mount }) => {
  const component = await mount(<Button variant="primary" disabled>送信不可</Button>);
  await expect(component).toHaveCSS('cursor', 'not-allowed');
  await expect(component).toHaveCSS('opacity', '0.5');
});
```

### 3.2 ビジュアルリグレッションテスト（Chromatic / Playwright Screenshot）

デザインシステムの変更やリファクタリングで既存UIが崩れていないかを自動検出:

```bash
# Playwright のスクリーンショット比較
npx playwright test --update-snapshots  # ベースライン生成
npx playwright test                      # 差分検出（CIで実行）
```

### 3.3 アクセシビリティ自動チェック

```ts
import AxeBuilder from '@axe-core/playwright';

test('ページにアクセシビリティ違反がない', async ({ page }) => {
  await page.goto('/booth-gallery');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
```

### 3.4 デザインシステム準拠スコア（自動採点）

| テストカテゴリ | 項目数 | 採点方法 | 目標スコア |
|--------------|-------|---------|-----------|
| Token一致 | 10 | CSS値とトークンの突合 | 100%（全項目PASS） |
| コンポーネント状態 | 6 | hover/focus/active/disabled/loading/empty | 100% |
| レスポンシブ | 4 | 4ブレークポイントでレイアウト崩れ無し | 100% |
| アクセシビリティ | axe-core全ルール | violations=0 | 100% |
| ビジュアルリグレッション | 主要5画面 | ベースラインとのdiff < 0.1% | 99.9%以上 |

---

## 4. 実装パターン: デザインシステムの選択肢

### 4.1 ゼロから作る（Tailwind + Radix + カスタムトークン）

| 要素 | ツール | 理由 |
|------|-------|------|
| スタイリング | Tailwind CSS v4 | ユーティリティファーストで高速実装、デザイントークンと相性◎ |
| コンポーネントプリミティブ | Radix UI | ヘッドレスUI＝アクセシビリティ内蔵、スタイル自由 |
| アイコン | Lucide | Radixと同じ開発元、一貫したアイコンセット |
| フォーム | React Hook Form + Zod | 型安全なバリデーション |

**AIに渡す設定**: `tailwind.config.ts` の全文（theme.extend.colors / spacing / borderRadius / fontFamily）

### 4.2 既存デザインシステムをそのまま使う

| デザインシステム | 特徴 | AIエージェント対応 | オージャスト適用例 |
|----------------|------|------------------|------------------|
| **Shadcn/UI** | Radix + Tailwind ベース、コピペで導入、カスタマイズ自由 | ドキュメント充実、AIがよく学習 | ブース制作会社サイト全体 |
| **Astryx (Meta)** | 150+コンポーネント、7テーマ、CLI/MCP対応 | Agent-ready設計、グローバルCLI | イベントLP、デジタル展示UI |
| **MUI (Material UI)** | 業界最多のコンポーネント、大規模向け | AI学習量最大、コード例豊富 | 管理画面・ダッシュボード |

### 4.3 ハイブリッド（デザイントークンだけ定義＋AIに自由に作らせる）

最小限のアプローチ: **デザイントークンだけをJSONで定義**し、コンポーネントの実装はAIに任せる。

```json
{
  "tokenFile": "design-tokens.json",
  "rules": [
    "すべてのコンポーネントは design-tokens.json の値を使う",
    "新しい色・スペーシング・フォントサイズを追加しない",
    "既存のコンポーネントコードは書き換えず、新しいページではインポートして使う"
  ]
}
```

→ 導入コストが最も低く、既存サイトのリニューアルに適する。

---

## 5. オージャストでの適用

### 5.1 ブース制作会社サイト（コーポレートサイト）

1. 現行サイトからブランドカラー・タイポグラフィを抽出 → `design-tokens.json`
2. 主要コンポーネント（Button, Card, Modal, Tab, Form）を Radix + Tailwind で実装 → `components/` に配置
3. `CLAUDE.md` または `DESIGN.md` に「UI生成時は design-tokens.json と components/ を参照すること」と明記
4. AI（Claude Code）が新しいページを生成する際、自動的にトークン＋既存コンポーネントを参照
5. Playwright E2E テストでデザインシステム準拠を自動検証

### 5.2 展示会用デジタル展示UI

1. 展示会ごとにテーマカラーを `design-tokens.json` に設定（上書き）
2. イベント固有のコンポーネント（作品ビューアー、マップ、タイムライン）を追加実装
3. AIに「このイベントのデジタル展示UIを生成せよ。デザインシステムは DESIGN_TOKENS.json に従うこと」と指示
4. 生成後に自動テスト + スクリーンショット検証

### 5.3 イベントLP（ランディングページ）

1. 汎用デザイントークン（ブランドカラー・タイポグラフィ）をベースに
2. イベントごとにアクセントカラーだけ上書き
3. プロンプトに「以下のデザインシステムに従って、レスポンシブなイベントLPを1枚生成せよ」＋トークンJSON
4. 生成後、LP専用のE2Eテストを自動実行（CTAの色・フォームのバリデーション・モバイル表示）

---

## 6. 実装手順

### フェーズ1: デザインシステムの文書化（1日）
1. 既存サイトのデザイントークンを抽出して `design-tokens.json` を作成
2. 主要コンポーネントをコード化（Button, Card, Form, Modal, Tab）
3. `CLAUDE.md` にデザインシステム参照ルールを追記
4. Storybook またはドキュメントページでコンポーネントカタログを公開

### フェーズ2: AIプロンプトテンプレートの整備（1日）
1. デザインシステム注入用プロンプトテンプレートを作成
2. 既存プロジェクトの `DESIGN.md` を拡充（トークン＋コンポーネント一覧＋ルール）
3. AIエージェント（Claude Code / Codex）の設定にデザインシステム参照を追加
4. テスト生成と調整（3〜5回の試行で品質を確認）

### フェーズ3: E2E検証の自動化（2日）
1. Playwright Component Testing でトークン一致テストを実装
2. スクリーンショット比較（ビジュアルリグレッション）を CI に組み込み
3. axe-core でアクセシビリティテストを自動化
4. デザインシステム準拠スコアのレポート出力を実装

### フェーズ4: 実案件適用（継続）
1. ブース制作会社サイトのリニューアルで試行
2. 展示会用デジタル展示UIで試行
3. イベントLPで試行
4. フィードバックを元にデザインシステムとテストを更新

---

## 7. 既存との関係

| 項目 | 関係 |
|------|------|
| **X-0158: LLM UI Smells** | デザインシステム指定と併用。デザインシステムで「正しいUI」を定義し、ネガティブプロンプトで「AI臭」を除外。両面指定で品質が最大になる。 |
| **X-0159: タスク別モデル割り当て** | UI生成タスクは Claude（デザイン理解）に割り当て、デザインシステムを参照させる。GPTはコーディング実装に使う。 |
| **X-0034: Astryx UIデザインシステム** | Astryx は Layer 2（コンポーネントライブラリ）の実装選択肢。CLI/MCP対応でAIとの親和性が高い。 |
| **X-0072: デザインリファレンス指定** | リファレンスサイトをプロンプトに含める手法は Layer 1〜3 より軽量。まずは X-0072 のリファレンス指定から始め、徐々に本格的なデザインシステムに移行できる。 |
| **X-0147: Playwright UI自動化** | Playwright は E2E検証の基盤。X-0147 のブラウザ自動化技術をコンポーネントテスト＋ビジュアルリグレッションに拡張する。 |
| **X-0056: 無料デザインワークフロー** | 無料ツールでもデザイントークンをJSONで定義すれば、AI生成UIの一貫性を担保できる。 |
| **X-0140: AIエージェント無料デザインリソース** | デザインシステムをゼロから作る代わりに、無料デザインリソース（Open UI、shadcn等）をベースにカスタマイズする方法を提供。 |

---

## 8. 期待効果

| 指標 | 現在 | 目標（3ヶ月後） | 測定方法 |
|------|------|---------------|---------|
| UI一貫性 | ページ間でスタイルが不統一（目視でわかる） | 全ページが同一トークンを使用（自動テストで証明） | Playwright token一致テスト |
| 本番投入までの時間 | 1ページあたり修正3〜5回 | 修正1〜2回（初回生成から本番品質） | 生成→承認までのサイクル数 |
| コンポーネント重複率 | 推定30%（同じ機能が別実装） | 5%未満 | コード重複スキャン |
| アクセシビリティ違反 | 未測定（発見時に修正） | axe-core violations = 0 | CI自動テスト |
| ビジュアルリグレッション | 気づいた時に手動修正 | 99.9%以上一致 | スクリーンショット比較 |
| 新規ページ生成速度 | 1ページ3〜5時間（設計〜実装〜修正） | 1時間以内（AI生成＋E2E検証） | タイムトラッキング |

---

## 9. 注意点・リスク

- **デザインシステムのメンテナンス負荷** — トークン・コンポーネントを最新に保つ運用が必要。更新忘れがあるとAIが古いデザインで生成する。月1回の棚卸しを推奨。
- **過剰な制約** — デザインシステムを細かく指定しすぎるとAIの創造性が損なわれる。「トークンは厳守、レイアウトは自由」などのバランスが重要。
- **プロジェクトごとのカスタマイズ** — 展示会ごとにテーマカラーが異なる場合、トークンの上書き仕組み（JSONのマージ）を用意する。
- **AIモデルのデザインシステム学習** — Shadcn/UI や MUI は AI の学習データに多く含まれるため「正確に生成できる」が、カスタムデザインシステムは生成精度が低い。トークン＋コード例を徹底的に与える必要がある。
- **テストのメンテナンス** — デザイントークンを変更すると Playwright テストの期待値も変わる。トークン変更とテスト更新をセットで行う仕組み（トークンJSONからテスト期待値を自動生成）を推奨。