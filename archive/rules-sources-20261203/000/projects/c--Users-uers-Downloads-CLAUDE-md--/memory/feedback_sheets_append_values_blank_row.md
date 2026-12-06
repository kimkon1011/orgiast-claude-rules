---
name: feedback-sheets-append-values-blank-row
description: Sheets の append_values は途中に空行がある表だと末尾ではなく最初の表の直後に挿入する。無人ジョブは最終行を数えて update_values で書く
metadata:
  node_type: memory
  type: feedback
  originSessionId: 70d99c97-7728-4d2f-b7a0-f993672ab308
  modified: 2026-11-10T10:29:02.884Z
---

Google Sheets の append_values（Sheets API の values.append）は、範囲内の「最初の表」を検出してその直後に追記する。途中に空行で区切った見出しブロックがあるシートだと、末尾ではなく上の方（例: 5行目）に差し込まれ、既存の施策ログ等を押し下げる・上書き修復の連鎖を招く。

**Why:** 2026-11-10、AEO月次 routine のテスト実行で append_values(range A1) が5〜9行目に挿入し、routine が自力修復を3回重ねて台帳を一時的に崩した（最終的に欠損なしを読み戻しで確認）。

**How to apply:** 無人ジョブ・routine で台帳に追記するときは、get_values で全範囲を読み、配列長 N を最終行として update_values で A{N+1} 以降に書く。append_values と行削除は許可ツールから外し、想定外の位置に入ったら修復せず報告させる。関連: [[project-orgiast-aeo-geo]]
