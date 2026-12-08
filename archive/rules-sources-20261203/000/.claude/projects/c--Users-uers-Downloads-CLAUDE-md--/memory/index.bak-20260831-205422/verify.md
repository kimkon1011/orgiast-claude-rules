# 検証と失敗の型

（MEMORY.md から辿られるサブ索引。新規はここへ1行足す）

- [検査が赤い時はまず検査側を疑う](../feedback_checker_model_wrong_not_data.md)
- [配信は実物を見るまで完了と言わない](../feedback_delivery_verify_real_render.md)
- [eval で半数以上が落ちる課題は、](../feedback_eval_task_defect_split_prompt_vs_rubric.md)
- [実行→検証→完了報告をClaude側で](../feedback_execute_verify_before_done.md)
- [exit 0 は夜間バッチの失敗を隠す](../feedback_exit_zero_hides_nightly_batch_failure.md)
- [LLMスタブテストは契約ズレを隠す](../feedback_llm_stub_tests_hide_prompt_defects.md)
- [LLMにAPI結果を転記させる取り込みは欠落と幻を同時に作る](../feedback_llm_transcription_is_not_a_data_pipeline.md)
- [マーカー検索は行完全一致](../feedback_onboarding_marker_false_match.md)
- [テンプレの伏字を照合キーにするな](../feedback_placeholder_glyph_lookup_breaks_silently.md)
- [取込済み集合は専用の主キー空間で持つ](../feedback_processed_set_needs_own_key_space.md)
- [N回失敗の打ち切りは試行レート依存](../feedback_retry_thresholds_are_rate_dependent.md)
- [フラグと配列で同じキー名を使うと常時truthy](../feedback_status_flag_vs_array_same_name.md)
- [永続状態を持つ機能はテストが実ファイルを書き換えて本番を壊す。](../feedback_test_state_leaks_into_real_environment.md)
- [テストは本番条件で/状態が実環境に漏れる](../feedback_test_under_real_runtime_conditions.md)
- [新規インストールでなく"既存PCの更新"経路をテストする](../feedback_test_upgrade_path_not_just_fresh_install.md)
- [手作業依頼前に根本診断](../feedback_verify_before_manual_request.md)
- [「配布した＝各PCで動いている」ではない。](../feedback_verify_distribution_by_blob_sha.md)
- [不変条件は人間が読む全フィールドに掛ける](../feedback_verify_every_field_a_human_reads.md)
- [モデル事実は公式で確認](../feedback_verify_model_facts_against_official.md)
- [常時赤の整合チェックは検査側のモデルを疑う](../feedback_verify_must_measure_the_producers_model.md)
- [ルール遵守監査ループ](../project_rule_compliance_loop.md)
- [配布物は「配布後のファイル配置」でテストする(CIは構造的に見逃す)](../feedback_test_the_distributed_layout.md)
- [ヘッドレスでターンを終えるとバックグラウンドの子は kill される(exit 0 で気付けない)](../feedback_headless_session_kills_background_work.md)
- [時間帯ゲート付き夜間スクリプトは日中exit 0でスキップ](../feedback_time_gated_script_skips_in_daytime.md) — 「7秒で正常終了」は動いた証拠でも壊れた証拠でもない
- [自己更新するランチャが作業コピーを上書きしテストを偽装する](../feedback_self_updating_launcher_clobbers_working_copy.md) — 「全件pass」の正体が版の差し替えだった
- [配線したのに毎晩 skip する(発火条件を実データが満たさない)](../feedback_wiring_that_never_fires.md)
- [「判定できない」と「不在という証拠」を分ける(fail-openガードが空振りする)](../feedback_unknown_is_not_absent.md)
- [同期は「更新しました」と嘘をつく(ブランチ停泊で凍結)](../feedback_sync_reports_success_while_frozen.md)
