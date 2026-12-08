---
count: 2
name: feedback-check-grokbot-ledger-before-manual-request
description: Claude Code でできず人の手作業が要る場面は、西さんに手順を頼まず Grok Bot への指示文を作って渡す。西さんの操作は「貼るだけ」
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a8cdeb5a-f4a7-417b-82b7-2893d4b1eca4
  modified: 2026-09-17T12:50:59.505Z
---

Claude Code（MCP/CLI/hook）でできない作業に当たり、従来なら西さん(nishi@)にブラウザ手作業を頼んでいた場面では、
**手順書ではなく Grok Bot への指示文を作って渡す**。西さんが行うのは Cursor の Grok Bot に貼る1操作だけ（2026-09-17 nishi 指示）。

**Why:** nishi@ は Cursor Pro（$20/月・定額）を契約し、永続クラウドPC型の Grok Bot（ブラウザ+FS+ターミナル、24/7）が使える。
API の無いサービスも Bot がログインして操作できるので、人に多段の手順をやらせるより手間もコスパも良い。
「Claude ができない → 人がやる」の二択に「→ Bot がやる」を挟むのが目的。

**How to apply:**
- 手作業依頼を書きそうになったら、まず `~/.claude/grokbot-skills.md`（台帳）を見る。登録済みスキルなら実行指示文、未登録なら実演学習または新規スキルの指示文を出す。
- 指示文は `~/.claude/grokbot-instruction-template.md` の型で書く（目的・URL・変わる値・チェックポイント・停止条件・作業ログへの追記）。
- 戻り経路は Drive スプレッドシート「GrokBot作業ログ」(id 1e5uKTiRHyrz5uTNpOKW30HbX1FN_PGwZagBCXJpwuqk、作業ファイル直下)。Bot に1行追記させ、Claude は Drive MCP で読む。西さんに結果を貼り直させない。
- 台帳に無く Bot 化もできない作業（OAuth 初回同意・支払い・物理操作・Bot ブラウザへの本人ログイン）だけ §1.5.1 のフル手順で人に頼む。
- 禁止: Bot に実装をやらせる（実装は Codex）。認証情報を Bot に渡す判断を Claude が勝手に進める。
- 関連: [[feedback-self-check-before-asking-user]] [[feedback-one-shot-user-instructions]] [[feedback-handoff-executable-by-recipient]]
- 実働確認 2026-09-17: Grok Bot は Windows 単独アプリ（cursor.com/agents 左下「Try Grok Bot」で起動）。Bot ブラウザは nishi@ で Google サインイン済み。接続テストで Bot が作業ログに追記し、Claude が Drive MCP CSV 書き出しで同じ行を確認。戻り経路は実働。
- 注意: ONBOARDING.md §1.18.2（Grok Bot 節）は 2026-09-17 時点で正本 main・全ブランチに存在しない。管理者 側で追記されたら rules-sync で取り込む。

## 索引の要約
- 西さんは貼るだけ。台帳 ~/.claude/grokbot-skills.md、型 grokbot-instruction-template.md、戻りは Drive「GrokBot作業ログ」。§1.18.2 は正本に未存在
