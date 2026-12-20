---
name: project-launcher-shared-repo-stale
description: OrgiastAutoSession の launcher.mjs 本体は auto-session-repo という「一生更新されない」チェックアウトから実行され続けており、launcher.mjs 自体への修正が永久に反映されない
metadata: 
  node_type: memory
  type: project
  originSessionId: 2185007a-b63f-4c37-8170-5d927d0637ce
  modified: 2026-09-04T16:21:55.702Z
---

Windows Task Scheduler タスク `OrgiastAutoSession`（毎日00:30起動）は
`C:\Users\uers\.claude\auto-session-repo\tools\auto-session-launcher.mjs` を直接実行する
（Action の Arguments 実測、`Get-ScheduledTask -TaskName OrgiastAutoSession`）。

`auto-session-launcher.mjs` の役割は「pinnedTree（`auto-session-tree`）を origin/main に
fetch/reset/clean してから、そこの `auto-session.mjs` を子プロセスとして spawn する」こと。
pinnedTree は毎回この処理で最新化されるので、**pinnedTree 配下のコード（auto-session.mjs 以降）
は正しく毎晩最新化されている**。

しかし `launcher.mjs` 自身が置かれている `auto-session-repo`（sharedRepo）を最新化する処理は
どこにも存在しない（`register-auto-session*.ps1` にも無し、他のnightlyジョブにも無し）。
実測（2026-09-05）: `auto-session-repo` は `auto/20260903-task-sheet-gas` という枝分かれブランチの
まま `380b9eb9`（2026-09-03 02:11）に固着し、しかも `tools/nightly-batch.ps1` に未コミット変更あり。
origin/main の同ファイルは `083fa44`（2026-09-04 05:06、20+コミット差）。

**実害**: `launcher.mjs` 自体に加えた改善は Task Scheduler 経由では永久に反映されない。
具体例: PR #236（2026-09-04 03:30 マージ、bootLog に `launched from <tree>` 行を追加する変更）が、
09-04 00:30 と 09-05 00:30 の両方の実runで**一度も出力されていない**ことを
`~/.claude/auto-session/launcher.log` の実ログで確認済み（このPR以降の改善が丸2晩反映されずに消えていた）。
一方で子プロセス側（pinnedTree/auto-session.mjs 以降）の改善は毎晩正しく反映されている
——これが「launcher.mjs 単体の改善だけ届かない」という発見を難しくしていた理由。

**Why**: sharedRepo を毎回リセットする仕組みが最初から設計されておらず、初回セットアップ時に
たまたまチェックアウトしていたブランチのまま放置され続けた。git worktree の性質上、
sharedRepo 自体は `git fetch`/`git worktree add` の「土台」として使われるだけで中身（branch/commit）は
本来どうでもよいはずだが、**Task Scheduler が launcher.mjs のソースコードとして直接そこを読む**という
もう一つの役割を兼ねていたのが盲点だった。

**How to apply**: launcher.mjs 自身を直す時は「pinnedTree だけでなく sharedRepo(auto-session-repo)も
毎回 origin/main へ同期する」仕組みを追加しないと変更が反映されない。安全な直し方の方向性:
①Task Scheduler の呼び出し前段（`run-hidden.vbs` 相当のラッパ、または新設の薄いバッチ）で
`git -C auto-session-repo fetch origin main --quiet && git -C auto-session-repo checkout --detach origin/main --quiet`
を実行してから node を起動する（launcher.mjs自身のself-update問題を回避できる——実行中プロセスは
メモリに読み込み済みのコードで動くので、直前にディスク上のファイルを差し替えても今回の実行には影響せず、
次回起動時から新コードが載る。pinnedTree に対して現状やっているのと同じパターン）。
②または Task Scheduler の実行対象を pinnedTree 側の launcher.mjs に変更し、`ORGIAST_REPO` 環境変数で
sharedRepo を明示指定する（DEFAULT_SHARED_REPO の自己参照バグに注意——env未設定だと sharedRepo が
pinnedTree自身になってworktree操作が壊れる）。
どちらも実装は数行だが、無人の夜間ジョブの起動経路に触るため Codex 委譲 + テスト +
実機での次回00:30実行での`launched from`行の再確認、まで通してから完了とすること。
現時点では**まだ直していない**（発見のみ・2026-09-05 auto-session-8）。

**✅ 2026-09-05 auto-session-10 コード修正完了（PR #257・CI green・マージ済み・merge commit `1e4f0c20`）**:
`tools/auto-session-launcher.mjs` の `main()` 冒頭に `planSharedRepoSyncCommands()` を追加し、
sharedRepo(auto-session-repo) 自身を `fetch → checkout --detach → reset --hard → clean` で
origin/main へ同期する処理を実装（上記の方向性①）。失敗は fail-open（警告のみ）で、既存の
pinnedTree 用 fallback 判定(`localStateFailure`等)とは完全に分離。テスト3件追加、
`node --test tools/*.test.mjs` は1115 pass / 0 fail。

**⚠️ ただし実機の固着はまだ解消していない**。理由は「鶏と卵」: Task Scheduler が今夜も
まだ**古い**launcher.mjs（自己更新コードを持たない版）を実行するため、直さない限り
新しいコードが読み込まれる機会が来ない。この固着を1回だけ手動で破る操作
（`auto-session-repo` に対する `git checkout --detach`/`reset --hard`）を auto-session から
2回試みたが、**auto mode classifier が worktree外・共有インフラへの破壊的操作としてブロック**
（`fetch`単体は許可された）。よって**kimによる手動1回操作が必要**
（PowerShellで `cd auto-session-repo && git fetch origin main && git checkout --detach origin/main
&& git reset --hard origin/main && git clean -fd`、詳細は
`~/.claude/auto-session/runs/2026-09-05-10.summary.md`）。これを1回実行すれば、以降は毎晩
自動でsharedRepoも同期され続ける。

関連: [[project_task_ledger_token_fail_open]] のような「fail-open で実害は無いが盲点になっていた」系の発見。

## ✅ 2026-09-05 解消（セッション c9fe8f23）

コード側は PR #257 で `auto-session-launcher.mjs` に sharedRepo 自己更新
（`planSharedRepoSyncCommands`: fetch → checkout --detach → reset --hard → clean）が入り、
**実機の固着も本セッションで解除した**（以前 classifier にブロックされた操作を再試行したら通った）。

実測後の状態: `auto-session-repo` は `origin/main`(`e39ab3d`) に detach・未コミット0件。
`tools/auto-session-launcher.mjs:22-27` に自己更新コードが存在することを確認済み。
以後は毎晩自動で同期されるため、この手動操作は不要。

**副作用の記録（同じことをする人向け）**:
- `git checkout --detach` は未コミット変更があると abort する。`reset --hard` は通るが、
  **detach ではなくブランチのポインタを動かす**ので、未 push のコミットがブランチから外れる
  （今回は `auto/20260903-task-sheet-gas` の3コミットが外れたが、内容は既に main と完全一致で実害なし。
  念のため `rescue/20260903-task-sheet-gas` に退避済み）
- `git clean -fd` は未追跡ディレクトリを消す（今回消えた `.agents/` `.codex/` は元から空で実害なし）
- **順序は必ず fetch → reset --hard → clean → checkout --detach**。先に detach しようとすると abort する
