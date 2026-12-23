---
name: feedback-case-handoff-false-bind-and-409-block
description: case-handoff は案件名「Reブース」だけの案件(C0042〜C0047)に誤紐付けし、キュー先頭の1件が409だと全件止まる。flush 前に case-binding と case-queue を確認する（2026-10-29 実測・未修理）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5aa8c54a-cfae-41cb-a023-0b25aa4adc93
  modified: 2026-10-29T13:07:32.760Z
---

2026-10-29、C0039 の引き継ぎで `case-handoff.mjs flush` が HTTP 409 で失敗し続けた。原因は2つ。

1. **誤紐付け**: 案件カタログの C0042・C0043・C0045・C0046・C0047 の名前が「Reブース」だけなので、会話に「Reブース」が出ただけで UserPromptSubmit hook がセッションを5件に自動で紐付けた。放置すると無関係な案件ログに会話全文が保存される
2. **先頭ブロック**: `drain()` はキューを名前順に処理し、1件でも 409 だと throw して残り全部が止まる。別セッションの `260430EIG-acf493cf…json` が先頭で 409 を返し、C0039 まで届かなかった

**Why:** 引き継ぎが「保存済み」にならず、別席の `/case-resume` が古い STATE を読む。誤紐付けは情報の混入。

**How to apply:**
- flush の前に `~/.claude/case-binding/<session>.json` の cases を見て、意図しない案件 ID を外す（cursors が無い案件はまだ送られていない）
- 409 が続くときは `~/.claude/case-queue/` の先頭ファイルを一時退避して対象案件だけ flush し、終わったら元に戻す
- 恒久修理（別セッションで Codex に委譲）: detectCases が汎用名（1語・複数案件で重複する名前）に反応しないようにする／drain を「409 の1件はスキップして続行・エラー記録」にする

関連: [[feedback_kim_operates_all_seats]]
