---
name: feedback-dedupe-outreach-list-before-bulk-send
description: 一括送信の前に、送り先リストを会社名の正規化＋ドメインで重複除去し、既送リストとも突き合わせる。記録の No 単位の二重送信チェックでは同じ会社を防げない
metadata:
  node_type: memory
  type: feedback
  originSessionId: e50bea8a-a15b-4433-97da-17f90a185578
  modified: 2026-11-19T03:47:06.593Z
---

2026-11-19 飲食×AIピッチ第2便で起きたこと:
- Codex が区分別に3本で集めた120社に、同じ会社が別 No で重複して入っていた。重複は22行で、うち9行は第1便と同じ会社だった。
- その結果、エー・ピーホールディングスとポトマックへフォームが2通ずつ送られた。ゼットンも2通目が届いた可能性がある。
- 送信記録は No 単位で二重送信を防ぐ作りだったため、別 No の同じ会社は止められなかった。

**Why:** 社外への二重送信は取り消せず、相手の印象を悪くする。調べ物を並列で走らせると、同じ会社が別々に拾われやすい。

**How to apply:**
- 一括送信の直前に、会社名を正規化したもの（株式会社などを除く）と、フォームURL・メールのドメインで重複を除く。
- 過去の便・メールの送信済み（SENT）とも突き合わせ、重複が0件であることを送信開始の条件にする。
- 調査を並列で頼むときは、互いの結果を除外リストとして渡すか、統合してから重複除去する。

関連 [[feedback-check-sent-before-send-parallel-sessions]] [[project-cheap-code-worker-ran-bulk-send]] [[feedback-outreach-list-urls-must-be-http-verified]]

## 索引の要約
- 第2便で同じ会社が別Noに入りエー・ピーHD等へ2通（2026-11-19）
