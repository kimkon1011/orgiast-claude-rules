---
name: feedback-supabase-auth-site-url-and-config-push
description: "Supabase 新規プロジェクトは Auth の Site URL が localhost:3000 のままで、パスワード再発行/確認メールが localhost に飛ぶ。直し方は `supabase config push`（非TTYでは確認プロンプトが自動 Yes＝未記載キーが既定値で上書きされる罠あり）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 349481d1-6ac8-4b1f-8a95-021d3303d416
  modified: 2026-10-23T06:55:14.303Z
---

# Supabase Auth の Site URL は本番デプロイ時に必ず設定する／config push は非TTYで自動適用される

**事象（2026-10-23 学会協賛ナビ）**: kim がパスワード再発行したらメールのリンクが `localhost:3000/?code=…` で ERR_CONNECTION_REFUSED。
原因は Supabase Auth の `site_url = http://localhost:3000`（作成時の既定）＋ `additional_redirect_urls = []`。
コード側は `resetPasswordForEmail(email, { redirectTo: origin + '/auth/reset-password' })` を渡していたが、
**redirectTo は許可リストに無いと無視され Site URL に落ちる**。5月の本番デプロイ以来ずっとこの状態だった。

**Why:** 本番デプロイ手順（Vercel env・DNS）に Supabase Auth URL 設定が入っていなかった。サインアップは admin.createUser(email_confirm:true) で確認メールを使わないため、再発行を誰かが使うまで露見しなかった。

**How to apply:**
1. Supabase を使う新規プロジェクトは本番 URL 確定時に Auth の `site_url` と `additional_redirect_urls`（本番・vercel.app・localhost の `/**`）を設定し、HANDOVER/デプロイ手順に書く。
2. 設定手段は Dashboard 不要。scratchpad に `supabase/config.toml`（`project_id` + `[auth]` ブロック）を置き
   `supabase config push --project-ref <ref> --workdir <dir>` で差分表示→適用。CLI は Windows 資格情報マネージャー（`Supabase CLI:supabase`）の PAT で認証済み。
3. **罠**: 非TTY（Claude の Bash）では `Do you want to push auth config? [Y/n]` が **自動で Yes** になり、1回目で即適用される。
   しかも config.toml に書いていないキー（`mfa.totp`, `email.enable_confirmations`, `max_frequency`, `otp_length` など）は
   **CLI 既定値でリモートを上書き**する。必ず「1回目の差分出力でリモート値を読む→config.toml にリモート値を全部転記→再 push→3回目で `Remote Auth config is up to date.` を確認」の3手順で行う（今回は2回目で元に戻した）。
4. auth.users の状態確認（確認済み/審査/最終ログイン）は Management API の SQL で可能。PAT は資格情報マネージャーから `CredRead` で読む使い捨て ps1（`sb-query.ps1` 方式）。token 値は出力しない。
5. 再発行リンクの E2E 検証は Playwright の **永続プロファイル**で「再発行送信→Gmail MCP でリンク取得→同プロファイルで開く→フォーム表示」を実測する。PKCE の code_verifier が同一ブラウザに要るため、別プロセスで開くと検証できない。検証後プロファイルは必ず削除（復旧セッションが残る）。

関連: [[project-gakkai-db]] [[feedback-supabase-credentials-never-reask]] [[feedback_execute_verify_before_done]]
