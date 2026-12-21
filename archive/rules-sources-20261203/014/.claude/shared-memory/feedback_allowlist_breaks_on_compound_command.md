---
status: PROMOTE
count: 3
name: feedback_allowlist_breaks_on_compound_command
description: "allow ルールの形の罠2つ: `cd X && cmd` は前方一致から外れて止まる / コマンド途中の `*` はオプション注入を無確認で通す"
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
管理者 に PowerShell へコマンドを貼らせてしまった（実際には最初から許可されていた＝不要な手作業を発生させた・§1.1 違反）。
管理者 の環境では 167 件の allow が既にあるので、**ブロックされたら真っ先に allow の中身を見る**。

**How to apply**:
1. classifier に止められたら、まず `settings.json` の allow を確認する（`clasp|vercel|gh` 等で grep）。
2. 許可があるのに落ちたなら、**複合コマンドを解体して単体で実行する**。
3. cwd が必要なら `cd` で繋がず、ツール側のフラグを使う（clasp なら `-P <dir>`、git なら `-C <dir>`、npm なら `--prefix`）。
   Bash ツールの cwd は呼び出し間で保持されないので `cd` だけ先に実行する回避策は効かない。
4. それでも駄目なときだけ user に依頼する。

関連: [[feedback_minimize_user_work_absolute]] [[feedback_verify_before_manual_request]]

---

## もう一つの罠: コマンド途中の `*` は「オプション注入」を無確認で通す

allow ルールの `*` が**コマンドの途中**にあると、その位置に差し込まれた**任意のオプションも承認される**。
Claude Code は起動時に黄色い警告でこれを指摘する:
`Permission allow rule (...): Bash(...) has a wildcard before the rest of the command, so it also matches any options inserted at that position and approves them without a prompt.`

**Why**: 2026-08-28、`Bash(cp ~/…/memory/*.md /…/scratchpad/memtest/)` が警告対象になっていた。
一回きりのテストで「常に許可」を押した残骸で、`*.md` の `*` に `--no-preserve=mode` 等を混ぜられる形だった。
**単発作業で押した「常に許可」は消えずに溜まる**（このPCで allow 168件、うちスクラッチパッド由来の死にルールが多数）。

**How to apply**:
1. 「常に許可」は**末尾だけがワイルドカードになる形**で押す（`Bash(gh pr view:*)` は可、コマンド途中の `*` は避ける）。
2. 起動時にこの警告が出たら、該当ルールを `settings.json` から**消す**（残す必要がまず無い一回限りの許可）。
   消す前に `cp settings.json settings.json.bak-YYYYMMDD`、消した後に JSON パースで検証する。
3. スクラッチパッドの絶対パス（`AppData/Local/Temp/claude/<sessionId>/scratchpad/...`）を含む allow は
   **セッションが終われば永久に死にルール**。掃除してよい。

## フォルダ信頼ダイアログは別物（Claude が押してはいけない）
`Quick safety check: Is this a project you created or one you trust?` と
`This folder pre-approves N tool permissions in .claude/settings.local.json` は**セキュリティの同意ゲート**。
Claude は中身（どの MCP か・どのドメインか）を**全部読んで正体を説明する**ところまでやり、
Enter は user に押させる。詳細: [[feedback_no_coercive_distribution_design]]

## 索引の要約
- 複合を解体し `-P/-C/--prefix` で cwd を渡す / 途中の `*` は消す・末尾だけ許す
