---
name: feedback-codex-for-coding
description: 新規コード実装は Codex CLI で。Claude Code は指揮官（設計・レビュー・commit）
metadata:
  type: feedback
---

新規のコード実装タスクは **Codex CLI** を Claude Code の Bash tool から呼び出して実装する。Claude Code は「指揮官」役に徹する:

- 全体設計・タスク分解・要件整理
- コードレビュー・diff 判定・受け入れ/差し戻し
- commit/PR/デプロイのオーケストレーション

**Why:** 2026-06-06 kim 指示。Codex は並列コード生成が得意で、大量実装・A/B 比較・OpenAI 系推論モデル特性が必要なタスクに向く。Claude Code のオーケストレーション能力（MCP・hook・memory・徹底自動化ルール群）と組み合わせるのが最適。ただし verify は Claude Code 側の責務。

**Codex に渡す情報:** 明確なタスク指示 / 参照ファイルパス / 既存コード抜粋 / ONBOARDING の関連セクション（Codex は CLAUDE.md を自動読み込みしない）。

**適用外（Claude Code が自分で書いてよい）:**
- ごく短い編集（数行修正、typo、リネーム、import 追加）
- Codex 呼び出しのオーバーヘッドが本体作業より重いとき
- 設計試行錯誤中で毎回コード書き直すフェーズ
- 既存 Claude Code スキル（`/gas-project-setup` 等）がカバーしている定型作業

**呼び出し:** Bash tool から `codex exec` 相当を prompt/cwd/参照ファイル明示で叩き、出力を Claude Code が Read → 差分レビュー → 必要なら再 prompt。CLI 未インストールなら [[feedback-max-automation-minimum-handoff]] に従い自分で `winget install` 等で導入。

**反映先:** ONBOARDING.md §1.17（commit on main、raw URL で配信中）。関連: [[feedback-no-fable5-subagent]] / [[feedback-token-efficiency]] / [[feedback-verify-before-manual-request]] / [[feedback-max-automation-minimum-handoff]]

## 索引の要約
- ONBOARDING §1.17
