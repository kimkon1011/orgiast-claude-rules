---
name: feedback-verify-must-measure-the-producers-model
description: 常時赤の整合チェックは、データではなく検査側が生産側と別のモデルを測っていることを先に疑う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: cd30fb2e-66e8-46e5-95e6-ca6e4cc8a3ef
  modified: 2026-08-27T18:45:42.095Z
---

整合チェック（verify / assertion / nightly の健全性検査）が長期間ずっと赤いとき、**データを直そうとする前に「検査が生産側と同じモデルを測っているか」を確認する**。生産側のコードを読んで、検査が仮定している 1:1 対応が本当に実装の設計なのかを突き合わせる。

**Why:** aujust の `Verify sheet ↔ DB integrity` は 8/25 以降 `DB MISSING: 48` で毎晩赤く、`missing` を 0 にする作業として引き継がれていた。実際は `import-from-deal-info-sheet.ts` が**行を自然キー(会社名+案件名)で集約して 1 グループ = 1 deal** を作り `sheet_row_id` にはグループ最小行の行番号だけを刻む設計で、**グループ最小行以外の行・除外行・プレースホルダ行には設計上その行番号の deal が存在しない**。つまり missing=48 は正しい状態を「不整合」と呼んでいただけで、データをどう直しても 0 にはならなかった。同じ理由で「E列URL mismatch 1183」も、行ごとの比較 + `new Map()` の重複キー後勝ちで判定自体が無意味だった（2026-08-28 / PR #88）。

**How to apply:**
- 「missing を 0 にする」を要求として受け取っても、まず生産側（importer / writer）の識別子の刻み方を読む。行番号・配列 index・順序依存キーは挿入で陳腐化するので識別子として信用しない。安定 uid があるならそちらで検査する。
- **検査と生産で分類ロジックを共有モジュールに切り出す**。片方だけ規則が変わって再発するのを構造的に防ぐ（`src/lib/deal-info-row-classify.ts` を importer と verify の両方が使う形にした）。
- 「正当に失敗する行」を除外するときは、除外した件数と内訳をログに必ず出す（「グループ最小行でない行: 19」等）。黙って通すと次の人が同じ再調査をする。[[feedback_distributed_tooling_silent_noop]]
- 既に別経路（importer の Discord 通知など）で鳴っている異常を、nightly の exit code でも二重に赤くしない。常時赤は「誰も見ない」に劣化する。[[feedback_notifications_must_carry_new_information]]
- 関連: [[project_ankenlist_gas_command_queue]] [[project_aujust_ankenlist_deletion_sync]]

## 索引の要約
- 行番号は識別子にならない。missing=48 は設計上正当だった(PR #88)。分類は生産側と共有モジュール化
