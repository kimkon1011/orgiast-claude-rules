# X-0112 出力ディレクトリ解説

AIニュース提案 X-0112「GSCとAI引用を読んでから直す — Claude Code + MCPでSearch Consoleを読取専用接続しAI引用ギャップを特定する実装手法」の提案書。2026-12-08 の自動セッションで作成。

## 提案の核

Google Search Console を Claude Code + MCP 経由で読取専用接続（SA鍵不要）し、自社サイトの順位5–20のクエリと、競合だけがAIに引用されるクエリギャップを特定する実装手法。

## 成果物

| ファイル | 内容 |
|---------|------|
| `research/ai-news-x0112-gsc-mcp-citation-audit.md` | 提案全文（背景・手順・ツール設計・コスト試算・残TODO） |
| `README.md` | このファイル |

## 追加ツール（別タスクで委譲予定）

| ツール | 内容 | 状態 |
|--------|------|------|
| `tools/geo-audit.mjs` | AIクローラー阻害（robots.txt/meta/X-Robots-Tag）の自動監査 | 未実装（codex-do委譲予定） |
| `tools/ai-citation-gap.mjs` | クエリごとの自社/競合引用ギャップ計測 | 未実装（codex-do委譲予定） |

## 関連

- X-0110: Google少クリックでもAI引用を測る（AEO理論編）
- X-0107: GSC×Claude Code SEO改善ループ
- seo/README.md: GSC最適化X-0001/X-0003全19ステップ
