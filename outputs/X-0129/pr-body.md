# AIニュース提案 X-0129: 先にTEST_PLAN.md、testid属性を固定

## 概要

AIニュース提案 [X-0129] を追加。コード生成の前にTEST_PLAN.mdで回帰テストと探索的テストを分離し、data-test属性を固定してからE2Eテストを生成するワークフローを定義する。

## 主な内容

1. **TEST_PLAN.md テンプレート**: 全プロジェクトで共通して使えるテスト計画テンプレート（`templates/TEST_PLAN.md`）
2. **data-test 属性の付与**: オージャストの見積・資料請求・事例詳細ページに `data-test` 属性を追加
3. **testIdAttribute 設定**: `playwright.config.ts` に `testIdAttribute: 'data-test'` を明示する手順
4. **E2Eテスト計画手法**: 回帰テスト（核心導線4本）と探索的テストを分離し、並列実行で高速化

## 既存ナレッジとの差別化

- 既存のテスト関連文書 → 本提案は「コード生成前に計画を書く」工程を固定化
- X-0117（自律型サイト改善）→ 本提案はテスト自動化の入口工程に特化
- X-0126（JSONキー順固定）→ 同様に「生成物の構造を固定してから生成する」設計思想を共有

🤖 Generated with [Claude Code](https://claude.com/claude-code)