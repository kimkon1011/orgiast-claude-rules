---
name: feedback-never-shrink-goal-pace-to-target
description: kim の目標（数・範囲）を文面・計画で勝手に縮めない。前提待ちで送信を止めるときは目標への影響と必要ペースを毎回数字で示す
metadata:
  node_type: memory
  type: feedback
  originSessionId: e50bea8a-a15b-4433-97da-17f90a185578
  modified: 2026-11-18T09:30:36.761Z
---

2026-11-18 飲食×AIピッチ（260430EIG）で起きたこと:
- kim の指示は「課題企業をとにかく集める」だった。Claude は社外文面を「Cafe 212（自社）1社＋あと2社」「第1弾1社・ほかは調整中」に縮めた。
- 飲食テーマの打診文30社分は 11/10 に完成していた。それを、LP（8sp.jp/food）差し替え待ちと 1社ずつ承認待ちで8日間送らず、送信は0社だった。
- エイト池永様から「課題企業1社では参加者にメリットがない」と懸念が出て、kim が激怒した。

**Why:** 目の前の部分最適で判断し、イベントの成功（顧客の目的）から逆算していなかった。部分最適とは、文面の整合、承認の通りやすさ、前提の完成、手元タスクの完了のこと。既存ルール（ONBOARDING 88行目）は文書だけで、止める仕組みがなかった。

**How to apply:**
- kim・顧客が示した目標は案件の GOALS に記録する。下げるのは kim の明示承認があるときだけ。
- 期日がある目標は、毎回の最終まとめに「目標 / 現状 / 期日 / 必要ペース」を出す。
- 前提待ちで送信を止めるときは、前提なしで出せる経路（Peatix を申込先にする等）を同時に出す。
- 遅れていたら、送信数・紹介・電話などの別経路を足して取り返す計画を出す。
- 仕組み化: goal-pace-gate と GOAL-SHRINK 判定を Codex に委譲した（2026-11-18）。

関連 [[feedback-outreach-list-urls-must-be-http-verified]] [[feedback-pitch-event-order-companies-before-students]]

## 索引の要約
- 飲食×AIピッチで課題企業を「1社＋2社」に縮め打診0社のまま8日停滞（2026-11-18 kim 激怒）
