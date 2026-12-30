# X-0132: GA4でAI検索流入ページを特定 — AI Overviews表示ページの分析手法

## 概要
GoogleのAI Overviews・AI Modeで自社サイトのどのページが表示されているかをGA4のSearch Console統合から特定し、Google検索全体と比較する方法を解説。株式会社オージャストの展示会ブース制作サイトを対象に、AIに引用されやすいページの特徴を調べ、施策の優先順位付けを行う。

## GA4とSearch Consoleの連携で見えるもの

GA4単体では「AI Overviewsでの表示」を直接のディメンションとして取得できない。しかし、以下の2つのデータを組み合わせることでAI検索流入ページを特定できる：

| データソース | 取得できる情報 | 制限 |
|-------------|---------------|------|
| GA4 + Search Console連携 | サイト全体のオーガニック検索流入ページ・クエリ | AI Overviewsの識別不可 |
| GSC Search Analytics API (`scope: generativeAi`) | AI Overviews等の生成AI検索の表示回数・クリック・CTR（ページ別） | query・positionディメンション非対応 |

**鍵**: GSCの `generativeAi` スコープで取得したデータをGA4のページパフォーマンスデータと結合し、AI検索の影響をページレベルで評価する。

## 実装手順

### ステップ1: GSC生成AIデータの取得

既存ツール `gsc-ai-search.mjs` を使用:

```bash
# AI Overviewsデータをページ＋日付で取得
node tools/gsc-ai-search.mjs --fetch --dimensions page,date --json --output outputs/ai-search-data.json

# 直近90日間
node tools/gsc-ai-search.mjs --fetch --days 90 --dimensions page,date --json --output outputs/ai-search-90d.json

# デバイス別・国別も含めたフル分析レポート
node tools/llmo-gsc-measure.mjs --report --days 90 --output seo/reports/llmo-report-90d.md
```

### ステップ2: GA4のSearch Console統合を確認

GA4管理画面 → 「Search Console」で以下の項目を確認：
- サイト全体の表示回数・クリック・CTR（AI Overviewsを含むGoogle検索全体）
- ランディングページ別のパフォーマンス
- クエリ別のパフォーマンス

### ステップ3: 比較分析

GSC生成AIデータとGA4のSearch Consoleデータを比較：

| 指標 | Google検索全体 (GA4) | AI Overviews (GSC) | 割合 |
|------|---------------------|--------------------|------|
| 表示回数 | A | B | B/A×100 |
| クリック数 | C | D | D/C×100 |
| CTR | C/A×100 | D/B×100 | — |

### ステップ4: AIに引用されやすいページの特徴分析

表示回数上位ページを抽出し、共通する特徴を分析：

1. **ページタイプ**: 事例ページ・サービスページ・FAQ・ブログ記事のどれか
2. **コンテンツの深さ**: 一次情報（独自写真・実績データ）の有無
3. **構造化データ**: FAQ・HowTo・Productスキーマの実装有無
4. **情報の鮮度**: 最終更新日が新しいか
5. **直接回答性**: ページ冒頭2〜4文が質問への直接回答になっているか

## オージャスト適用

### 現状（X-0142評価レポートより）

| 評価項目 | 状態 | 詳細 |
|---------|------|------|
| AI存在計測 | 🔴 未実施 | GSC生成AIレポート未確認、ChatGPT/Perplexityでの表示未把握 |
| 引用・クリック分離測定 | 🔴 未実施 | Search Console引用URL未確認、AI経由問い合わせ計測未設定 |
| robots.txt AIクローラー明示 | ⚠️ 改善推奨 | OAI-SearchBot・ClaudeBot等の個別Allow行なし |

### 推奨アクション

| 優先度 | アクション | 使用ツール |
|--------|----------|-----------|
| P0 | GSC生成AIデータの初回取得（全期間） | `gsc-ai-search.mjs --fetch` |
| P0 | GA4 Search Console連携の確認とデータ出力 | GA4管理画面 |
| P1 | AI検索表示回数上位10ページの特定 | `llmo-gsc-measure.mjs --report` |
| P1 | 各ページの構造化データ診断 | X-0085 AEO監査プロンプト |
| P2 | 低CTRページ（表示10回以上・CTR2%未満）の改善 | `gsc-ai-search-low-ctr.mjs` |
| P2 | 3ヶ月後の再計測と推移比較 | 定期実行（cron） |

### 期待される成果

- AI Overviewsで表示されているページの一覧化
- AI検索CTRと通常検索CTRの差異の把握
- AIに引用されやすいコンテンツパターンの特定
- 改善施策の優先順位の根拠データ

## 参考

- [X-0095: AEO監査レポート](20261217-x0085-aeo-audit-prompt.md) — robots.txt・構造化データ診断
- [X-0142: AI検索可視性評価](ai-visibility/x-0142-ai-search-visibility-evaluation.md) — フレームワーク評価
- [gsc-ai-search.mjs](tools/gsc-ai-search.mjs) — GSC生成AIデータ取得ツール
- [llmo-gsc-measure.mjs](tools/llmo-gsc-measure.mjs) — LLMO測定レポート生成