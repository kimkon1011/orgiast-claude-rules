---
name: feedback-rc-reopen-use-start-cwd
description: 切断セッションを VSCode で開き直すときは「会話を作った最初の cwd」の窓で open?session= を送る。最後の cwd（途中で移った worktree）で開くと空の新規会話が量産される（2026-11-07 実測）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8a45d00f-8166-464b-9663-3f88bac0a2be
  modified: 2026-11-08T18:25:43.637Z
---

2026-11-07、夜間 VSCode 再起動（05:20、PR #1605 マージ前の旧版）で全セッションの RC が offline になり、`tools/reopen-lost-sessions.mjs` で7件を戻した。そのうち「ベンツの車検」だけは、開き直すたびに worktree `mail-approval-gate-fix` に空の会話が増えた（4件）。

**Why:** transcript は開始 cwd（CLAUDE.md配布）の projects ディレクトリにあるのに、ツールは transcript の**最後の** cwd 行（途中で移った worktree）で窓を開いた。拡張はそのワークスペースで会話を見つけられず、新規会話を作る。

**How to apply:**
- 開き直しは開始 cwd の窓で `code --open-url vscode://anthropic.claude-code/open?session=<id>` を送る。ツールの修正指示は `localIndex()` の cwd を最初の cwd 行にすること（委譲済み）。
- 復帰の判定は `claude agents --json` の interactive に元の sessionId があるかで行う。名前やタブの数では判定しない。
- 切断の原因の切り分け: `~/.claude/nightly-reload-vscode.log` の `RELOADED` → `RESUME-FAIL: interactive 0 件` が並べば、夜間再起動が原因。
- 夜間でもログオンでもない切断（手動での VSCode 再起動、自動更新、タブを閉じた等）は、15分監視タスク `OrgiastReopenLostSessionsWatch` で拾う（2026-11-07 実装を委譲）。

- 2026-11-07 結果: PR #1670（--watch、15分タスク `OrgiastReopenLostSessionsWatch`、開始 cwd 修正）と #1671 を着地した。このPCでは 09:15 から 15 分ごとに実行し、LastTaskResult は 0。
- **タスク登録スクリプトの罠（PR #1673）**: 登録前のオブジェクト（UserId=SID）と登録済みのタスク（`DESKTOP-xxx\user` や `user`）を定義文字列で比べると、永久に一致しない。そのため「再登録→読み戻しが不一致→throw」になり、setup --converge が全PCで NG になっていた（#1605 以来）。UserId は正規化して比べる。register 系スクリプトは「2回続けて実行して2回目が changed:false」まで実機で確かめる。

- **2026-11-08〜09 の追加の罠（15分監視が実際には動いていなかった）**:
  ①切断の多くは host_exit を残さない → 状態ベース判定（未クローズ・会話あり・サーバー未接続・72h以内・プロセス無し）を入れた（#1725）。
  ②状態ベースに `updated_at >= watermark` の絞り込みが先にかかり、長く更新されていない切断を見落としていた（#1727）。
  ③タスクスケジューラ経由では `claude agents --json` が ETIMEDOUT になる（手動なら2〜3秒）→ `~/.claude/sessions/<pid>.json`＋`process.kill(pid,0)` で代替判定する（#1729）。
  ④同じくタスク経由では PowerShell の spawnSync（Get-CimInstance）が timeout 後も戻らず、CPU 0・子プロセス無しのまま固まる → os.cpus() で測る（#1760）。段階記録 `reopen-lost-sessions-progress.json` と20分の強制終了（#1731）で場所を特定した。
  **教訓: 無人タスクから同期 spawn を使わない。実行ログの「エラー無し」ではなく「reopened>0 かつ verified」で効果を判定する。**

関連: [[feedback-rc-offline-rows-are-stale]] [[remote-sessions-archived-on-host-exit]] [[rc-offline-after-nightly-reload]]
