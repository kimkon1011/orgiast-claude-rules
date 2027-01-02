---
name: feedback-hidden-input-required-is-not-validated
description: hidden input の required はブラウザが検証しないので、コンボボックスの未選択がサーバまで届いて digest だけのエラー画面になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 01682495-321b-4638-8e55-50f7c261982c
  modified: 2026-09-17T09:58:54.271Z
---

`<input type="hidden" required>` は HTML 仕様上「制約検証から除外(barred from constraint validation)」なので、**required を付けてもブラウザは送信を止めない**。検索コンボボックス（可視の text 入力＋選択値を入れる hidden input）でこれをやると、user が文字を打っただけで候補をクリックしていなくても hidden が空のまま submit され、サーバ側のバリデーション（zod の uuid 等）が落ちる。

**Why:** aujust-sales-automation の新規案件登録が本番で失敗（2026-09-16・百瀬報告、Next.js の error digest 1111253393 だけが画面に出る）。原因は `CustomerCombobox` の `<input type="hidden" name="customer_id" required>`。Server Action 側も zod を try/catch していなかったため、ZodError がそのまま digest 化して「番号しか分からない」状態になっていた。

**How to apply:**
- 選択必須のコンボボックスは、**可視 input に `setCustomValidity()`** を張って未選択を止める（hidden の required は効かないので当てにしない）。
- Server Action では zod parse と DB error を **throw せず** `redirect('...?error=<日本語>')` に変換する（[[project_aujust_sales_automation]] の `updateDeal` が既にこの方式）。throw すると Next.js は digest 番号しか返さず、user も Claude も原因に辿り着けない。
- 本番のエラー digest は `stringHash(message + stack)` で、`vercel logs` は直近分しか tail しないため**後から突合できない**。digest を見たら「ログを探す」より「digest を出さない形に直す」方が速い。
- 関連: [[feedback_aujust_vercel_main_clobbers_prod]]（本番は git main ではなく作業ツリーからの `vercel --prod` で出ている）
