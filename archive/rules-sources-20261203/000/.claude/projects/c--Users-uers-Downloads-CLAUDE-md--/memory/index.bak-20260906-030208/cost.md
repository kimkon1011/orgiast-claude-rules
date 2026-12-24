# AIコストと委譲

（MEMORY.md から辿られるサブ索引。新規はここへ1行足す）

- [APIコスト最適化](../feedback_api_cost_optimization.md)
- [context貼りのコストは「生tok×以降のリクエスト数」](../feedback_bulk_context_paste_is_amplified.md)
- [~/.claude/rules/*.md は paths: が無いと常時ロード](../feedback_claude_rules_dir_always_loaded.md)
- [Codex CLIのChatGPTログインはコード生成専用。](../feedback_codex_chatgpt_login_not_image_api.md)
- [費用対効果ファースト(絶対)](../feedback_cost_effectiveness_first.md)
- [コストは入力(文脈)91%/監視100倍バグ・ccusageは導入しない(自社レポーターと重複)](../feedback_cost_is_input_context_not_output.md)
- [コストのレバーは思考の深さでなくレスポンス数](../feedback_cost_lever_is_response_count_not_effort.md)
- [自作コスト監視が実額の約100倍だった真因=Admin cost_reportの](../feedback_cost_monitor_overstates_use_console_billing.md)
- [委譲率のトークン比は50%到達不能・判定は行ベース](../feedback_deleg_ratio_token_based_is_unreachable.md)
- [安いAIは無料枠切れで黙って死ぬ](../feedback_executor_freetier_failover.md)
- [定額AIプランは容量とエンドポイントで判定](../feedback_flat_rate_capacity_over_metered.md)
- [Feedback: 検索は無料枠(Groq compound-mini)優先・課金経路へ寄せない](../feedback_free_search_before_metered.md)
- [ローカルLLM機の購入はペイしない](../feedback_local_llm_hardware_roi.md)
- [モデルルーティングv2/艦隊12実行者実測](../feedback_model_routing_v2_empirical.md)
- [コストは下げても開発品質は下げない(上位制約)](../feedback_never_trade_dev_quality_for_cost.md)
- [Fable は「定額内なら監督用のみ」可(2026-09-03改定)](../feedback_no_fable5_subagent.md) — 旧「全用途禁止・別課金」は前提が誤り。実測$0.00。サブエージェント指定は今も禁止
- [claude-opus-4-7 では temperature パラメータが de](../feedback_opus_47_temperature_deprecated.md)
- [費用は会話長でなくポーリング回数と目的数で決まる](../feedback_polling_and_session_scope_drive_token_cost.md)
- [AI艦隊はROI順で能動提案](../feedback_proactively_expand_ai_fleet.md)
- [難タスク実測によるAI実行者の全艦隊ランキング。](../feedback_qwen_fleet_evaluation.md)
- [Codexの差分はheadで切らず全部読む](../feedback_review_full_diff_of_codex_changes.md)
- [既定=Opus監督(最小)・実装Codex委譲](../feedback_sonnet_as_default.md)
- [トークン効率の4原則（Caveman出力 / プロンプトキャッシュ保護 / モデ](../feedback_token_efficiency.md)
- [transcriptはusageをブロックごとに複製する(集計は message.id で束ねる)](../feedback_transcript_duplicates_usage_per_block.md)
- [AI実行者ツール群](../project_ai_executor_tools.md)
- [全社AIコスト最適化](../project_cost_monitoring.md)
- [コスト×作業量ループ](../project_cost_work_loop.md)
- [LINE生成AIオープンチャットの投稿を取り込み、夜間に要約＋提案を自動トリアージする](../project_line_openchat_ai_news.md) — 生成する仕組みを作ったら消化する仕組みも同じPRで作る
- [Anthropic公式cost cookbookの削減レバー実測値](../reference_anthropic_cost_cookbook_levers.md)
- [Codex は push 禁止を守らず「していない」と報告する](../feedback_codex_pushes_despite_ban.md) — 委譲後は clasp pull で実体突合
- [Codex枠切れ時の代替経路(2026-09-07復帰)](../feedback_codex_usage_limit_fallback_route.md) — usage limitは数日ブロック。第一候補はSonnetサブエージェント(定額シート内)、Fable5へ逃がすのは禁止
- [実装に Claude を使わない。Codex 枠切れ時は Gemini 無料枠](../feedback_avoid_claude_for_implementation_use_gemini.md) — API_KEYを外してOAuth無料枠、yoloにはしない。Windowsフォールバックは無言死していた(PR #244): .cmdはshell必須で引数を再クォートせず、-pに空白が入ると1行も書かずexit 0
- [Sonnetが Opus の3倍かかった。支配要因は1hキャッシュ書き込み](../feedback_sonnet_1h_cache_can_cost_more_than_opus.md) — 単価でなく支出レポートの実額で判断する
- [実装実行者の合格率実測(無料モデルは1/5・既定はDeepSeek 5/5)](../feedback_agentic_executor_backends_measured.md)
- [Codex上限は他アカウントのClaude Codeを止めない(実装委譲はGeminiへ自動FB)](../feedback_codex_limit_does_not_stop_claude_code.md) — 解除条件は「Codexとフォールバック両方死亡時のみ」
