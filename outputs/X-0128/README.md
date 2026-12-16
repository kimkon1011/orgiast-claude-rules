# X-0128 出力ディレクトリ解説

AIニュース提案 X-0128「ブラウザ操作はMCPよりCLI+Skill — Vercel agent-browser / playwright-cli / chrome-devtools 比較」の提案書。2026-12-11 自動セッションで作成。

## 提案の核

MCPベースのブラウザ操作（browser-use MCP Server 等）が抱える「ツール呼び出しオーバーヘッド・コンテキスト汚染・状態管理の複雑さ」に対し、CLIツール3種を役割分担して使う代替アプローチを提示する。

| 役割 | ツール |
|------|-------|
| 日常操作（フォーム・画面遷移） | agent-browser |
| E2E回帰テスト（公開後導線） | playwright-cli |
| パフォーマンス測定（LCP等） | chrome-devtools |

## 成果物

| ファイル | 内容 |
|---------|------|
| `docs/ai-news-x0128-browser-cli-skill.md` | 提案全文（背景・3ツール調査・役割分担・オージャスト適用・導入手順） |
| `pr-body.md` | PR説明文 |

## 期待効果（CLI + Skill vs MCP）

| 指標 | 改善率 |
|------|-------|
| アクションレイテンシ | 75%減 |
| トークン消費 | 30〜50%減 |
| テスト作成コスト | 80%減 |
| 障害切り分け時間 | 90%減 |

## 関連

- X-0039: ドキュメント中心階層型AI — Skill 設計思想の基盤
- X-0065: Copilot for Exhibition — ブラウザ操作自動化の先行事例
- スキル定義規約: `skills/設計規約.md`
