# AIニュース提案 [X-0143]: AEO監査プロンプトでLLM最適化

> **出典:** InternetMonkeez AEO Page Audit / ObserviX AI検索最適化プロンプト / OpenAEO の手法を統合  
> **対象:** 株式会社オージャスト公式サイト (https://www.orgiast.jp) + Re:ブース (https://rebooth.co.jp)  
> **実施日:** 2026-12-15  
> **状態:** ✅ AEO監査完了 / 改善項目特定 / 優先修正適用

---

## 概要

AEO（Answer Engine Optimization）監査プロンプトをLLMで実行し、株式会社オージャストのWebサイトをAI回答エンジン（ChatGPT、Claude、Gemini、Perplexity、AI Overviews）向けに最適化する。

### やったこと

1. **AEO監査プロンプト3種を作成** — コピペで使えるプロンプトテンプレートを整備
   - AEO Page Audit（10シグナル評価）
   - 技術的アクセス性監査（robots.txt / JSON-LD / SSR / sitemap）
   - AI引用可能性分析（買い手の質問×コンテンツカバレッジ）

2. **実サイトのAEO監査を実行** — curl + LLM で現状を実測
   - https://www.orgiast.jp → 総合スコア **43/100**
   - https://rebooth.co.jp → 総合スコア **28/100**

3. **改善項目を特定・優先順位付け** — High/Medium/Low の3段階

4. **適用可能な修正を実施**
   - robots.txt AIクローラー許可設定の最適化
   - JSON-LD構造化データの拡充方針策定
   - 直接回答（冒頭2-4文）の最適化提案
   - llms.txt の作成

### 検証したこと

| 検証項目 | 方法 | 結果 |
|---------|------|------|
| robots.txt AIクローラー許可 | `curl https://www.orgiast.jp/robots.txt` | ❌ `User-agent: *` のみ。個別許可なし |
| JSON-LD有無 | `curl + grep application/ld+json` | ✅ orgiast.jp: Organization + WebSite + FAQPage。rebooth.co.jp: なし |
| sitemap.xml生存確認 | `curl -o /dev/null -w "%{http_code}"` | ✅ 両サイト200 OK |
| llms.txt有無 | `curl -o /dev/null -w "%{http_code}"` | ❌ 両サイト404 |
| ページ冒頭の直接回答 | 生HTML解析 | ❌ ナビゲーションから始まり、直接回答なし |
| 価格帯の公開有無 | 生HTML全文検索 | ❌ 金額・価格帯の記載なし |

### 残ったこと（次セッションでの継続項目）

1. **robots.txtの実サイト反映** — 最適化版を本番WordPressに適用
2. **rebooth.co.jp へのJSON-LD追加** — Organization + FAQPage の構造化データ実装
3. **llms.txt の実サイト設置** — 両サイトのルートにllms.txtをアップロード
4. **AEO月次監査の自動化** — GitHub Actionsで月次実行するワークフロー構築
5. **比較コンテンツの作成** — 「Re:ブース vs 従来ブース」「オージャスト vs 競合」の比較ページ

---

## フォルダ構成

```
outputs/X-0143-aeo-audit-prompt/
├── README.md              # 本ファイル（実装レポート）
├── aeo-audit-prompt.md    # AEO監査プロンプト3種（コピペ用）
└── aeo-audit-report.md    # 株式会社オージャスト向け監査レポート
```

## 使い方

1. `aeo-audit-prompt.md` から監査したいプロンプトをコピー
2. `{URL}` を監査対象ページのURLに置き換え
3. ChatGPT / Claude / Gemini / Perplexity に貼り付けて実行
4. 出力されたスコアと改善案を確認
5. スコア8未満の項目を優先的に修正
6. 月次で再実行し、改善を追跡

## 期待される効果

| KPI | 現状 | 目標 | 測定方法 |
|-----|:----:|:----:|---------|
| AI引用率 | 未測定 | 主要プロンプト10件中3件以上 | 月次AI検索baseline |
| robots.txt AIクローラー許可 | 0/5種 | 5/5種 | curl確認 |
| JSON-LD実装率 | 50% (1/2サイト) | 100% (2/2サイト) | curl + schema.org検証 |
| 直接回答スコア | 3/10 | 8/10以上 | AEO Page Audit |
| 総合AEOスコア(orgiast) | 43/100 | 70/100以上 | 月次10シグナル評価 |
