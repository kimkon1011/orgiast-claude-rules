# X-0129 出力ディレクトリ解説

AIニュース提案 X-0129「先にTEST_PLAN.md、testid属性を固定 — コード生成前に回帰と探索を分けるE2Eテスト計画手法」の提案書。2026-12-11 の自動セッションで作成。

## 提案の核

コード生成の前にTEST_PLAN.mdで回帰テストと探索的テストを分離する手法を文書化。Playwrightの `getByTestId` と `testIdAttribute` の設定を正しく行い、data-test 属性をページ要素に付与してからE2Eテストを生成するワークフローを定義する。

## 成果物

| ファイル | 内容 |
|---------|------|
| `research/ai-news-x0129-test-plan-testid-fix.md` | 提案全文（TEST_PLAN.md手法・data-test実装・オージャスト適用） |
| `templates/TEST_PLAN.md` | TEST_PLAN.md テンプレート（全プロジェクト共通） |
| `pr-body.md` | PR説明文 |

## 参考リンク

- https://playwright.dev/docs/api/class-page#page-get-by-test-id — Playwright getByTestId API
- https://playwright.dev/docs/api/class-testconfig#test-config-use-test-id-attribute — testIdAttribute設定