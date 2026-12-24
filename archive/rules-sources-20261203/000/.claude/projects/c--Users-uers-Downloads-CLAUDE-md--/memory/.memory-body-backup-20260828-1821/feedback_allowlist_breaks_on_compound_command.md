---
name: feedback_allowlist_breaks_on_compound_command
description: "許可済みコマンドでも `cd X && cmd` と繋ぐと前方一致から外れて classifier に止められる"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 0a634c0b-c94d-459d-aa99-fce4078eab5a
  modified: 2026-08-28T09:16:50.418Z
---

`~/.claude/settings.json` の permissions.allow は **コマンド文字列の先頭からの前方一致**。
`Bash(clasp deploy*)` が許可済みでも、`cd "…" && clasp deploy …` と書くと先頭が `cd` になり
**許可に当たらず auto mode の classifier がブロックする**。PowerShell ツールに逃がしても同じく落ちる。

**Why**: 2026-08-28、ブース制作アプリの WebApp 再デプロイで発生。「権限が無い」と誤診し、
kim に PowerShell へコマンドを貼らせてしまった（実際には最初から許可されていた＝不要な手作業を発生させた・§1.1 違反）。
kim の環境では 167 件の allow が既にあるので、**ブロックされたら真っ先に allow の中身を見る**。

**How to apply**:
1. classifier に止められたら、まず `settings.json` の allow を確認する（`clasp|vercel|gh` 等で grep）。
2. 許可があるのに落ちたなら、**複合コマンドを解体して単体で実行する**。
3. cwd が必要なら `cd` で繋がず、ツール側のフラグを使う（clasp なら `-P <dir>`、git なら `-C <dir>`、npm なら `--prefix`）。
   Bash ツールの cwd は呼び出し間で保持されないので `cd` だけ先に実行する回避策は効かない。
4. それでも駄目なときだけ user に依頼する。

関連: [[feedback_minimize_user_work_absolute]] [[feedback_verify_before_manual_request]]
