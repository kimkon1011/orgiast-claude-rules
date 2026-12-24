---
name: platform-wsl-cd-msys-path-conversion
description: "Git Bash から `wsl --cd /mnt/c/...` を呼ぶと MSYS が /mnt/c を Windows パスに書き換え WSL が ERROR_PATH_NOT_FOUND (exit 127) になる。MSYS_NO_PATHCONV=1 か Windows パスを渡す"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d3eaac17-92a9-4945-99ff-2d5fe4ead884
  modified: 2026-09-08T15:47:16.298Z
---

# Git Bash → `wsl --cd <linux path>` は MSYS のパス変換で壊れる

2026-09-09 実測: Bash tool から `wsl -d Ubuntu --cd "/mnt/c/Users/.../wt" -- bash -c "codex exec ..."` を実行すると
`Wsl/ERROR_PATH_NOT_FOUND`、終了コード 127（UTF-16 の文字化けメッセージ）。codex 自体は起動していない。

**Why:** Git Bash(MSYS2) は `/` で始まる引数を Windows パス（`C:/Program Files/Git/mnt/c/...`）へ自動変換する。
`--cd` の値だけが先頭 `/` なので、それだけが壊れる。`bash -c "..."` の中の `< /mnt/c/...` リダイレクトは
WSL 側の bash が解釈するので無事。

**How to apply:**
- Bash tool から wsl を呼ぶときは `MSYS_NO_PATHCONV=1 wsl -d Ubuntu --cd "/mnt/c/..." -- ...` にする。
  または `--cd "C:\Users\..."`（Windows パスは wsl 側で /mnt/c へ解決される）。
- 127 が返って出力が UTF-16 で化けていたら「WSL 起動前に落ちた」印。codex の hang とは別物。
- 関連: [[feedback-codex-prompt-via-file-not-argv]] [[feedback-codex-exec-hangs-on-stdin]]
