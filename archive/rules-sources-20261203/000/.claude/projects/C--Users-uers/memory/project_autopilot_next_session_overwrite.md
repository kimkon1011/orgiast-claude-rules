---
name: project_autopilot_next_session_overwrite
description: autopilot が next-session.md を丸ごと上書きし他セッションの【夜間】TODOを消す（11/25 実測）。消えた項目は kim-inbox info に退避
metadata:
  node_type: memory
  type: project
  originSessionId: 0066b755-fb03-4a6c-ba84-ecc7378ecd39
  modified: 2026-11-28T18:17:39.322Z
---

2026-11-25 22:1x、無人セッションが読んだ直後に next-session.md が autopilot 形式（「# autopilot 引き継ぎ」）で丸ごと上書きされ、残TODO の【夜間】3件（rescue ブランチ2本のレビュー、kim-inbox 重複 dedupeKey 調査）が消えた。無人セッションは next-session.md を編集できない（権限拒否）ため、kim-inbox info ki-20261125131058-2f9a に退避した。

**Why:** 引き継ぎの正本が上書きされると夜間作業が黙って失われる。
**How to apply:** 対話セッションで ki-20261125131058-2f9a の4件を next-session.md に戻し、autopilot の書き込みを追記型に直す件を Codex に回す。kim-inbox の info 本文に「〜してください」と書くと ask に誤昇格する → `--force-kind` を付ける（[[project_morning_batch_20261125]]）。

**再発 2026-11-26 23:48**: 同じく丸ごと上書きされ、夜間TODO 2件（11/27 rotate 確認・tmp 残置確認）が消えた。ki-20261126151026-02e1 に退避。修正は未着手のまま。

**再発 2026-11-29 03:1x（3回目）**: 提案ブロック（model-scout-61b6f628db1db0b63f30）と cheap-code の残TODOが消えた。ki-20261128181533-f257 に退避。3回目なので仕組みの修正（追記型）を最優先の対話/夜間目的にする。

同セッションで神原さん11月給与を照合: 1,231円×80h(10日×8h)=98,480円で一致（ki-20261125131001-97e4）。引き継ぎの「日別空欄」は誤り。
