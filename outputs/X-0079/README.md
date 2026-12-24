# X-0079 出力ディレクトリ解説

AIニュース提案 X-0079「AIコーディングエージェントがUIテスト・SEO監査・視覚回帰を自律実行するMCPサーバー `rolepod/uiproof`」の提案書。2026-12-07 の自動セッションで作成。

参照元: https://github.com/nuttaruj/rolepod-uiproof

## 提案の核

`@rolepod/uiproof` はAIコーディングエージェントに実ブラウザ・モバイルデバイス操作能力を与えるMCPサーバー。9つのスキル（verify-ui / audit-a11y / visual-diff / scaffold-e2e / measure-cwv / audit-seo 等）を通じて、AIがUI検証から品質レポート生成までを自律実行できる。2026年後半に急増した「AIエージェント向けUI検証ツール」の中で唯一の無料・フルスタックOSSとして差別化される。

オージャストでは制作サイトの品質検証自動化（コンソールエラー・a11y・視覚回帰・CWV・SEO監査）に即時適用可能で、1サイトあたりの検証工数を**88〜100%削減**する試算。

## 成果物

| ファイル | 内容 |
|---------|------|
| `research/ai-news-x0079-ui-proof-mcp.md` | 提案全文（外部事例・アーキテクチャ詳細・競合比較・オージャスト応用計画・費用対効果・リスク分析） |
| `pr-body.md` | PR説明文 |

## 関連X提案

- X-0078: AI自律SEO改善サイクル — SEO監査の自動化と相補的関係
- X-0049: SEO小規模ページテスト
- X-0019: AI SEOエージェントミニサイト

🤖 Generated with [Claude Code](https://claude.com/claude-code)