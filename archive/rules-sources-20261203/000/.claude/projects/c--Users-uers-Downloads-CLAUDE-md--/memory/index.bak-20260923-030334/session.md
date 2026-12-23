# セッション運用

（MEMORY.md から辿られるサブ索引。新規はここへ1行足す）

- [PR承認など「代行禁止の権限境界」の手渡しは handoff-regret ではない(gate誤検知)](../feedback_approval_boundary_handoff_is_not_regret.md) — 2026-09-20
- [auto-session起票は鮮度落ちうる→着手前にPR/前回summary照会](../feedback_auto_session_stale_ticket_verify_first.md)
- [報告が「新しくない」と分かったら結論を繰り返さず別角度に予算を振る(Issue #7 を10回処理した実害)](../feedback_automated_sessions_must_check_if_report_is_new.md) — 2026-09-21
- [次セッションの自動起動(4つの罠)](../feedback_autolaunch_next_session.md)
- [壊れた画像で死んだセッション復旧](../feedback_broken_image_session_recovery.md)
- [外部台帳由来の残TODOは着手前に台帳側statusを確認(next-session.mdは古いまま残ることがある)](../feedback_check_source_ledger_before_working_stale_todo.md)
- [目的は着手印を書いてから始める(同じ1目的を2セッションが拾う)](../feedback_claim_the_objective_before_working.md)
- [ログインアカウントは config dir 単位(CLAUDE_CONFIG_DIR)。自動起動は親と同じアカウント](../feedback_claude_account_is_per_config_dir.md)
- [claude-mobile CLAUDE_HEADLESS必須](../feedback_claude_mobile_headless_env_required.md)
- [close-session は --session で自分のIDを明示](../feedback_close_session_wrong_id.md)
- [共有ツリーの成果は同一ターンでPRまで通す](../feedback_commit_before_session_ends.md)
- [並行セッションは作業ツリー共有](../feedback_concurrent_sessions_share_worktree.md)
- [配布した「実行せよ」型の指示は完了後に状態を書き戻す](../feedback_distributed_instructions_need_completion_writeback.md)
- [gtasks.mjsが実在しない(Googleタスク消化の穴)](../feedback_gtasks_tool_missing.md)
- [引き継ぎ票は追記で肥大する(/session-closeは上書き統合)](../feedback_handoff_file_bloats_by_append.md)
- [索引は全件列挙でなく到達可能性で保つ](../feedback_index_reachability_not_enumeration.md)
- [起動プロンプトの目的行と対象/完了条件テンプレートが別テーマで取り違えられる](../feedback_launcher_template_mismatch.md)
- [MEMORY.md 索引は約24.4KBで切り捨てられる](../feedback_memory_index_is_byte_capped.md)
- [「スマホ用セッション」= VSCode拡張タブ(ターミナル/--bg不可・remoteControlAtStartup済み)](../feedback_mobile_sessions_are_vscode_tabs.md)
- [並行セッションは実装そのものを二重に作る(着手前に origin/main を見る)](../feedback_parallel_sessions_duplicate_the_work.md)
- [委譲中に別セッションが同じファイルを main へ入れる — push直前に fetch+rebase](../feedback_parallel_sessions_edit_same_file_rebase.md)
- [pinned worktree自己更新 vs 共有コーディングの矛盾](../feedback_pinned_worktree_selfupdate_vs_shared_coding_conflict.md)
- [未マージPRは main の語彙へ統合し直してから入れる(軸を2本にしない)](../feedback_port_stale_pr_onto_current_vocabulary.md)
- [完了報告で stop せず自律進行](../feedback_proactive_continuation.md)
- [着手前に未マージのローカルコミットを探す(PRにも main にも無い完成品)](../feedback_search_unmerged_local_branches_first.md)
- [同じリポジトリを複数セッションが同時に触ると git commit -a が他人](../feedback_shared_worktree_parallel_sessions.md)
- [タスクごとに新セッション](../feedback_split_sessions_per_task.md)
- [workflowスコープで詰んだら別アカウントへ置換](../feedback_workflow_scope_deadlock_switch_account.md)
- [無人セッションrunner(完走しても後片付けの警告で exit 1 になり成功を失敗と誤報)](../project_auto_session_runner.md)
- [司令塔プロトコル差分導入(学び台帳3回ルール/DEC/母数照合/HANDOFF)・マキモノ出品は原著者許諾待ち](../project_commander_protocols_adoption.md)
- [セッション未完了トリアージ](../project_session_triage.md)
- [orgiast-claude-rules の rescue stash は classifier block で kim の1クリック待ち（headless 再試行は前進ゼロ）](../project_stash_rescue_awaits_kim_click.md)
- [着手衝突検知 hook（目的は transcript の assistant 宣言行から。session-purpose の purpose は汚染）](../project_session_claim_collision_hook.md) — 2026-09-17
- [headlessセッションはスケジュールタスク登録を classifier 拒否される](../feedback_headless_cannot_register_scheduled_tasks.md) — 登録は PR→nightly-repo同期→attended/kimの1コマンドの3段で分割
- [次セッション自動起動の spawn cmd.exe ENOENT と退避](../feedback_next_session_launch_fails_with_cmd_enoent.md) — ツールが「スキップ」と言っても user に渡さない。code.cmd を絶対パスで直接呼べば開く
- [夜間に止まったセッションを棚卸し(stalled-sessions.mjs、kim 2026-09-20 指示)。止める時は残作業を最後の発話に書く](../feedback_nightly_stalled_session_check.md)
