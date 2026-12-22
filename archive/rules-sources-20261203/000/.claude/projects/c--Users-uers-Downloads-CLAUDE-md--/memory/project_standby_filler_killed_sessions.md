---
name: standby-filler-killed-sessions
description: 2026-11-13 13:11 の RC 一斉切断の真因 = 自作拡張 orgiast.next-session の待機タブ補充が claude-vscode.editor.open / newConversation を実行し、Claude タブが 19→4→0 になって作業中15本が host_exit。補充は externalUri のみ＋タブ減少で停止に修正（0.4.2）
metadata:
  node_type: memory
  type: project
  originSessionId: 223191c9-4324-4013-b7fe-707181febe3f
  modified: 2026-11-13T07:13:26.619Z
---

2026-11-13 13:11:16 JST、`Orgiast Next Session` 出力ログに `mobile open method=editorOpen before=19 after=4 ok=false` → `newConversation before=4 after=0` → `externalUri ok=true`。同時刻 13:11:22-24 にリモート側で作業中セッション15本が `host_exit`。13:19 には待機タブ間引きが waiting 18→2 を一気に閉じた。

**Why:** kim「スマホセッションがまたほとんど切れてる」（同日2回目。1回目は [[rc-reopen-blocked-by-desktop-app-count]]）。Codex が 12:57 に未レビューの 0.4.0 を実機 VS Code へ code --install-extension していた（実機インストールは監督のレビュー後だけにする）。

**How to apply:**
- RC 全断の調査は「いつ切れたか」をリモート API の events（`/v1/code/sessions/<id>/events` の system/host_exit の created_at）で取り、同時刻の `%APPDATA%/Code/logs/<起動>/window1/exthost/output_logging_*/N-Orgiast Next Session.log` を見る。Claude VSCode.log は約260KBで先頭が消えるので当てにしない。
- 待機タブ補充・間引きは「自分で開いたタブだけ閉じる」「externalUri だけで開く」「タブが減ったら停止」が不変条件。
- Codex 指示書には「実機 VS Code への拡張インストール禁止」を必ず書く。

**着地**: PR #1995（9e92781b, 2026-11-13 16:10）で main 取り込み、0.4.2 を実機導入（拡張の更新は exthost 再起動まで有効にならない。稼働中は旧版のまま＝`vscode://orgiast.next-session/reopen` も未反応だった）。未着地: 作業ツリー reopen-guard（死んだタブを閉じて開き直す）。

関連: [[rc-reopen-blocked-by-desktop-app-count]] [[mobile-sessions-vscode-tabs]]
