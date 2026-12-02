---
name: project_daily_top3_billing_stop
description: 日次TOP3(orgiast-weekly-bot daily-top3)停止の2原因。11/25〜はGitHub支払い失敗、11/21〜24はAI空応答
metadata:
  node_type: memory
  type: project
  originSessionId: 4ec0dad1-989d-42bf-a195-dd3e273818bb
  modified: 2026-11-25T15:19:36.100Z
---

4社の日次TOP3（kimkon1011/orgiast-weekly-bot の daily-top3.yml）は 11/21 22:05Z から全失敗（2026-11-25 23:20 JST 確認）。
- 原因B（11/24 22:06Z〜、3秒で即死・ログ BlobNotFound）: preflight ジョブ注釈「The job was not started because recent account payments have failed or your spending limit needs to be increased.」。非公開リポジトリの Actions だけ停止（公開の orgiast-claude-rules の CI は動く）。kim の支払い判断待ち = kim-inbox ki-20261125141105-b8c5。
- 原因A（11/21〜11/23、3〜4分）: `[daily_top3] JSON parse failed ... line 1 column 1` ＝ AI 応答が空。修正は Codex の指示書 Downloads/codex-briefs/20261125-top3-v2.md、11/26 0:00 以降に auto-progress で再投入登録済み。

- 11/26 00:2x 原因Aの対応: draft PR kimkon1011/orgiast-weekly-bot#11（空応答時に http_status/finish_reason を出して RuntimeError、テスト9件追加・WSLで20件合格、Windows は google-auth 等未導入で未確認）。作業ツリー C:/Users/uers/scratch/orgiast-weekly-bot。このボットは Claude API（claude-opus-5）で動いており社内ルール違反。他AIの鍵がリポジトリに無いため切替は未実施 → Gemini へ切り替えるかを kim-inbox ask ki-20261125151920-d477 で質問中。マージは回答後。

**Why:** 即死・ログ無しの run は jobs の check_run annotations を見ると課金停止が分かる（log-failed では取れない）。
**How to apply:** Actions が数秒で失敗しログが無いときは最初に `gh api repos/<r>/check-runs/<id>/annotations` を見る。支払い・上限変更は Claude が操作しない。
