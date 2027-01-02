---
name: feedback_aujust_self_attribution_and_yourenraku
description: aujust要連絡バグ=客先返信が自社顧客(株式会社オージャスト)へ誤吸着+要連絡がnext_contact_date依存のみ。A/B/C修正済
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
  modified: 2026-08-16T08:00:21.527Z
---

**症状(2026-08-16)**: 阡周会の客先返信(9日前)が要連絡に上がらない。
**根本原因(3複合)**:
1. 客先返信が顧客レコード「株式会社オージャスト」(email=ujiie@orgiast.jp=自社スタッフ, id 19e600da)＋アーカイブ案件974aaa48に誤吸着。自社スタッフ発メールが自社顧客レコードにマッチ→channel-inboxのスレッド追従で後続の客先返信まで巻き込む。この自社顧客974aaa48は**60件・複数客先(阡周会/green-energy脱炭素EXPO/fit-group/sole-llc)の誤集約ダンプ**になっていた。
2. その吸込先案件がarchived→要連絡(非archiveのみ)に出ない。
3. 要連絡(dashboard/page.tsx)は**next_contact_date(超過/1週間以内)だけ**で抽出。実案件589cc345はnext_contact_date=null→絶対surfaceしない。「客先返信に未返信」を拾う仕組みが無かった。

**修正(全てcommit/deploy済 prod, cost-opt-haiku)**:
- A: `matchCustomer`(src/lib/channel-inbox.ts)で gmail自社ドメイン(isInternalEmail)送信者をunmatchedに(自社顧客誤吸着を停止)。
- B: 要連絡に「最新inbound>最新outbound=客先返信に未返信」の非archive案件をnext_contact_date無関係でsurface(🔴未返信バッジ)。
- C(データ): 阡周会スレッド6件を実案件589cc345(=589cc345-6a86-4b49-b377-f64ccdd6dde9)へ再リンク/emailある阡周会顧客(6983dc3e)へ寄せ/自社顧客19e600daのemail除去/next_contact_date=今日。read-back: 589=inbound4/outbound3・最新kohno inbound=未返信→surface確認。
- 教訓: dealのUUID全体を別案件suffixで**捏造して更新→FK制約で全ロールバック(破損なし)**。read-backで検知。**UUIDは推測で埋めず必ずクエリで実値取得**。

**未対応(要kim判断)**: 自社顧客19e600da残り55件は送信者が顧客email未登録で自動再attribute不可(DRY実測0)。blind detachはノイズ化のため保留。正攻法=主要客先email(umetsu@green-energy.co.jp等)を顧客レコードに登録→再マッチ(客先↔顧客の対応確認が要る)。A適用で今後の再発は無し。
- 配信停止UX: `sendUnsubscribeRequest`(List-Unsubscribe送信)は従来unsubscribed_at未設定=表示維持だったのを、送信後に非表示化(未マッチ→配信停止済)へ変更。ticket.co.jp(UNDERTALE)はドメインブロックで4件非表示化済。

関連: [[project_aujust_sales_automation]] [[project_aujust_feedback_intake]] [[feedback_codex_windows_sandbox_bug_use_wsl]]
