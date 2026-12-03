---
name: project-knowledge-lock
description: 蓄積の持ち出し防止（knowledge-lock）の本番有効化の進捗と決定事項（2026-11-11）。公開鍵配布済み・24ファイル封印済み。残りはパスキー登録（kim）と平文削除の判断
metadata:
  type: project
  originSessionId: e994533b-9111-480d-839d-692737f78406
  modified: 2026-11-12T10:49:59.812Z
---

kim が 2026-11-09 に承認8件を「全部OK」。設計書/手順書: `docs/knowledge-lock-{design,runbook}.md`（main にマージ済み）。PR kimkon1011/orgiast-claude-rules #1287 は 2026-11-10 05:17 UTC に自動マージ。

**本番状態（2026-11-11）**
- keyserve 本番: `/api/knowledge` 稼働、env に KNOWLEDGE_LOCK_PRIVATE_KEY/KID(k1)/GRANT_SECRET/LEDGER_JSON/DISCORD_BOT_TOKEN/KNOWLEDGE_NOTIFY_CHANNEL_ID(1508437329247862794)/PUBLIC_BASE_URL 投入済み。本番デプロイは `vercel --prod` の CLI（Git 連携ではない）。
- 公開鍵 k1 は main の `tools/knowledge-lock-pubkey.pem` に入り、kim-PC の nightly-repo に到達（status: 設定済み・キャッシュ判定 契約）。各 PC は converge で順次有効化。
- Drive ハブ `claude-common-rules` は kim マイドライブ直下へ移動（nacci0713@gmail.com の継承共有を切った）。`1project` 直接共有は kim が 11/12「外して」→ 確認時点で既に外れていた（Drive API 読み戻しで nacci0713 なし、airbnb@ グループも消えていた。誰が外したかは drive.activity スコープが DWD 未許可で未確認）。
- DWD: drivecopy SA に admin.directory.user.readonly 追加済み。
- 封印: `migrate --apply` で 24 ファイル（~/.claude/next-session*.md・handoff*・各リポ HANDOVER.md）を `.lock` 化、全件 roundTrip ok。**平文はまだ残す**: next-session.md を直読するツールが handoff-store 未移行（第3段）、HANDOVER.md は git 管理で GitHub 側に平文が残るためローカル削除の効果が薄い。削除は第3段の後に `migrate --delete-plaintext --kim-approved`。
- **パスキー登録完了（2026-11-12 17:02 JST）**: blob を passkey-install → KIM_PASSKEY_CREDENTIALS を本番投入 → vercel --prod（dpl_HfJmDGieHnwMqVAKDsfiFMoaJP4U）。本番登録ページはボタン無効・ids=1 を読み戻し。公開情報の台帳は PR #1940（automerge）。登録リンクの期限は 7 日（keyserve b6c8d19）。
- （旧）パスキー: 登録リンクは 24h 期限だった。11/09 発行分は kim が 11/11 08:54 に開いて期限切れ（「リンクが無効か、有効期限が切れています」）。11/11 に再発行（19:36 JST まで）。登録完了 blob は orgiast-notify チャンネルに `[knowledge-lock] パスキー登録を受け付けました … blob: …` として届く → `passkey-install --blob <blob> --apply` → `vercel --prod`。
- 案内 Doc: 1WT4LYEYQYIjpiohnKz9cyiOBJHBJGt79xob4BtpVAzY（作業ファイル直下）。**2026-11-11 に Docs API を GCP プロジェクト aujust-sales-automation（95171879606）で有効化**（SA の gcloud は serviceusage.services.enable 権限なしで PERMISSION_DENIED → 専用 Chrome(9333) で Cloud Console を開いたところ「ステータス 有効」になっていた。以後 gdoc-publish は正規経路で `read-back: 本文一致 / リンク n/n 件 OK` を返す）。read-back が失敗した Doc は渡さない（[[feedback-handoff-link-must-be-verified-openable]]）。
- 再発防止の実装（gdoc-publish 検証強化・passkey-link 期限表示・doc-readback-gate・keyserve 登録リンク7日）は scratchpad の task-r-url-handoff.md / task-k-keyserve-link-expiry.md。他AIレーン全滅のため Codex 復帰（11/11 16:57）後に auto-progress が再投入する。

**knowledge-lock の対象外＝1project 本体（2026-11-12 実測）**: 1project（0B4U7jwDkjHb_NkNnVXVwYW5vbUE）はグループ共有で社外の個人アカウント約1,116人が編集者（common.users@ 1,113人中社外1,106、syain@ 8、wedia@ 6、keiri2@ 5）。writersCanShare=true（編集者が再共有可）。Claude の蓄積（claude-common-rules・case-sessions・production-sales-knowledge）と社内マニュアル_NotebookLM連携は 1project の外（マニュアルは domain 閲覧＋masuda.orgiast@gmail.com 編集）。ただし knowledge-lock 案内 Doc は 1project/AI合宿/作業ファイル 内。DWD に admin.reports.audit.readonly と drive.activity.readonly は未付与（休眠者判定に必要）。11/12 kim「全部進めて」→ 1project writersCanShare=false（読み戻し済）、案内 Doc をマイドライブ直下へ移動（共有 kim のみ）。kim「一時的でなく自動で更新される対策に」→ tools/drive-exposure-guard.mjs（毎日07:20・kim-only）を Codex 実装中（指示 scratchpad task-x-drive-exposure-guard.md、worktree C:/Users/uers/Downloads/drive-exposure-wt）。**kim 11/12「両方自動で」= 半年 Drive 未使用の社外メンバーを共有グループから毎月自動で外す（1回最大200人・一覧報告）＋1project 内のノウハウ系文書を自動でマイドライブ直下へ移動、の常設承認**。actions フラグ removeInactiveExternalMembers / moveKnowledgeFilesOutOfSharedRoots を true にする根拠。既存の類似自動化は Orgiast* タスクに無し（KimEditorSweep=kim 編集権付与、OffboardingWatch=退職者の Claude 鍵失効のみ）。

**教訓**
- 公開鍵をリポに入れると CI でも契約判定が走る。テストは `knowledgeDeps.toolsDir` を鍵なしの空ディレクトリに向ける。
- 11/7 の main マージが不完全（JSON の conflict marker、廃止された `migrate()` 呼び出し）だった。マージ後は `git grep "<<<<<<<"` と対象テストを必ず回す。
- 実装レーン（Codex 上限＋WSL 不在、deepseek/gemini-cli タイムアウト）全滅時は kim の `[CLAUDE-IMPL-OK]`（角括弧必須）で Claude 本体が仕上げた。

関連: [[platform-vercel-cli-env-preview-noninteractive]] [[feedback-admin-console-try-cdp-chrome-first]]
