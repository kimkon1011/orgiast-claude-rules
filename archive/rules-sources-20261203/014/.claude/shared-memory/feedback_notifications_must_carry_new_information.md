---
name: feedback-notifications-must-carry-new-information
description: "定期通知は「毎回同じ内容」になった時点で無価値。no-opは送らず、恒常アラートを黙らせる時は\"沈黙=正常\"の誤読を防ぐ記録を残す"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 34d4af3c-7beb-4ebf-81b2-d430a8035e4f
  modified: 2026-08-27T08:03:38.764Z
---

kim「この2つの通知はあまり意味をなしていないから、止めようか」(2026-08-27。案件一覧同期の🚨中止通知と Claude Mobile 日次ダイジェスト)。

**Why:** 通知の価値は「前回と違うこと」を伝える点にしかない。①no-op通知（"0セルを更新しました" / "保留 reply: 0件"）は毎回同じで読む理由が無い ②恒常的に発動しているガードのアラートは、直るまで毎晩同じ文面が飛び続けて他の本物のアラートまで埋もれさせる。どちらも「増やす方が親切」に見えて、実際は通知全体の信頼を削る。

**How to apply:**
- 定期処理に通知を足す時は最初から **「変化があった時だけ送る」** を既定にする（更新件数0・エラー0なら送らない。ログには残す）。
- すでに鳴り続けているアラートを止める時は3点セットにする: ①送信を止めても `console.error` / ログは残す ②`XXX_ALERTS=1` のような env で復活できるようにする ③**「沈黙＝正常ではない」ことを memory と PR 本文に明記する**（黙らせた時点の実測値も一緒に。例: 重複uid=64件で削除同期は止まったまま）。止めっぱなしで忘れると、後から見た人が「アラートが無い＝健全」と誤読する。
- 状態を見る代替経路（GHAログ / `--dry-run` の再現コマンド）を同時に書き残す。通知を消すだけで観測手段まで消さない。

関連: [[project_aujust_ankenlist_deletion_sync]] [[project_claude_mobile]] [[feedback_critical_event_dual_notify]] [[feedback_delegation_paths_fail_silently]]

## 索引の要約
- no-op通知禁止。黙らせる時は"沈黙=正常"の誤読を防ぐ記録を残す
