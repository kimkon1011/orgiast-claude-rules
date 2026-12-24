---
name: project-nextforward-minpaku
description: NEXTForward(民泊)の経営データ源と現状。「新【NF】民泊価格自動化」Sheet が一次ソース。6ヶ月連続 月-150万前後の赤字、トライアングル稼働率0%
metadata: 
  node_type: memory
  type: project
  originSessionId: 03636da3-d2bd-4e22-80f7-e3792584e552
  modified: 2026-11-21T07:18:15.671Z
---

NEXTForwardグループ会社＝民泊運営（メルシアター鈍色の風 / TRIANGLE全棟貸切、大阪）。[[user-orgiast-group-profile]] の4社目。

**一次データ源**: 「新【NF】民泊価格自動化」Sheet `1YLBuZmKN-GScupQj7LSviMiQIgyQoZtAWLhcKV2-Hdg`（owner seisaku-team@orgiast.jp）。GASで毎日6:00 JST自動更新（Beds24連動価格自動化）。タブ: 設定 / 売上ダッシュボード / メッセージテンプレ 他。
- 売上ダッシュボードに当月実績・過去6ヶ月推移（売上/コスト/粗利/達成率/稼働率/宿泊数）+ 自動算出の「今週の利益最大化TOP3施策」あり
- propertyID: メルシアター Beds24=209068 / トライアングル=264475
- 通知: airb-manager@orgiast.jp + Discord Webhook（週次TOP5配信用、ch 1509733889382551742）
- 価格設定: メルシ上限¥10,000・トラ上限¥15,000・最低¥4,000・金土祝1.5倍・特別日2倍。早期予約割引10%(60日前、社長指示2026-05-28)

**チェックイン案内の確認経路（2026-11-21 実測）**: 民泊接客は Discord「民泊接客グループ」ch `1382814215013793943`（Mie Nagasawa が「案内受取確認できていない」と報告、宿泊者名簿の入力はフォーム自動通知 bot が投稿）。宿泊者名簿 Sheet `18yepM-zIhhiF6tKubm_RBfpdPV97CoLr1DdsRadCvVY`（部屋別タブ: TRIANGLE / room902 等。A=タイムスタンプ, C=宿泊者氏名, F=案内受取アドレス）。名簿は案内**受取先を聞く**フォームなので、名簿入力＝案内受取の証拠にはならない（受取の直接証拠は Beds24/OTA のゲスト返信）。

**経営上の重大事実（2026-06時点）**: 粗利が6ヶ月連続マイナス（月-107万〜-178万）。当月2026-06は粗利-¥1,734,337/達成率-578%。**トライアングル稼働率0%**、メルシ75%。シート自動TOP3(値上げ系)を全部実施しても粗利見込-¥126万＝価格施策だけでは黒字化不能。コスト構造見直し/トラ契約見直し・縮小・撤退の経営判断が要る。

**Why:** 4社横断の日次TOP3([[project-orgiast-100oku]]系)を出す際、NFはデータ源ゼロと誤認しがちだが実は最大の出血源。必ずこのSheetを見る。

**How to apply:** 4社網羅の経営分析・日次TOP3生成では当Sheetの売上ダッシュボードを読む。赤字止血はkim個人の意思決定タスク。

## 索引の要約
- 赤字継続 [[project_nf_minpaku_occupancy_history]]
