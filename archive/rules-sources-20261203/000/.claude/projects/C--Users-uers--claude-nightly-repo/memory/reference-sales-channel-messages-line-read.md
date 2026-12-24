---
name: reference-sales-channel-messages-line-read
description: 営業アプリ Supabase channel_messages(line) の読み方。groupId=external_thread_id、グループ名=subject、添付=line-media バケット、bot の区別列なし
metadata:
  node_type: memory
  type: reference
  originSessionId: d43fd62a-a277-4a98-b6a5-d4d891349d21
  modified: 2026-10-28T04:09:43.404Z
---

- 認証情報: `C:/Users/uers/Downloads/CLAUDE.md配布/aujust-sales-automation/.env.local`（NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY）。REST の GET だけで読める。
- 列: `external_thread_id`=groupId（1:1 なら userId）、`subject`="LINE: <グループ名>"（summary API で取得した現在の名前。改名すると変わる。例: 「Facebook 復旧」C60d333d… は 10/27 時点で「業務連絡、引き継ぎ、Facebookの件など」）、`attachments[].url`=Storage パス `line-media/YYYY/MM/<msgId>.<ext>`（POST /storage/v1/object/sign で署名 URL を発行）。
- 2026-10-28 実測: channel_accounts の LINE は 0 行で、全件 channel_account_id=null（env の LINE_CHANNEL_SECRET 1本で受信）。bot を区別する列は無く、raw はイベント単位なので destination も入っていない。
- ローカルの checkout は古い（webhook がテキストだけを処理していた頃の版）。コードは `git show origin/main:src/app/api/webhook/line/route.ts` で読む。

**How to apply:** LINE の抽出を頼まれたら、この列の対応で GET する。給与・個人情報の添付は署名 URL を文書に書かず、Drive にコピーして ACL で管理する（2026-10-28 ラハイナ賃金台帳 zip で実施）。関連 [[reference-line-oa-renkei-bot]]
