---
name: feedback-outreach-list-urls-must-be-http-verified
description: Codex/安いAIが作る配信先リストの連絡先URLは推測生成が混ざる。全件HTTP検証を完了条件に入れる
metadata:
  node_type: memory
  type: feedback
  originSessionId: e50bea8a-a15b-4433-97da-17f90a185578
  modified: 2026-11-17T10:30:38.350Z
---

2026-11-17 飲食×AIピッチの参加者案内先リスト（Codex 作成・「実在ページで確認」と指示済み）で、抜き取り6件中4件の問い合わせURLが 404（`/contact/` を推測で付けたもの）。1回目は北海道の大学の総合窓口112件で水増しもしていた。

**Why:** 送信時にエラーや誤送信になり、kim が「集まらなかった」の原因を後から発見する形になる。

**How to apply:** リスト作成の指示書には最初から「全URLをGETで検証（ソフト404含む）、URL検証列・検証日時列を付け、NG0件を完了条件」と書く。区分ごとの最低件数と地域条件も指示に入れ、受け取ったら監督が6件以上を curl で抜き取り確認してから報告する。関連 [[feedback-outreach-target-real-event-vendors]]

## 索引の要約
- Codex が /contact/ を推測生成、6件中4件404（2026-11-17 EIG）
