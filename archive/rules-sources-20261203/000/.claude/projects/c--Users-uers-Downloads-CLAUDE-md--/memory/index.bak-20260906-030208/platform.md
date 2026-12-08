# 実行環境の罠

（MEMORY.md から辿られるサブ索引。新規はここへ1行足す）

- [allowlistの罠(cd&&は前方一致外れ/途中の`*`はオプション注入)](../feedback_allowlist_breaks_on_compound_command.md)
- [kim自身のPCのローカル同意ダイアログは自動承認可(2026-08-30 上限を緩和)](../feedback_auto_accept_local_consent_dialogs.md)
- [委譲先の pnpm install が worktree の junction を壊す](../feedback_codex_pnpm_breaks_worktree_junction.md)
- [Codex CLI三点セット(WSL2/node_modules破壊/画像API別)](../feedback_codex_windows_sandbox_bug_use_wsl.md)
- [WSL2版Codexが/mnt/c上の同じnode_modulesでnpm/bu](../feedback_codex_wsl_corrupts_windows_native_modules.md)
- [.](../feedback_dotnet_screen_capture_dpi.md)
- [ESM main ガードはrealpath比較(symlinkで無言exit0)](../feedback_esm_main_guard_symlink.md)
- [git stash は worktree をまたいで共有される(pop が他セッションの分を展開する)](../feedback_git_stash_is_repo_wide_across_worktrees.md)
- [定期タスクの黒い窓を消す](../feedback_hide_scheduled_task_console_window.md)
- [import.meta.url の pathname は Windows で壊れる](../feedback_import_meta_url_pathname_breaks_on_windows.md)
- [インライン node -e / python - はエスケープ壊す](../feedback_inline_shell_edits_mangle_regex_escapes.md)
- [Interactiveタスクは未ログオンで沈黙スキップ](../feedback_interactive_scheduled_task_silently_skipped.md)
- [Git Bashは日本語argvをCP932に化けさせる](../feedback_japanese_argv_mangled_by_git_bash.md)
- [Next.js Response.redirectは内部host](../feedback_nextjs_redirect_through_proxy.md)
- [taskkill /IM chrome.exe禁止](../feedback_no_mass_taskkill_chrome.md)
- [Windowsで.cmd CLIはexecFile不可](../feedback_node_cannot_execfile_cmd_on_windows.md)
- [PowerShell hook stdin/JP ps1 BOM/async禁止](../feedback_powershell_jp_script_pitfalls.md)
- [PWA SW 自動 reload パターン](../feedback_pwa_sw_auto_reload.md)
- [PythonはJP Windowsでファイルをcp932で読む](../feedback_python_reads_files_as_cp932_on_jp_windows.md)
- [リダイレクトはコマンド失敗前にファイルを空にする](../feedback_redirect_truncates_before_command_fails.md)
- [UDisplay 暴走の3層根絶](../feedback_udisplay_runaway_treatment.md)
- [node:vm のコンテキストへホスト realm の組み込み(Promise/](../feedback_vm_context_host_builtins_escape.md)
- [VSCode自動起動の3つの無言failure](../feedback_vscode_autostart_traps.md)
- [セッションが消えない/戻る(3系統)+/session-close で自動退避](../feedback_vscode_hidden_session_restore.md)
- [exit 3221226505=コミット制限枯渇](../feedback_windows_commit_limit_kills_claude.md)
- [Chromeプロファイル対応表とリンクをkim固定で開く.reg](../reference_chrome_profiles_and_link_routing.md)
- [PC版LINEの「暗号化を解除しています」=Letter Sealing本人確認未完了](../feedback_line_pc_letter_sealing_unverified.md)
- [Node の Resolver は使い回して並行に引かない](../feedback_node_resolver_must_not_be_shared.md) — 応答ありでもETIMEOUT。手叩きでは再現しない
- [TimeSpan::MaxValue はタスク登録を壊す(P3650Dを使う)](../feedback_timespan_maxvalue_breaks_scheduled_task.md)
- [既存タスクへの相乗りが手渡しより優先(タスク登録はclassifierで通らない)](../feedback_windows_scheduled_task_blocked.md)
- [origin が無いリポジトリは未コミット差分を失うと終わり](../feedback_local_only_repo_has_no_safety_net.md) — 着手前に bundle+patch、復元テストまでやる
- [Gemini CLI ヘッドレス呼び出しの4つの罠](../platform_gemini_cli_headless_invocation.md) — MCP改行切れ/@file範囲/APIキー/trust、stdin直叩きが正解
- [Windows: cmd.exe 経由の引数は & で切れ、spawn イベントは配送完了ではない](../platform_windows_child_process_uri_delivery.md) — stdio:ignore で無症状、exit まで待って副作用ログで判定
- [BOM無し.ps1に生の日本語を書くと無言で配列要素が消える(Shift-JIS誤解釈)](../feedback_ps1_without_bom_breaks_on_japanese.md) — 編集前にBOM有無を確認。ASCII専用設計なら \uXXXX 方式に合わせる
