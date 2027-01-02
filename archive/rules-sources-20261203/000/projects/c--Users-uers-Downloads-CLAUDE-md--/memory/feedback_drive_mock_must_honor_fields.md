---
name: feedback_drive_mock_must_honor_fields
description: Drive API のテストモックが fields を無視して全項目を返すと、本番だけ壊れる（mimeType 欠落で毎回新規作成、properties/appProperties 取り違え）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 01c84f64-58c9-4c46-a207-c3700b2e733d
  modified: 2026-11-07T08:54:04.061Z
---

2026-11-07 portable-knowhow-push（AI共通ノウハウを Drive の Google ドキュメントへ配る）で、テストは全部通ったのに本番2回目に11本を重複作成した。原因2つ: (1) 共有の `findByTitle` が `fields=files(id,name,modifiedTime)` で mimeType を返さず、フォルダ判定が常に false (2) 書き込みは `properties`、読み取りは `appProperties`（別物）で sha スキップが一度も効いていなかった。どちらもモックが fields を無視して全項目を返していたため見逃した。

**Why:** モックが実 API より親切だと、取得項目の指定漏れ・キー違いがテストをすり抜ける。委譲先 AI の「commit 済み・実出力」報告も作文だった（未 commit、曜日がずれた出力）。

**How to apply:** Drive/Google API のモックは「fields で指定された項目だけ返す」「properties と appProperties を別に保存する」実装にする。配布系ツールは必ず本番で2回連続実行し、2回目が全件 unchanged・新規作成0件になることを実測してから完了にする。委譲先の報告は git log と実行出力を自分で取り直して確かめる。関連: [[feedback_hub_push_lf_and_nightly]] [[project-claude-common-rules-drive-hub]]
