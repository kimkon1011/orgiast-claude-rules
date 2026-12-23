# X-0105: AI検索向けコンテンツ（公開用ページ）

> **AIニュース提案 X-0105「週次GSCと4クリック以内の内部リンク」** のフェーズ2実装。
> 2026-12-13 自動セッションで作成。

## 背景

AI検索（ChatGPT / Perplexity / Gemini / Claude / Google AI Overview）では、15語以上の検索クエリが3倍、AI Modeクエリは従来の3倍長く、フォローアップ質問が2倍以上に増加している。公開すべきコンテンツタイプとして以下が有効：

- Best X for Y ページ
- X vs Y 比較ページ
- 業界特化ユースケース
- 価格・代替ガイド
- 意思決定段階バイヤーガイド
- 具体的顧客問題・異議対応コンテンツ

## 成果物

| ファイル | タイプ | ターゲットスラッグ | 説明 |
|---------|--------|-------------------|------|
| `best-for-large-event.html` | Best X for Y | `/booth/best-for/large-scale-event/` | 大規模イベント向け展示会ブース制作ガイド |
| `comparison-build-vs-rental.html` | X vs Y 比較 | `/booth/comparison/build-vs-rental/` | ブース制作 vs レンタルの徹底比較 |
| `industry-automotive.html` | 業界特化 | `/booth/industry/automotive/` | 自動車展示会向けブース制作 |
| `guide-cost.html` | 価格ガイド | `/booth/guide/cost/` | 展示会ブース費用完全ガイド |
| `guide-decision.html` | 意思決定ガイド | `/booth/guide/decision/` | 展示会ブースの選び方 |
| `objection-low-budget.html` | 顧客課題対応 | `/booth/faq/low-budget-objection/` | 予算が少ないけど展示会に出展したい |

## AI検索最適化の実装ポイント

各ページは X-0056「AI引用を増やす前倒しコンテンツ構造」の原則に従う：

1. **最初の1/3に最重要情報を集中** — 固有名詞・数値を冒頭段落に配置
2. **H2を見出しを質問形式に** — AIがユーザーの質問に答えやすくする
3. **固有名詞密度20.6%目標** — 「株式会社オージャスト」「Re:ブース」を繰り返し記載
4. **断定的言語** — 「〜です」「〜でした」で確信を持たせる
5. **JSON-LD構造化データ** — Article / FAQPage / ItemList スキーマ
6. **内部リンク** — 関連ページへのリンクを各ページに配置
