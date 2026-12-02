---
name: feedback_never_reask_stated_facts_search_all_channels
description: kim が言った事実（日付・条件）を聞き直さない。外部の返事・通話・メールは相手の全アドレス/ドメイン/件名変更・全受信アカウント・全ソースで探してから「無い」と言う
metadata:
  node_type: memory
  type: feedback
  originSessionId: f04d6d57-dd0a-4113-8e47-870ec5381a95
  modified: 2026-11-16T13:04:17.323Z
---

[REDACTED]

**Why:** 人の手間はAIの効率より上（CLAUDE.md 2026-11-16 決定）。外部の状態は直接照会で判定し、ログ不在≠不在。相手の連絡先・件名・担当は途中で変わる。

**How to apply:**
- kim が日付・条件・指示を言ったら、それを前提にする。聞き直す前に、全ソースを自分で当たる。
- 取引先の検索は、アドレス1個でなく「社名・担当者名・ドメイン（keb.biglobe.ne.jp と i.softbank.jp 等）・件名の語」を OR で、seisaku-team@ と kim@ の両方、期間は直近7日以上で行う。返信は元スレッド（threadId）で追う。
- 録音・通話は PLAUD（collectPlaudForHub で読み取り専用に取得）・tl;dv・Tactiq・Meetings・Gmail・Discord/LINE・Drive の全てを当たる。どれも無い時だけ「どのソースを何の条件で当たって0件」を示し、人の操作が要る点だけを1つに絞る。
- 関連: [[feedback_check_external_completion_before_reasking]] [[feedback_prove_necessity_before_asking_user]]
