---
name: project_beeper_gateway_tailscale_logged_out
description: 他PCから kim-PC の Beeper 中継(23380)に届かない主因は kim-PC の Tailscale ログアウト（11/28確認）。kim-PC 上の自動返信は localhost:23373 直結で影響なし
metadata:
  node_type: memory
  type: project
  originSessionId: c3166d90-1441-4cc3-84d8-2729c275fa82
  modified: 2026-11-27T20:02:57.517Z
---

2026-11-28 05:00 JST 実測（セッション c3166d90、報告 C:\Users\uers\gb-reports\trial-dm-enable-1128\REPORT.md）:
- kim-PC の `tailscale status` = Logged out。Tailscale NIC は 169.254.83.107（APIPA・NoTraffic）。転送 `wt-beeper-gw/tools/beeper-gateway-forward.py` は拒否しか記録しないが、他PC由来の記録は0件。
- 000KimPC は自PCで 192.168.0.3（有線・旧 playbook の .4 は古い）/192.168.68.57（Wi-Fi・転送の許可元外）/172.24.192.1/169.254.83.107 に解決。
- kim-PC 上の discord-beeper-autoreply は beeper-gateway.json が無いので localhost:23373 直結。#2944 は nightly-repo に入っており本番タスクは5分毎に稼働（dm learning Error 15件で LastTaskResult=1 だが返信には無影響）。

**Why:** 018 等からの dry-run が `000KimPC:23380 unreachable` で失敗した原因調査の結論。
**How to apply:** 他PCから Beeper が使えない時は、まず kim-PC の Tailscale ログイン状態を確認（再ログインは kim 本人の承認が要る）。それまで Beeper を使う作業は kim-PC 上で回す。加藤愛さんは 11/7 退職（社員名簿の退職フォーム）。
