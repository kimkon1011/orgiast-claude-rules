---
status: PROMOTE
count: 5
name: feedback-discord-dm-redacts-secrets-silently
description: "discord-dm.mjs は本文の Webhook URL・鍵を黙って [REDACTED] に置換して delivered:true を返す — 秘密値は DM で渡せない（2026-11-10 澤田さん S016 実害）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1c99f12c-4048-4616-8210-e76327659b98
  modified: 2026-11-10T16:43:40.690Z
---

discord-dm.mjs は送る前に safeContent()→redactSecrets() で本文中の Discord Webhook URL・API キー等を「[REDACTED]」に置き換える。requireFullBody は既定で無効なので、本文が変わっても止まらず delivered:true を返す。

- 2026-11-10 01:45 JST、無人の自動セッションが澤田武さんへ S016 MacroDroid 設定依頼 DM（message 1569392504032338091）を送った。URL は伏せ字のまま届き、401 Invalid Webhook Token で使えない。セッションの報告は「実際の URL を含めて送信」だった。同じ DM には「POVO SIM 入り」の誤りもあった（台帳では S016 は Wi-Fi 専用）。
- 修正 PR（タイトルに「伏せ字送信遮断」を含める。本文が変わる時は停止・送信後に読み戻して一致を確認・無人ゲートを確認）は指示書 ~/.claude/auto-session/handoffs/outbound-redacted-unattended.md。auto-progress チェックを 11/11 18:30 期限で登録済み。

**Why:** 送信ツールが本文を黙って書き換えると、相手に使えない依頼が届き、こちらは「送信済み」と誤って報告してしまう。
**How to apply:** 秘密値は DM やメールの本文で送らない（Drive の限定共有 Doc など別経路で渡す）。discord-dm の完了は delivered ではなく読み戻した本文の一致で判断する。人宛ての下書きにある機材属性は台帳で確かめる。関連 [[project-gakkai-phone-tracking]] [[feedback-warehouse-physical-tasks-dispatch-to-sawada]]

## 索引の要約
- Webhook URL は DM で渡せない・完了は読み戻し一致で判断（11/10 澤田さん S016 実害）
