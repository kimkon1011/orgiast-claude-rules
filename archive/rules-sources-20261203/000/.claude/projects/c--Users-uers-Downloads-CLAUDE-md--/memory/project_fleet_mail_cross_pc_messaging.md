---
name: project-fleet-mail-cross-pc-messaging
description: "別アカウントPC間の Claude Code 同士を直接やりとりさせる fleet-mail（PR #497, 2026-09-21）。GAS フリートシートをメールボックスにした双方向・2分配達。組み込み SendMessage は同一アカウント限定なので使わない"
metadata: 
  node_type: memory
  type: project
  originSessionId: 545c0b27-7264-47a5-8867-db4e116b0900
  modified: 2026-10-15T14:10:13.309Z
---

**PC間の Claude Code 連絡は `tools/fleet-mail.mjs`（skill: /fleet-mail）を使う。** 2026-09-21 PR #497 でマージ、kim-PC で自己送受信 E2E 合格。

- 送信: `node tools/fleet-mail.mjs --send --to <label|all> --kind <note|prompt> --body-file <f> --why "<理由>" [--wait 600]`。`--wait` で相手の返信を同期的に受け取れる（user の転記ゼロ）。
- 受信: Windows タスク `OrgiastFleetMail`（2分間隔）が `--poll`。`note` は `~/.claude/fleet-inbox/` に置かれ、UserPromptSubmit hook `fleet-inbox-context.mjs` が次のプロンプトで相手の Claude に見せる。`prompt` は相手PCの人が `fleet-agent-optin.json` に `prompt` 承諾済みのときだけ headless 実行（Read/Glob/Grep 限定・Sonnet・90秒）して自動返信。
- トランスポート = 既存 `~/.claude/fleet-sheet.env`（FLEET_SHEET_URL/TOKEN）の GAS Web App に kind `mail-send/mail-poll/mail-reply/mail-get` を追加。新しい秘密は配っていない。
- 他PCへの展開は `setup.mjs --converge` 経由で自動。人が要るのは prompt 承諾 1 回のみ。

**注意（2026-09-21 実測）**: kim-PC の配布先クローン `~/orgiast-claude-rules` は fix ブランチ＋大量の未コミット変更のため onboarding-sync が `register-hooks.mjs / setup.mjs / setup-manifest.json` を「保護のため未更新」にし、新 hook が自動登録されなかった。settings.json への hook 追加とタスク登録は手動で補った。同じ症状が出たら dirty tree が真因。

**kim-PC 司令塔 → 相手PCの Codex で実装（PR #698, 2026-10-10 マージ）**: `--send --to <PC> --kind prompt --exec codex [--exec-cwd <相手PC上のgitディレクトリ>] --wait 1800`。本文先頭に `<!-- fleet-exec: codex -->` マーカーを挿入するだけで GAS Mail.gs は無変更（messageKind は prompt のまま）。受信側は opt-in `codex`（`fleet-agent-optin.json` の accept）が必須で、未承諾なら承諾コマンドを返信。`tools/fleet-task-runner.mjs` をバックグラウンド起動し `codex-do.mjs --kind implement --origin unattended --timeout 1800` を実行、結果は `~/.claude/fleet-agent-results/<id>.json`（git status/log 付き）。開始から 2h 無結果はタイムアウト返信。承諾依頼 note は cr-PC（mail-20261010055234510-3373・未配達=受信タスク停止疑い）と nishi-PC（mail-20261010055243574-2661・配達済み）へ送信済み。kim-PC 自身の opt-in は prompt のみで codex は未承諾。
- 承諾後の実測（2026-10-10 20:10 JST）: nishi-PC は opt-in 有効だが `spawn claude ENOENT`（Windows npm の claude.cmd を shell:false で解決できない）→ PR #700 で `claude-exe.mjs` の `resolveClaudeExecutableFromDisk` に切替（配布後に再送して実測する）。kimko-PC は kim が C:\Users\kimko で承諾を書いたのに受信タスクは「未オプトイン」＝承諾ファイルの場所と受信タスクの実行ユーザーが違う疑い（診断 note mail-20261010111319338-9445 送信・返信待ち）。cr-PC は受信タスク停止（note/prompt とも 5h 以上未配達、修復 note mail-20261010111709214-5312 は hook 代替受信待ち）。
- **E2E 合格（2026-10-10 21:20 JST）**: kim-PC → nishi-PC `--exec codex` → runner(WMI 起動) → codex-do が You’ve の上限を検出 → gemini-cli へ退避 → 結果返信「fleet-exec smoke OK」。同日の修正: #700 claude.exe 解決、#704 上限文言の ’(U+2019)、#706 判断依頼の受領返信ループ、#707 runner を Win32_Process.Create で起動（spawn の子はスケジュールタスク終了で殺される。kim-PC 一時タスクで実測）、fleet-fix-now v3（`tools/fleet-fix-now.ps1`: git 自動導入・ラベル自動判定・-Enroll・claude/codex ログイン・熱監視・自己テスト）。
- **Codex「上限」の真因（2026-10-10）**: nishi-PC の Codex は担当の nishi@ ではなく共有の seisaku-team@orgiast.jp（Plus, account_id f6fa10b8…）でログインしており、作業用999 も同一アカウント＝複数PCで1つの週間枠を消費していた。kim-PC は kim@（prolite）で本物の上限（3モデルで実測、10/14 14:14 解除）。対策: #709 codex-do が WSL/Windows のアカウントずれを揃え旧 cooldown を消す、#710 fleet-fix-now が Codex アカウントを fleet-pc-map の account と照合し不一致ならログインし直す。上限エラーを見たら「どのアカウントか」をまず確認する。
- **ChatGPT 契約状況（2026-10-11 kim のスマホ画面で確認）**: kim@orgiast.jp = **Pro**（トークン上の plan 表記は prolite＝Pro $100 帯）。seisaku-team@ = Plus（10/16 自動更新、2026-01〜04 は Pro 200 $220/月の履歴あり、Visa 末尾 8796）。nishi@ = free。Pro へのアップグレードが Web で「プランの変更を完了できませんでした」になった真因は、**seisaku-team@ の Plus が Google Play（支払い元 Google アカウント=kim@orgiast.jp、Mastercard-1109）のアプリ内課金**だったこと（Web では変更不可）。2026-10-11 kim が Google Play で解約済み（10/16 終了）。10/16 21:00 に Pro 100 を Web(Visa 8796) で契約する予定を kim@ カレンダーに登録済み。
- **【2026-10-15 レーン監視】** #793（WSL 不在時 native codex 既定・stale✅廃止）/#796（各PCが毎日 lane-health を kim-PC へ note、新規 dead を DM・自動修復）/#806（substitute-capability-gate、#794 の取り込み）マージ済み。**未解決**: 作業用011 の codex が `dead:physical_operation`（native danger-full-access の書き込み probe も失敗、lane-health.json にエラー文が残らないので原因未特定。lastProbeOk 10-12）。PR #809（2026-10-15 マージ）で native 失敗のエラー末尾を lane-health.json と kim-PC への [lane-health] note（dead[].error）に残し、認証・上限・課金は physical_operation と誤判定しないよう修正済み。次の一手: 011 の翌日の [lane-health] note の error を読んで原因特定 → 直せなければ userFix（管理者 PowerShell `wsl.exe --install --no-distribution`＋再起動）を1回だけ kim に頼む。
- **【2026-10-14 完了・最新の契約】** kim@=Pro、seisaku-team@=Pro（10/14 kim がアップグレード。作業用999・カフェ用015 が使用）、nishi@=Plus、cr@=Plus。全PCの Codex ログインが担当と一致（011 は 10/13 cr@ plus を照会で確認、bootstrap の git 補完 #744 で同期も復旧）。10/16 の再契約カレンダーは削除済み。
- **【2026-10-12 再決定】Codex は担当者ごとに分担**: kim@=kim-PC(Pro)、nishi@=nishi-PC・kimko-PC、cr@=cr-PC・w018-PC（各自で有料プラン契約、Web 課金・Auto top-up オフ）、作業用999・カフェ用015 は seisaku-team@（10/16 に Plus を Web で再契約、kim@ カレンダー 21:00 に登録）。fleet-pc-map の codexAccount で反映（PR feat/codex-account-per-person-2）。下の C案行は旧決定。
- **Codex アカウント（kim 2026-10-10 決定＝C案・2026-10-12 に撤回）**: kim-PC 以外の全PCは seisaku-team@ の Pro 5x を共有（月$100固定・Auto top-up オフ）、kim-PC は kim@ の既存 Pro。fleet-pc-map の `_codexAccountDefault`=seisaku-team@、kim-PC だけ `codexAccount`=kim@（PR #716 の PC別割り当ては誤解で入れて戻した）。`account` は Claude 担当席で別物。nishi-PC は 10/10 時点で nishi@(free) にログイン中→ fleet-fix-now で seisaku-team@ に戻す。
- 罠: CI の `no-visible-console-window.test.mjs` は無条件 `detached: true` を禁止。バックグラウンド起動は `tools/lib/background-spawn.mjs` の `backgroundSpawnOptions()`（win32: windowsHide / 他: detached）を使う。
- Codex が usage_limit クールダウン中でも codex-do は deepseek へ退避して実装できたが、シェル無しで動くためテスト未実行で返る。監督側で必ず `node --test` を回して検証する（今回 3 件のテスト不整合＋CI ガード 1 件を監督が修正）。

関連: [[feedback-cross-account-needs-own-control-plane]] [[project-claude-remote-control]] [[feedback_fleet_mail_reply_undelivered_receiver_poller]]
