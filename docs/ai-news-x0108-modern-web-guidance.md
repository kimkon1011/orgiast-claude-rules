# AIニュース提案 X-0108: Modern Web Guidance でネイティブUI

- **提案日**: 2026-12-08
- **カテゴリ**: 開発ツール・フロントエンド品質
- **ステータス**: 提案
- **関連**: X-0102（SKILL.md分離）

---

## 概要

Google Chrome チームが公開する **Modern Web Guidance** は、モダンなWebプラットフォームAPI（`<dialog>`、`<popover>`、CSS Anchor Positioning、View Transitions など）のベストプラクティスを、AIエージェント（Claude Code、Cline、Cursor など）が検索・取得・実装できるスキルパッケージ。プロジェクトに追加するだけで、最新のWeb標準に沿ったコードを自動生成できるようになる。

---

## インストールと初期設定

```bash
# プロジェクトルートでスキルを追加
npx skills add GoogleChrome/modern-web-guidance --skill modern-web-guidance

# スキルがインストールされる場所
.agents/skills/modern-web-guidance/SKILL.md
skills-lock.json

# Baseline ターゲットをプロジェクト設定に記述
# AGENTS.md または CLAUDE.md に以下を追記:
# This project's Baseline target is Baseline Widely available.
```

---

## 使い方

### Step 1: 検索（search）

「やりたいこと」を英語2〜5語で検索する:

```bash
npx -y modern-web-guidance@latest search "animate dialog modal backdrop"
```

検索結果（JSON形式）から、目的に合ったガイドの `id` を選ぶ。

### Step 2: 取得（retrieve）

選択したIDのガイド全文を取得する:

```bash
npx -y modern-web-guidance@latest retrieve "dialog,animate-to-from-top-layer,declarative-dialog-popover-control"
```

ガイドには実装コード（HTML + CSS + JS）・フォールバック戦略・ブラウザ互換性・アクセシビリティ要件がすべて含まれている。

### Step 3: 実装

取得したガイドに従って実装する。例えば、`<dialog>` モーダルの場合:

```html
<!-- command/show-modal で宣言的に開く -->
<button type="button" command="show-modal" commandfor="estimate-dialog">
  見積もりを表示
</button>

<dialog id="estimate-dialog" aria-labelledby="estimate-title">
  <h1 id="estimate-title">見積もり詳細</h1>
  <form method="dialog">
    <!-- 内容 -->
    <button value="close" autofocus>閉じる</button>
  </form>
</dialog>
```

```css
/* バックドロップのアニメーション含む */
dialog:modal {
  overscroll-behavior: contain;
}
dialog::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
}
```

---

## 実績数値（2026-12-03 時点）

| 指標 | 値 |
|---|---|
| 配布リポジトリ（skills）スター | 28,836 |
| 配布リポジトリ フォーク | 1,259 |
| ソースリポジトリ（GoogleChrome/modern-web-guidance）スター | 12,467 |
| 週間スター増加数 | 約 1,420 |
| 評測: 現代ベストプラクティス準拠スコア | 平均約37ポイント高い |

---

## オージャストでの適用対象

### 1. ブース問い合わせモーダル（`apps/expo-apply/index.html`）

現在は `div.modal-overlay` + `div.modal-content` の自作オーバーレイを使用 → `<dialog>` + `::backdrop` に置き換え。

**現状のコード**: `position: fixed` のオーバーレイ、JS で表示制御、フォーカストラップの自前実装が必要。

**置き換え後**: ブラウザが `showModal()` で inert・フォーカス管理・Esc閉じ・トップレイヤー描画をすべて提供。`::backdrop` で背景スタイルもCSS完結。

### 2. 見積モーダル（同上）

展示会見積の確認画面を `<dialog>` に。`<form method="dialog">` でOK/キャンセルを標準化。

### 3. その他（順次適用）

- 各アプリの確認ダイアログ（削除確認・送信確認など）
- 通知・トースト（`popover` 属性でトップレイヤー通知）
- キャンペーンメールプレビュー（`booth-lead` は既に `<dialog>` 対応済み）

---

## 手順（1画面の実装例）

```
search → retrieve → implement → verify
```

1. `search "modal dialog form"` で該当ガイドを検索
2. `retrieve "dialog"` でガイド全文を取得
3. ガイドに従い、該当ページの `div.modal-overlay` → `<dialog>` に書き換え
4. CSS で `::backdrop` のスタイルとアニメーションを設定
5. 人が見た目を確認（公開前に実ブラウザ表示で検証）

---

## 期待効果

- **コード削減**: 自作モーダルのJS（フォーカストラップ・Esc制御・inert管理）が不要に
- **アクセシビリティ向上**: ネイティブ `<dialog>` は WCAG 準拠のフォーカス管理・ARIA を自動提供
- **メンテナンス性**: ブラウザ更新に追従するコードが不要（APIが標準化済み）
- **一貫性**: 全アプリで同じ `<dialog>` / `<popover>` パターンに統一
- **AI連携**: Modern Web Guidance スキルで、今後も常に最新のベストプラクティスを取得可能

---

## 次のアクション

- [ ] 提案内容の確認（kim / nishi）
- [ ] `expo-apply/index.html` のモーダルを `<dialog>` に書き換え
- [ ] 書き換え後、実ブラウザ表示で見た目確認（`verify-live.mjs`）
- [ ] 残りのアプリにも順次適用
- [ ] AGENTS.md または CLAUDE.md に Baseline ターゲットを追記
