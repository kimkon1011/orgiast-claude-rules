---
name: project-furikae-change-task-handoff
description: Googleタスク「楽天銀行からPayPay銀行への振替変更（ポケットカード・PayPayカード・オリコ）」は3ポータルのログイン+本人認証が必要で無人代行不可。手続きガイドをタスクnoteに書きskip済み（2026-10-06）。再調査不要
metadata:
  node_type: memory
  type: project
  originSessionId: 757b2aec-4780-43d2-8421-cd53e27ef5c1
  modified: 2026-10-05T15:45:18.740Z
---

Googleタスク「楽天銀行からPayPay銀行への振替変更（ポケットカード・PayPayカード・オリコ）」（listId=cDBhQWl2ancyQXR1RFk4aA, taskId=cm1XaWo1SWpUMmpwMlpYVw）は **PayPayカード会員メニュー / eオリコ / ポケットカード ネットカウンターの3ポータルとも Web ログイン＋本人認証が必要**なため、無人セッションでは完了できない（2026-09-22〜10-06 繰り返し選出され続けていた）。

**実証（2026-10-06）**: セッション内にブラウザ実操作ツールなし。Grok Bot への発言投稿は GUI のみ（[[platform-grokbot-stall-and-gui-relaunch]] 実測・CLI なし）。Drive MCP も headless セッションでは未接続（biz-reader 委譲で確認）。Drive REST（DWD, tools/lib/drive-auth.mjs）は機能し、PayPay銀行の情報は Doc「PAYPAY銀行パスワード」、旧口座は「楽天銀行口座.pdf」に存在。

**How to apply:**
- このタスクが再度回ってきたら再調査しない。skip は ~/.claude/gtasks-skip.json の needle=`振替変更`（2026-10-06 追加済み）。タスク本体のメモに公式URL3件＋■kimの残り付き手続きガイドを残済みで、gtasks-pending-notice のダイジェストに乗る。
- kim が3ポータルで変更を完了したら通常の手順で done 化してよい。
- 同型の判別: 「カード・銀行・保険などのポータルで本人認証を要する手続き」は無人不可。ただし手順調査・公式URL・必要情報の所在までは Claude 側で準備してから手渡す。
- 関連: [[project-kinko-cash-task-physical]] [[feedback_gtasks_tool_missing]] [[feedback_prove_necessity_before_asking_user]]
