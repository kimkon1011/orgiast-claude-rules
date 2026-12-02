---
name: project-aujust-discord-id-not-synced
description: aujust の staff_members.discord_user_id は何も同期しておらず手入力分しか無い。督促DMが届かない主因
metadata:
  type: project
---

督促 cron (`src/app/api/cron/dunning-push/route.ts`) は
`.not("discord_user_id","is",null)` で**この列が空の人を DM 対象から外す**。
ところが `scripts/sync-staff-from-sheet.ts` の upsert は
`email/name/role/is_active/sort_order/updated_at` **しか書かず、`discord_user_id` を一切同期しない**。
つまり過去に人が手で SQL を叩いて入れた分しか埋まっていない。

2026-09-05 実測（staff_members 全3747行）。受注案件を持つ担当8名の状態:
田中克利/百瀬かなう/佐藤優奈/金功勇 = 設定済 ✅ / 竹市匠吾 = 空 / 高寺奨 = 名簿に不在 /
横山真也・阿部有希子 = Discord 側に該当アカウント無し。

🔴 **調査時の罠**: Supabase の select はデフォルトで **1000行**しか返さない。
`.select("...")` だけで全件のつもりで数えると「設定済は2人だけ」と**誤った結論**になる（実際に一度やった）。
件数は `select("*",{count:"exact",head:true})` で取り、個別確認は `ilike` で絞ること。

**恒久策**: 名簿シートに列を足して同期させる（社員シート G列 / アシスタントシート E列）。
実装は PR #95 にあるが base が違って draft 化 → [[project-aujust-two-branch-trap]]。
その際 **値が空なら `discord_user_id` キー自体を upsert に含めない**こと。
`null` で送ると既に動いている4人分の DM を壊す。

関連: [[project_aujust_dunning]]
