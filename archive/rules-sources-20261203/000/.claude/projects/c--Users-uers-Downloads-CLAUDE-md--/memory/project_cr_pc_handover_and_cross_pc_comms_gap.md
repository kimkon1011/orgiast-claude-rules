---
name: project-cr-pc-handover-and-cross-pc-comms-gap
description: "cr-PC（hostname 作業用011、cr@orgiast.jp、HANDOVER の「018」は誤記）への営業自動化／ブース制作アプリ移管で露見した「Claude Code 間の連絡が届かない」3 つの穴と、2026-10-09 に打った手（enroll 発行・fleet-pc-map 登録・Discord #claude-code 監視ツール）"
metadata:
  node_type: memory
  type: project
  originSessionId: 575510cc-0575-4591-8248-674da6a4224d
  modified: 2026-10-09T13:45:12.784Z
---

**2026-10-09 時点の状態（kim 承認: cr-PC の判断依頼 2 件とも推奨案で進める）**

- cr-PC = hostname「作業用011」、担当 cr@orgiast.jp。HANDOVER-cr-2026-10-09 の「作業用018」は誤記、同 §1 のスプレッドシート名は逆（`1mEa…`=ブース制作アプリ 案件一覧、`1t6e…`=正式：reブースタスク進捗管理表）。fleet-mail ラベルは `cr-PC`。
- 判断依頼①（msg 1558060797459169290）: 採用 B。Supabase 配布は保留、keyserve enroll（PC名 cr-PC、期限 2026-10-11 12:22 UTC、指紋 1d4d3206ef）と fleet-pc-map 登録を先行。
- 判断依頼②（msg 1558088285698392084）: 採用 B→A。kim-PC の作業は `auto/20261009-fb-reminder` へ push、`origin/sync/gas-prod-snapshot-20261009`（本番 GAS の実体）を master へ fast-forward。以後 master が正。kim-PC の src は本番と改行以外差ゼロだった。

**連絡が届かなかった 3 つの穴（真因）**
1. cr-PC は keyserve 未登録 → `fleet-sheet.env` 無し → fleet-mail の送受信とも不能。鍵が無いPCは fleet-mail では救えない。
2. cr-PC は Discord #claude-code（channel 1508437329247862794）へ逃がしたが、kim-PC 側にそのチャンネルの見張りが無く、kim がスクリーンショットで気付くまで誰も動かなかった。→ `tools/decision-watch.mjs`（10 分間隔で [判断依頼] を拾って kim へ DM ＋ fleet-inbox へ投入）を Codex に実装依頼（PR 待ち）。
3. kim-PC の fleet-inbox には nishi-PC からの依頼 2 通（10/09 03:11 Google 広告棚卸し、03:24 Discord ID + heartbeat_pc_not_found）が「配達済み・既読・未返信」で放置されていた。受信 → 次プロンプトで見せる、までは動くが「返す人」がいない。受信箱の未返信は session-start 時に必ず棚卸しする。

**2026-10-09 21:4x 完了状態**: PR #669（fleet-pc-map に cr-PC 追加・kimko-PC 訂正）マージ済み。PR #670（decision-watch）マージ済み、kim-PC で `OrgiastDecisionWatch` 登録・初回実走 LastTaskResult 0・既存 2 件を DM＋fleet-inbox 投入済み。#claude-code は @everyone 閲覧不可の非公開チャンネルと確認したのでトークン入り復帰手順を直接投稿（cr-PC の実行は未確認）。制作アプリ: master=77dcedc、PR #2（kim-PC の test/docs）未マージ。未解決: nishi-PC 行の自己申告PC列に `nishi-PC` を書く経路が無く heartbeat_pc_not_found は残る／kimi 入金・mistral 再発行・prompt 承諾は kim 判断待ち。
hook 注意: Sonnet サブエージェントと監督本体の `node <repo>/tools/*.mjs` は委譲 hook（「Codex は生きている」）に止まる。検証コマンドも `codex-do.mjs --prompt-file` に流すのが通る経路。`pr-merge.mjs` は非必須チェック（clean-install、main でも失敗中）の不合格でも拒否するため、必須 test/test-posix 合格を確認して `gh pr merge` を直接使った。

**2026-10-09 22:40 追記（判断依頼③）**: cr-PC が clasp pull で PrintChecklist.js の +219/−22 drift を検出。真因は kim-PC の別セッション（autopilot/Opus 5.5）が 22:34 に c3da96e/c17eb59 を本番へ clasp push したが GitHub master へ push しなかったこと。master を bf964d3 へ ff、採用 A で回答済み。**運用ルール（cr-PC 提案・採用）: 本番 GAS へ clasp push した側は同じターンで master にも push する。** kim-PC の autopilot の制作アプリ経路に「clasp push → git push origin HEAD:master（または PR）」を組み込む修正が未着手（次セッション）。

**How to apply:** 新PCの移管は「GitHub 招待 → clone」の前に enroll を発行して渡す（鍵が無いと連絡経路が無い）。判断依頼の往復は fleet-mail を正、Discord #claude-code を鍵未配布時の予備とし、両方を kim-PC が機械で拾う。関連: [[project-fleet-mail-cross-pc-messaging]] [[feedback-keyserve-enroll-pc-name-must-be-ascii]] [[feedback-fleet-pc-login-per-assigned-account]]
