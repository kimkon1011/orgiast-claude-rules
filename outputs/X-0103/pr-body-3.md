# AIニュース提案 X-0103: SEO・AI検索ページ最適化テンプレート

## 概要

ページ上のリソース要素（価格表・ファセットリンク・著者バイライン・制作説明など）をクリックすると、SEO / AI Search / AI Agent の3軸で最適化状態を確認できるテンプレートを提供する。

## 変更内容

- `docs/ai-news-x0103-seo-ai-search-template.md` — 提案全文（テンプレートHTML・要素別チェックリスト・JSON-LDスニペット・オージャスト適用手順4ステップ）
- `outputs/X-0103/README.md` — 出力ディレクトリ解説を更新
- `outputs/X-0103/pr-body-3.md` — 本PR説明文

## X-0169との違い

本提案は**即実行可能なテンプレートHTML**と**オージャスト実サイトへの具体的適用手順**に焦点を当てる。X-0169（概念編）が設計思想と全体アーキテクチャを詳述するのに対し、本提案はコピペで使える実装とチェックリストで補完する。

## 検証

- テンプレートHTMLの構文チェック（JSONパース・data-inspect属性の整合性）
- JSON-LDスニペットのschema.org準拠確認
- 要素別チェックリストが実サイトに適用可能であることを確認

🤖 Generated with [Claude Code](https://claude.com/claude-code)