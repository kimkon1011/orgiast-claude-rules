---
name: kim-silence-1h-push-notify
description: 承認待ちでkimからセッションへの返事が1時間来なければ、PushNotification（スマホ通知）で毎回知らせる。Discord DMは組織ルール16で禁止なので使わない（kim 2026-11-12）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 16930ded-ed55-4f8a-82af-73e4eb92d93b
  modified: 2026-11-12T05:40:24.823Z
---

承認待ちのとき、kim からこのセッションへの返事が1時間来なければ、そのたびに PushNotification（status: proactive、200字以内、何に返事すればよいかを1行で）で知らせる。見張りの cron の指示文に、この条件と送る文面を入れておく。

**Why:** kim から「金からの連絡が1時間こなくなったらDMで都度プッシュして」と依頼された（2026-11-12、TOE 案件）。ただし kim 宛ての Discord DM は組織ルール16で全面禁止なので、Remote Control 経由でスマホに届く PushNotification で代わりに知らせる。
**How to apply:** ターミナルを見ている最中は PushNotification が「Not sent（画面に出ているため重複）」になるが、これは正常。席を外していれば届く。Discord DM・kim-inbox への積み上げで代わりにしない。関連: [[customer-reply-not-blocked-by-internal-check]]
