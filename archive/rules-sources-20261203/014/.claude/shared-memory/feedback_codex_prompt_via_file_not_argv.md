---
name: feedback-codex-prompt-via-file-not-argv
description: Codexへの指示はargvでなくファイルで渡す。argvだとシェルがバッククォートを実行して仕様が消え、TTY付き起動はstdin待ちで無限hangする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 7e8c473c-04db-4661-9739-3af0eafa16c1
  modified: 2026-08-27T05:19:19.441Z
---

# Codex への指示は必ず `--prompt-file` で渡す。argv と TTY が委譲を静かに殺す

> **2026-08-27 に全アカウント共通ルール化済み**。ONBOARDING §1.17 と
> rules-extracted/token-model-cost-routing.md に収録（PR#79 → 66eec0f、全PCへ onboarding-sync で自動配布）。
> PreToolUse `pretooluse-codex-invocation` が機械的に警告し、hook-selfcheck が欠落を自己修復する。
> 他アカウント向けに Drive ハブ knowledge-inbox へも投稿済み。以下は kim 環境の控え。

2026-08-26、Codex への委譲が **丸1日(1-00:57) hang** し、翌日まで気付けなかった。
同型の hang が他に2本(1日 / 19時間)過去セッションから生き残っていた＝**前から起きていたのに
誰も気付いていなかった**。死因は Codex 側ではなく**呼び出し方**で、2つ同時に起きていた。

## 死因1: argv で渡すとシェルがプロンプトを実行する

`wsl ... -- bash -lc 'codex exec "$(cat prompt.md)"'` の形で渡したところ、プロンプト中の
バッククォート（`` `scripts/xxx.mjs` `` `` `booth_customer_aliases` `` `` `--spreadsheet-id <id>` ``）が
**コマンド置換として実行**された。Codex に実際に届いたのは:

- 「新規ファイル　を1つだけ作成する」＝**作るべきファイル名が消えている**
- 参照用に名前を書いただけの既存スクリプトが**起動**し、その出力
  `◇ injected env (30) from .env.local` がプロンプト本文に混入
- ログには `bash: command substitution: syntax error` / `bash: line 1: booth_customer_aliases: command not found` が並ぶ

`"$(cat f)"` は理屈上は再展開されないが、`wsl` → `bash -lc` と層が重なると**実際に展開された**。
理屈で安全と判断せず、**シェルを1層も通さない経路**にすること。

## 死因2: TTY 付きで起動すると stdin 待ちで永久に眠る

`ps` の `stat` が **`Ssl+`**（`+` = TTY のフォアグラウンド）。Codex は
`Reading additional input from stdin...` を出したまま入力を待ち続ける。誰も打たないので永遠に終わらない。

## How to apply

- **`node ~/orgiast-claude-rules/tools/codex-do.mjs --prompt-file <file> --cwd <path>` を既定の経路にする**
  （2026-08-27 に `--prompt-file` / `--timeout` を追加してマージ済み。argv 経由の指示は使わない）。
  この wrapper は指示を stdin で渡して**必ず閉じ**、stdio を全て pipe にして TTY を渡さない
- 直に叩くなら `wsl -d Ubuntu --cd "<path>" -- timeout 1800 codex exec -s workspace-write - < prompt.md`。
  **`bash -lc` を挟まない／リダイレクトで EOF を渡す**の2点が要
- **`--timeout` を必ず付ける（既定1800秒）**。無限に待って気付かないより、切って原因を見に行くほうが安い
- **`| tail -N` でパイプしない**。バッファされて完了まで1行も見えず、hang と実行中の区別がつかない。
  背景実行してログファイルを直接読む
- 委譲が返ってこない時は、まず `wsl -d Ubuntu -- bash -lc "ps -eo pid,etime,stat,args | grep '[c]odex'"` で
  `etime` と `stat` を見る。`+` が付いていて `etime` が長ければ TTY 待ちの hang。古いものは kill してよい
- 生成物は必ずレビューする。今回も Codex は指示した「必須ヘッダから外す」をやらず、
  `REQUIRED_HEADERS` に残したままフォールバックを書いて**死にコード**にしていた
  （[[feedback-codex-reviews-out-of-scope-changes]] と同型）

関連: [[feedback-delegation-paths-fail-silently]] [[feedback-codex-windows-sandbox-bug-use-wsl]]
[[feedback-inline-shell-edits-mangle-regex-escapes]]

## 索引の要約
- argvはバッククォート実行で仕様消失、TTYはstdin待ちでhang。`codex-do.mjs --prompt-file`

## 再発 2026-09-07（Codex 以外でも同型）
next-session.md への引き継ぎを bash heredoc + node -e で書いたら、本文中のバッククォート区切りをシェルがコマンド置換として実行し、パス・ファイル名が欠落して stderr に "command not found" が並んだ（書き込み自体は成功するので気づきにくい）。
対策: 長文（引き継ぎ・プロンプト・memory）は Write ツールでファイルに書き、シェルは「そのファイルを読む」処理だけに限定する。文中にバッククォートがある時点で heredoc は使わない。
