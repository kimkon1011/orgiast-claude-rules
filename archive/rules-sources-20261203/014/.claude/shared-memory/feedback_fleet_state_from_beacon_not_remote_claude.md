---
name: feedback_fleet_state_from_beacon_not_remote_claude
description: 他PCの状態はビーコン(fetchBeacons の steps)で判定し、受信側Claudeの Read/Glob 自己申告を鵜呑みにしない。「指示が来ていない」は配布経路(converge)を見るまで不達と断定しない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 064d2478-12c9-4392-bba5-66b2d8885749
  modified: 2026-10-13T01:13:32.692Z
---

他PCで機能が効いているか・指示が届いたかは、fleet-beacon.mjs の fetchBeacons（各PCの converge steps。mobile-standby は「待機数/目標」付き）で判定する。受信側 Claude の自動返信は Read/Glob/Grep しか使えず、Glob が20秒でタイムアウトして「拡張未導入」と誤報告した（2026-10-13 作業用011。実際はビーコンで待機4/3で稼働中）。

**Why:** 作業用011 の「スマホ用セッションの指示が来ていない」調査で、①指示は pc-map の重複ラベル cr-PC 宛てで未配達（PR #751 で宛先自動解決＋poll実績なし宛先は拒否）②機能自体は converge で既に配布・稼働していた。受信箱だけ見て「来ていない」と答えた011側と、011の誤報告を信じた監督の両方が誤った。

**How to apply:**
- 他PC状態の一次ソースは `fetchBeacons` → steps。自己申告は補助。
- 全PC配布物は fleet-mail で配らず converge に載せる（既定ルール）。「届いたか」は受信箱＋ビーコンの両方で答える。
- fleet-mail 宛先は poll 実績のあるラベル。pc-map の同一 hostname 二重登録はテストで落ちる（PR #751）。
- 関連: [[feedback_health_signal_is_self_report_not_exit_code]]
