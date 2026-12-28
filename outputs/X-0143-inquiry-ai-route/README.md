# 問合せにAI経由を入れる — 実装パッケージ

**X-0143 subtask**: サイト問い合わせフォームに「知ったきっかけ」選択欄 + 「AIの回答」選択肢 + AI回答サマリー表示ウィジェットを追加する。

> 観測日: 2026-12-19
> 対象サイト: https://www.orgiast.jp / https://rebooth.co.jp
> 対応CMS: WordPress（Contact Form 7 / MW WP Form / Gravity Forms）
> 推定工数: 20分（初回セットアップ）

---

## ファイル構成

```
X-0143-inquiry-ai-route/
├── README.md                     # 本ファイル（実装ガイド）
├── inquiry-ai-widget.html        # AI回答サマリー表示ウィジェット（WordPressに埋め込み）
└── wordpress-integration.md      # WordPressでの具体的な設定手順
```

---

## クイックスタート

### Step 1: 「知ったきっかけ」フィールドを追加（5分）

お使いのフォームプラグインに応じて、以下の選択フィールドを追加する:

**Contact Form 7** — フォーム編集画面に以下を追加:
```
[select your-referrer "選択してください" "Google検索" "AIの回答（ChatGPT・Claude・Gemini等）" "SNS（X・Instagram等）" "知人の紹介" "展示会・イベント" "雑誌・記事" "その他"]
```

**MW WP Form** — 管理画面 > フォーム編集 > プルダウンメニューを追加:
| 設定項目 | 値 |
|---------|-----|
| 名前 | `your-referrer` |
| 必須 | いいえ |
| 選択肢（1行1つ） | `選択してください` / `Google検索` / `AIの回答（ChatGPT・Claude・Gemini等）` / `SNS（X・Instagram等）` / `知人の紹介` / `展示会・イベント` / `雑誌・記事` / `その他` |

**Gravity Forms** — ドロップダウンフィールドを追加し、上記の選択肢を設定。

### Step 2: AI回答サマリーウィジェットを設置（10分）

1. `inquiry-ai-widget.html` を開く
2. `__AI_RESPONSES__` セクションに最新のAI回答結果を記入（初回は以下にテンプレートあり）
3. WordPress管理画面 > 外観 > ウィジェット > カスタムHTMLブロックにコードを貼り付け
4. 問い合わせフォームの横（PC）または下（スマホ）に配置

### Step 3: 初回のAI回答を取得（5分）

以下のプロンプトを ChatGPT / Claude / Gemini / Perplexity で実行し、結果を記録:

```
# プロンプト
「株式会社オージャスト（展示会ブース制作）について教えてください」
「https://rebooth.co.jp のサービスを要約してください」
「日本の展示会ブース制作会社を比較して、おすすめを教えてください」
```

結果を `inquiry-ai-widget.html` の `__AI_RESPONSES__` セクションに反映。

---

## メンテナンス

| タスク | 頻度 | 担当 |
|--------|------|------|
| AI回答サマリーの内容更新 | 週1回またはAEO月次監査と同時 | Claude Code（監査時に反映） |
| 「知ったきっかけ」集計レポート | 月1回 | 手動または経理ハブ連携 |
| 選択肢の見直し（AIの種類分割等） | 四半期に1回 | kim判断 |

---

## 期待される効果

1. **AI経由の問い合わせを正確に把握** → これまで `direct` に埋もれていたAI経路の問い合わせ件数が可視化される
2. **AEO/LLMO施策の効果測定が可能** → 改善前後のAI経由問い合わせ比率の変化を追跡できる
3. **来訪者のAI認知を活用** → AI回答サマリーを見た来訪者が「この会社はAIにも評価されている」と感じ、問い合わせに進む
4. **コストゼロで開始** → フォームの選択肢追加とHTMLウィジェット貼り付けだけで完了。追加のツール・API契約不要

## 参考

- 提案文書: [docs/ai-news-x0143-inquiry-ai-route.md](../../docs/ai-news-x0143-inquiry-ai-route.md)
- 関連: X-0143 AEO監査プロンプト (`outputs/X-0143-aeo-audit-prompt/`)
- 関連: X-0142 AI検索チェックリスト (`ai-visibility/x-0142-ai-search-visibility-evaluation.md`)