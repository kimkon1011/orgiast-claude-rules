---
name: rc-offline-after-nightly-reload
description: "2026-09-11 全 Remote Control が offline になった真因: 夜間 VSCode 再起動直後に PC がスリープし、復元タブの claude spawn が 60 秒タイムアウト→RC 未接続のまま放置。設定/ポリシー/認証は無関係"
metadata: 
  node_type: memory
  type: project
  originSessionId: 5cd37e9d-b5df-442d-bc7d-30dc449f1dbe
  modified: 2026-09-10T23:43:56.147Z
---

2026-09-11 朝、kim のスマホ（claude.ai/code）で PC の全セッションが offline に見えた件の確定原因と切り分け手順。

**原因（拡張ログ `Claude VSCode.log` で確定）**
1. `tools/nightly-reload-vscode.ps1` が 05:29 に全 VSCode 窓を再起動（[[mobile-sessions-vscode-tabs]] の夜間 reload が 9/10 の改修後**初めて実際に発火**した夜）。旧セッション約 35 件のプロセスは終了 → RC 一覧では offline（これは想定内）。
2. 復元タブが 05:31 に claude を spawn し始めた直後 **05:32 に PC がスリープ**（ログ `[likely sleep/wake]`）。4 件とも `Subprocess initialization did not complete within 60000ms` で失敗し、08:04 に kim が PC を起こすまで拡張は沈黙。失敗タブは RC を張れないままエラー表示で残る。
3. 「スマホ用セッション1..3」もラベルだけ残って死んでおり、補充ロジックは「既存」と数えて作り直さない。
4. 08:05 以降に新規に開いたタブは正常（`[bridge:sdk] State change: connected → ready`）。RC 基盤・組織トグル・`remoteControlAtStartup`・ログインは全部正常だった。

**切り分け手順（次に同じ症状が出たとき、この順で 5 分以内に判定できる）**
- `claude rc --help` が usage を出す → 組織ポリシー OK。`claude auth status` で loggedIn。
- `ListAgents` で RC 行が offline だらけ＋今の interactive セッションが少ない → プロセスが死んでいるだけ。
- `~/.claude/nightly-reload-vscode.log` に当日 `RELOADED` があれば再起動が引き金。
- `%APPDATA%\Code\logs\<最新>\window*\exthost\output_logging_*\*Claude VSCode.log` で `Error spawning Claude` と `[likely sleep/wake]` を grep。**この 2 つが並べばスリープ起因**。
- `claude remote-control` を非対話で叩くと `Enable Remote Control? (y/n)` で止まるので、ブリッジの疎通テストには使えない。Temp ディレクトリは workspace 未 trust で即死する。

**対策（2026-09-11 設計。初回 Codex 委譲は branch 切替指示と未コミット作業ツリーの衝突で empty_diff → 範囲を絞り再委譲で成功）**: 再起動スクリプトに SetThreadExecutionState でスリープ抑止＋`claude agents --json` の interactive 件数で復帰確認、拡張 0.3.3 に「タブ数 > 生存セッション数なら死んだタブを閉じて作り直す `recreate`」＋ activate/フォーカス復帰時の自動チェック、スリープ復帰/ロック解除トリガーの Task Scheduler 登録スクリプト。

関連: [[project-claude-remote-control]] / [[feedback-mobile-sessions-are-vscode-tabs]] / [[external-state-needs-direct-check]]

**実装済み（2026-09-11 15:58）**: `tools/nightly-reload-vscode.ps1` にスリープ抑止＋復帰確認＋1回再実行を追加（commit 240fe5c、sync-main 作業ツリー＝Task Scheduler が実行する実体。push は未）。テスト 7 グループ PASS、DryRun 実行 OK。タスク ClaudeNightlyReloadVSCode の WakeToRun を True に変更。kim の指示「夜間でいいよ」= 旧セッション約35件は 2026-09-12 04:40 の夜間再起動で resume＋RC 再接続させる。翌朝ログで `RESUMED:` を確認すること。拡張側 recreate と復帰トリガーは next-session.md に残タスク。

**追記（2026-09-18）**: 9/11 の commit 240fe5c は push 前に作業ツリーが main へ同期し直されて消失（[[feedback_commit_and_push_immediately_shared_worktree]] と同型）。9/13〜9/18 の夜間再起動はスリープ対策なしで走った。9/18 に origin/main 起点の worktree で cherry-pick→競合解消（Codex）→PR #453 を squash マージ（2066c08）。今後は main から配布される。旧セッションは依然 offline、現行タブは 19:53 に RC connected。

**追記（2026-09-20）**: PR #453 の `0x80000041` は Windows PowerShell 5.1（Task Scheduler の実行環境）で Int32 に折り返され負数→ `SetThreadExecutionState(uint)` の引数変換で例外、9/19・9/20 は再起動そのものが未実行。pwsh 7 のテストでは再現しない。PR #485 で `[uint32]2147483713` に変更＋抑止失敗は WARN で続行＋5.1 実プロセステスト追加、squash マージ済み。live ツリー C:\Usersrs\orgiast-main は OrgiastSyncMainTree（毎時05分）で main に追従する。**PS スクリプトのテストは powershell.exe と pwsh の両方で回す**こと。

**追記（2026-09-20）**: PR #453 の `0x80000041` は Windows PowerShell 5.1（Task Scheduler の実行環境）で Int32 に折り返され負数→ `SetThreadExecutionState(uint)` の引数変換で例外、9/19・9/20 は再起動そのものが未実行。pwsh 7 のテストでは再現しない。PR #485 で `[uint32]2147483713` に変更＋抑止失敗は WARN で続行＋5.1 実プロセステスト追加、squash マージ済み。live ツリー `C:\Users\uers\orgiast-main` は OrgiastSyncMainTree（毎時05分）で main に追従する。**PS スクリプトのテストは powershell.exe と pwsh の両方で回す**こと。
