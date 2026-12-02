---
name: feedback_no_sample_notifications_to_humans
description: 人間のDMへ「見本」「疎通テスト」の通知を送らない。送るなら文面と実物の状態が一致するものだけ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9f2af44b-4174-4ed7-ab64-9a71b8218f32
  modified: 2026-08-28T09:26:49.229Z
---

kim の Discord DM に、通知経路の疎通テストや「今後こう届きます」という**見本**を送ったところ、2回とも文面と実物が食い違って kim が「おかしい」と指摘した（2026-08-28）。

1. `pull/1` を貼ったが #1 は Issue で PR ではなく **404**
2. 「緑の Merge を押してください」と書いた見本のリンクが、**1時間前に自分がマージ済みの PR** だった（Merge ボタンが無い）

**Why:** 通知の受け手は文面ではなく**リンク先の画面**を信じる。文面が指示している操作がリンク先に存在しないと、システムが壊れていると受け取られる（実際には壊れていない）。テスト投稿は消せない場所（DM は相手が Bot のメッセージを削除できない）に残り続けるので、ノイズとしても残る。

**How to apply:**
- 経路の疎通確認は**自分で読み返せる場所**（API のレスポンス、`list_messages` での読み取り）で完結させる。人間の DM を試し撃ちの的にしない。
- どうしても人に届く形で確認するなら、**リンク先の状態が文面と一致するものだけ**を貼る。「Merge して」と書くなら open な PR、「見て」と書くなら実在するページ。存在しない・状態が違う URL をダミーで入れない。
- 「今後こう届きます」の見本より、**最初の本物が届いた時に一緒に確認する**方が誤解が少ない。
- 同種の指摘を2回受けたら、その経路への試し送信自体をやめる。

関連: [[feedback_notifications_must_carry_new_information]]（no-op 通知を送らない）、[[project_feedback_intake_relay_loop]]、[[feedback_delivery_verify_real_render]]
