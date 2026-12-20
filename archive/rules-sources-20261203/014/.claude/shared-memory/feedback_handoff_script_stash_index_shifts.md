---
name: feedback-handoff-script-stash-index-shifts
description: "kimへ渡すワンクリック用スクリプトに stash@{N} 等の番号をハードコードすると、他セッションが stash を積んだ時点で番号がずれ、押すと別セッションのWIPを消す。メッセージ等の一意な内容から解決する"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a07c9af1-e02b-47e8-9ac2-408e22b64ac5
  modified: 2026-09-12T17:59:31.278Z
---

# 手渡しスクリプトに `stash@{N}` を固定で書かない（番号は必ずずれる）

**事象（2026-09-13 発見・未実行なので実害なし）**: `~/orgiast-claude-rules` の古い stash
`rescue-20260906`（b6b715ba）を kim の1クリックで消すため、デスクトップに
`drop-stash-rescue-20260906.cmd` を置いていた（中身は `git stash drop "stash@{0}"` 固定）。
ところが**他セッションが stash を1つ積んだ**ため rescue は **stash@{1}** へずれ、
当時の `stash@{0}` は `WIP on fix/restore-negative-claim-gate`（=別セッションの未コミット作業）になっていた。
**旧スクリプトをそのまま押していたら、無関係な別セッションのWIPを消していた。**

**Why**: 共有ワークツリーでは stash のインデックスは自分以外の操作で動く。
「作った時点で正しかった番号」は数日後の実行時点で正しい保証が無い。
`git stash drop` は不可逆（reflog 依存で、放置すると gc で消える）なので、番号が1つずれるだけで
データ損失になる。しかも**手渡し後は誰も中身を見直さない**（kim はスクリプトを実行するだけ）ため、ずれに気付けない。

**How to apply:**
- 手渡しスクリプトでは**インデックス番号を書かない**。一意な内容（stash メッセージ・sha・ブランチ名）から解決する。
  batch なら `for /f "tokens=1 delims=:" %%a in ('git -C "%REPO%" stash list ^| findstr /c:"<needle>"') do set "TARGET=%%a"`。
- **「見つからなければ何もせず正常終了」**を必ず入れる（既に完了している場合の二重実行を防ぐ）。
- 対象の sha と復元手順を画面に出す（`git stash apply <sha>`）。
- 修正したら**推論で終わらせず、同型の解決ロジックを実際に cmd.exe で走らせて解決結果を確認する**。
  batch は `%%` エスケープ・`^|`・BOM 有無で静かに壊れるので、実行して確かめる価値がある。
- 手渡しスクリプトを置いたら、**次回セッションで「対象がまだ存在するか」を必ず実測**する。
  今回は TODO が ✅ になっていたが完了条件（`git stash list` から消えている）は満たされておらず、
  そのままなら kim は永久にクリックしなかった。**✅ は宣言ではなく実測で付ける**。

関連: [[feedback_handoff_must_be_one_click]] [[feedback_concurrent_sessions_share_worktree]]
[[feedback_credentials_never_reask_universal]] [[feedback_execute_verify_before_done]]
