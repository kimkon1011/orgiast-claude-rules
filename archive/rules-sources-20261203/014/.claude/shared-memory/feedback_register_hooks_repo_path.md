---
name: feedback-register-hooks-repo-path
description: register-hooks.mjs の既定 repo は ~/orgiast-claude-rules(= Downloads の開発ツリーへのジャンクション、ブランチ sync-main で main より数十コミット古い)。main の新 hook を登録するには ORGIAST_REPO=C:\Users\uers\orgiast-main を渡す
metadata:
  type: feedback
---

**`node tools/register-hooks.mjs --hooks-only` は `ORGIAST_REPO || ~/orgiast-claude-rules` からスクリプトの存在を確認し、無ければ黙って「既に登録済み(変更なし)」と出す。**
`C:\Users\uers\orgiast-claude-rules` は `Downloads\orgiast-claude-rules` と同じ開発ツリー(ブランチ `sync-main`、2026-09-10 時点で main より 61 コミット古い、未コミット変更あり)。
main へマージした新 hook はそこに無いので登録がスキップされる。

**Why:** 2026-09-10、PR #342 の `pretooluse-lane-guard.mjs` をマージ後に register-hooks を叩いても settings.json に入らず、原因が「別ツリーを見ていた」だった。「1 件追加」と出た回も差分ゼロで、メッセージが信用できない。

**How to apply:**
- 新 hook の登録は `ORGIAST_REPO="C:\Users\uers\orgiast-main" node C:\Users\uers\orgiast-main\tools\register-hooks.mjs --hooks-only`(orgiast-main は OrgiastSyncMainTree が毎時 main へ同期。手動は `~/.claude/tools/sync-orgiast-main.ps1`)。
- 登録後は必ず settings.json を node で読んで対象コマンドの有無を確認する(メッセージだけで完了判定しない)。
- 既存 hook は orgiast-main 系と orgiast-claude-rules(古い dev ツリー)系が混在している。後者から動く hook は古いコードを実行している可能性がある(未整理)。
