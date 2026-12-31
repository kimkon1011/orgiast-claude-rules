# SEO監査結果: rebooth.co.jp（展示会ブース制作サイト）

**実施日**: 2026-12-04
**対象**: https://rebooth.co.jp/
**CMS**: WordPress 7.1.5（テーマ: rebooth）
**SEOプラグイン**: All in One SEO 4.9.9

## ファイル一覧

| # | ファイル | 内容 | 状態 |
|---|---------|------|------|
| 01 | [01_operator_jsonld.md](01_operator_jsonld.md) | 運営者JSON-LD（Organization/WebSite/BreadcrumbList） | **TO CONFIRM** |
| 02 | [02_page_type_badge.md](02_page_type_badge.md) | ページ種別の名札とh1構造の改善案 | **TO CONFIRM** |
| 03 | [03_robots_llms_txt.md](03_robots_llms_txt.md) | robots.txt現状確認・llms.txt下書き | ✅ 確認済み |
| 04 | [04_title_desc.csv](04_title_desc.csv) | タイトル・説明の現行/修正案/理由 | **TO CONFIRM** |
| 05 | [05_intro_qa_draft.md](05_intro_qa_draft.md) | 冒頭文案とFAQ構造化データ案 | **TO CONFIRM** |

## 確認コマンド

```bash
# JSON-LD バリデーション（Google リッチリザルトテスト相当）
# 実際のデプロイ前に以下で検証すること:
# 1. https://validator.schema.org/ に 01_operator_jsonld.md のJSONを貼り付け
# 2. Google リッチリザルトテスト: https://search.google.com/test/rich-results

# 構造化データの実装後、該当ページのソースを確認
curl -sL https://rebooth.co.jp/ | grep -c 'application/ld+json'
# → 1以上ならOK

# robots.txt 確認
curl -sI https://rebooth.co.jp/robots.txt | head -5

# llms.txt 確認（実装後）
curl -sL https://rebooth.co.jp/llms.txt | head -20

# タイトル・description 確認
curl -sL https://rebooth.co.jp/ | grep -E '<title|<meta name="description"'

# h1 確認（各ページ）
curl -sL https://rebooth.co.jp/ | grep -oE '<h1[^>]*>.*?</h1>'
```

## TO CONFIRM（人が確認する必要がある項目）

以下の項目は事実確認ができていないため、**金さんまたは関係者が確認してから反映**すること。

1. **01_operator_jsonld.md**: 運営者情報（会社名・所在地・電話番号・代表者名）の正確性
2. **01_operator_jsonld.md**: ロゴ画像URLの現在のパスが正しいか
3. **02_page_type_badge.md**: トップページのh1構造変更の是非（SVGロゴをh1にしたままにするか、テキストh1を別に追加するか）
4. **04_title_desc.csv**: 各修正案の文言の最終決定
5. **05_intro_qa_draft.md**: FAQの質問・回答内容の確認