## 内容

AIニュース提案 [X-0075]: Gemini を Claude の「サブエージェント」に —— 大規模開発でコストを実測

Google Cloud Japan 公式記事（Yuting Lin, 2026-06-25公開・2026-12-01更新）から、**Claude Code が指揮し Gemini（Antigravity CLI `agy`）が実行するハイブリッド構成の実測データと実装**を文書化:

1. **コスト削減 27〜64%（同品質）**: ADK マルチエージェントビルド実測。Claude 単独@high $13.1 → ハイブリッド $9.6（−27%）、単独@max $26.7 比 −64%。同一 `adk eval` 3/3 通過
2. **Hand-off モード 0.58×（大規模 0.43×）**: 実 PR 8件リプレイ検証。Claude は一切読まずテスト実行のみで判定。全 16/16 テスト通過
3. **Antigravity for Claude Code Plugin**: 11スラッシュコマンド・bin/ シム・委譲専用サブエージェント（Write/Edit/Bash なし）・SessionStart フック・認証経路診断（`agy-doctor`）・企業向けオプトインガード（`AGY_BLOCK_CONSUMER_OAUTH=1`）
4. **効きどころと限界**: 大規模機能・一括移行・網羅テストで効果大。小規模（<100行）は 1.20× で Claude 直が有利。「判断は Claude、量産は Gemini」の階層化

## オージャスト示唆

- 既存の多AI戦略（§1.18.4「他AIを使うのが既定」）と直接整合。Claude 監督＋Gemini 実装の実測裏付けが得られた
- 018 の制約（GWS 403）には影響しない（ローカル CLI の話）
- Plugin の委譲サブエージェント設計（ツール制限・権限分離）は、自前の codex-do 設計にも応用可能なパターン

## 検証

- 出典: Zenn — Google Cloud Japan / Yuting Lin「Gemini を Claude の「サブエージェント」に」（2026-12-01 更新版）
- 初回実測: 2026年6月（ADK ビルド n=1）
- Hand-off 追検証: 2026年9月（実 PR 8件 × 各2回 = 16回、CI 95%）
- Plugin: v0.32.2（2026-12-01）、Antigravity CLI agy 1.5.20 / Gemini 4 対応

🤖 Generated with [Claude Code](https://claude.com/claude-code)