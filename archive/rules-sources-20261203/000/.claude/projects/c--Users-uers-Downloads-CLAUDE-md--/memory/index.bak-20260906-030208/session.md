# セッション運用

（MEMORY.md から辿られるサブ索引。新規はここへ1行足す）

- [gtasks.mjsが実在しない(Googleタスク消化の穴)](../feedback_gtasks_tool_missing.md)
- [起動プロンプトの目的行と対象/完了条件テンプレートが別テーマで取り違えられる](../feedback_launcher_template_mismatch.md)
- [次セッションの自動起動(4つの罠)](../feedback_autolaunch_next_session.md)
- [pinned worktree自己更新 vs 共有コーディングの矛盾](../feedback_pinned_worktree_selfupdate_vs_shared_coding_conflict.md) — 真因は設定ミス(pinnedTree既定値=人が使うパス)。ORGIAST_AUTO_SESSION_TREEで専用ツリーへ分離して解決。「kim判断待ち」は誤りで3晩停滞させた
- [壊れた画像で死んだセッション復旧](../feedback_broken_image_session_recovery.md)
- [目的は着手印を書いてから始める(同じ1目的を2セッションが拾う)](../feedback_claim_the_objective_before_working.md)
- [ログインアカウントは config dir 単位(CLAUDE_CONFIG_DIR)。自動起動は親と同じアカウント](../feedback_claude_account_is_per_config_dir.md)
- [claude-mobile CLAUDE_HEADLESS必須](../feedback_claude_mobile_headless_env_required.md)
- [close-session は --session で自分のIDを明示](../feedback_close_session_wrong_id.md)
- [並行セッションは作業ツリー共有](../feedback_concurrent_sessions_share_worktree.md)
- [配布した「実行せよ」型の指示は完了後に状態を書き戻す](../feedback_distributed_instructions_need_completion_writeback.md)
- [引き継ぎ票は追記で肥大する(/session-closeは上書き統合)](../feedback_handoff_file_bloats_by_append.md)
- [索引は全件列挙でなく到達可能性で保つ](../feedback_index_reachability_not_enumeration.md)
- [MEMORY.md 索引は約24.4KBで切り捨てられる](../feedback_memory_index_is_byte_capped.md)
- [並行セッションは実装そのものを二重に作る(着手前に origin/main を見る)](../feedback_parallel_sessions_duplicate_the_work.md)
- [委譲中に別セッションが同じファイルを main へ入れる — push直前に fetch+rebase](../feedback_parallel_sessions_edit_same_file_rebase.md)
- [完了報告で stop せず自律進行](../feedback_proactive_continuation.md)
- [着手前に未マージのローカルコミットを探す(PRにも main にも無い完成品)](../feedback_search_unmerged_local_branches_first.md)
- [同じリポジトリを複数セッションが同時に触ると git commit -a が他人](../feedback_shared_worktree_parallel_sessions.md)
- [タスクごとに新セッション](../feedback_split_sessions_per_task.md)
- [workflowスコープで詰んだら別アカウントへ置換](../feedback_workflow_scope_deadlock_switch_account.md)
- [無人セッションrunner(完走しても後片付けの警告で exit 1 になり成功を失敗と誤報)](../project_auto_session_runner.md)
- [セッション未完了トリアージ](../project_session_triage.md)
- [未マージPRは main の語彙へ統合し直してから入れる(軸を2本にしない)](../feedback_port_stale_pr_onto_current_vocabulary.md)
