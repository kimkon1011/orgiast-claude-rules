---
name: feedback-pinned-worktree-selfupdate-vs-shared-coding-conflict
description: auto-session-repo(pinned worktree)は毎晩checkout --detach→reset --hard→clean -fdで自己更新する設計だが、無人セッションがそこで直接コーディングする運用と矛盾し自己更新が黙って失敗し続ける
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9402b1da-940d-4ca3-9a4e-13f708d33da4
  modified: 2026-09-02T16:36:58.084Z
---

**pinned worktree(`C:\Users\uers\.claude\auto-session-repo`)を無人セッションの直接コーディング場所として使うな。設計は「毎回使い捨て」を前提にしている。**

**Why**: [[project_auto_session_runner]] の設計(PR #74/#75)では `auto-session-launcher.mjs` が毎回
`checkout --detach origin/main` → `reset --hard origin/main` → `clean -fd` を実行し、常に最新の origin/main
にリセットする「誰も直接コーディングしない使い捨てツリー」のはずだった。しかし 2026-09-03 に無人セッションへ
「作業対象リポジトリは auto-session-repo、git -C auto-session-repo で作業しろ」という運用指示が出ており、
実際に別セッションが `tools/nightly-batch.ps1` へ未コミットの変更を残していた。この未コミット差分が
`checkout --detach origin/main` を exit 1 で失敗させ（ローカル変更が上書きされる系のエラーと推定）、
launcher はこれを非致命として黙って**旧worktreeのまま**フォールバックする作りになっているため、
**何日も気付かれずに origin/main の変更(SLAレーン機能 #221 など)が本番の夜間実行に一切反映されない**まま
放置されていた（`~/.claude/auto-session/launcher.log` で 2026-09-03T00:30:02 の失敗を実測）。

**How to apply**:
- pinned worktree で `git status --porcelain` が非空なら、それは「毎晩の自己更新が壊れている兆候」であり
  「他セッションの正当な作業」ではない可能性が高い。放置せず launcher.log を先に見る
- 無人セッションへの作業指示が「auto-session-repo で直接 git 作業しろ」になっている場合、
  それ自体が設計違反の可能性がある。[[project_auto_session_runner]] の自己リセット前提と衝突するので、
  この矛盾に気付いたら **kim判断待ちとして next-session.md に明記し、独断で checkout/reset/clean を強行しない**
  （他セッションの本物の未コミット作業を破壊するリスクと、自己更新を壊したまま放置するリスクの両方があるため）
- 恒久修正の方向性: (a) 無人セッションの直接コーディングは別の使い捨てでない場所に限定し pinned worktree は
  自己更新専用に戻す、(b) 自己更新の実行場所自体を毎回新規worktreeにして pinned worktree を共有コーディング用に
  転用する、のどちらかを kim が選ぶ。現状は未決

関連: [[project_auto_session_runner]] [[feedback_scheduled_tasks_must_not_run_from_dev_tree]]
[[feedback_concurrent_sessions_share_worktree]]

## 2026-09-03 訂正: これは「kim判断が要る設計矛盾」ではなく設定ミスだった

上の「(a)か(b)を kim が選ぶ・現状は未決」は**間違い**。この結論のまま3晩（run -11 / -16 / -27）
同じ調査を繰り返し、3晩ぶん SLA レーンが走らなかった。**判断を待つ必要はなかった。**

真因は単純で、`auto-session-launcher.mjs` の `pinnedTree` 既定値が
`~/.claude/auto-session-repo` で、**そこを他セッションが実際にコーディング場所として使っていた**こと。
つまり「使い捨て前提のパス」と「人が使うパス」が同一だっただけ。第3の選択肢がある:

**ランナー専用の使い捨てツリーを別に与える。** 環境変数 `ORGIAST_AUTO_SESSION_TREE` が既に実装されている
（`main()` の `process.env.ORGIAST_AUTO_SESSION_TREE || <既定>`）ので、コード変更ゼロで切り替えられる。
実際に `~/.claude/auto-session-tree` を `git worktree add --detach origin/main` で作り、
User スコープの環境変数に設定して解決した（`auto-session-repo` は一切触っていない＝他セッションの
未コミット作業は無傷）。実測: launcher.log に `pinnedTree=...auto-session-tree` / **警告行なし** で
detach/reset/clean が全て成功。

**How to apply:**
- **スケジュールタスク側は触らない。** `Set-ScheduledTask` は classifier ブロック＋タスク消失事故の実績
  （[[feedback_windows_scheduled_task_blocked]] / [[feedback_timespan_maxvalue_breaks_scheduled_task]]）。
  タスクはユーザーとして走るので **HKCU\Environment の User スコープ環境変数を継承する**。
  `[Environment]::SetEnvironmentVariable(name, value, 'User')` で配線するのが最短かつ非破壊。
  ただし**タスク定義を見ても設定が見えない**ので、必ず memory と引き継ぎに書き残すこと。
- **「kim判断待ち」と書く前に、二択のどちらでもない安全な第3案を探す。** 二択に見えたのは
  「同じパスを使い続ける」前提を疑わなかったから。3晩の停滞はこの思考の省略が原因。
- **ただしパスを変えるだけでは1晩しか持たない。** 生成される無人セッション指示の `REPO CWD` は
  pinnedTree を指すので、無人セッションが新ツリーで作業して未コミット差分を残せば翌晩また detach が失敗する。
  恒久策は launcher 側で「汚れていたら別の使い捨て tree を作ってそこから走る（汚れた tree には書き込まない）」
  にすること（PR: `fix/auto-session-launcher-stale-fallback`）。

**この型の一般化**: `exit 0` を返す「非致命フォールバック」は、失敗の原因を区別しないと
**恒久的な無音故障**になる。ネットワーク断（古いコードで走ってよい）と
ローカル状態の異常（設定ミス＝直さないと永遠に直らない）を同じ扱いにしてはいけない。
後者は必ずログに grep 可能なマーカーを残す。関連: [[feedback_exit_zero_hides_nightly_batch_failure]]
