# AIニュース提案 X-0117: 自律型サイト開発 × Claude API — AI開発自動化の実践手順

## 概要

AIニュース提案 [X-0117] を追加。GitHub Actions × Claude API による完全自律改善型サイトの構築事例（Zenn公開）を分析し、AI開発自動化の実践手順として文書化。1日1改善・4層防御・低コスト運用（月$5以下）の設計思想が中心。

## 主な内容

1. **5つの自動ワークフロー**: daily-update（SEO）・weekly-optimize（LP改善）・auto-improve（UX改善）・x-auto-post（SNS）・x-analytics（分析）
2. **安全設計の4層防御**: HTTP確認→git revert→LINE通知→コスト監視
3. **暴走対策**: コード側バリデーションの二重化、1日1箇所ルール
4. **低コスト運用**: Claude Haiku統一で月$5以下の実績
5. **オージャスト応用**: 展示会ブースLP・制作サイトSEOへの適用案

## 既存ナレッジとの差別化

- X-0143（AI開発自動化の全体設計）→ 本提案は具体的な実装事例として補完
- X-0018（評価エージェントループ）→ auto-improveの安全設計（1日1箇所+コード検証）を統合可能
- X-0107（Claude Code SEO改善ループ）→ Haikuクラスでも実運用可能であることを実証

🤖 Generated with [Claude Code](https://claude.com/claude-code)