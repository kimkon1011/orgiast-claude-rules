---
name: project_case_folder_lifecycle_rule
description: 案件PJフォルダ(制作フォルダ)の置き場所ルール。未受注=1project/00アプローチリスト、受注=1project直下、納品完了＋全タスク完了=03client2/<クライアント名>/。営業アプリ・制作アプリ両方で自動化する（2026-10-07 kim決定）
metadata:
  node_type: memory
  type: project
  originSessionId: 26c26337-efc9-47e6-b9ff-4aff1ff6ba91
  modified: 2026-10-07T06:07:45.790Z
---

kim 2026-10-07 決定。案件の PJ フォルダ（制作フォルダ）は マイドライブ直下に作らない。

| 状態 | 置き場所 | フォルダID |
|---|---|---|
| 未受注（見積・提案中） | `1project/00アプローチリスト` | 0B4U7jwDkjHb_b2lsa1lFLUZZTkE |
| 受注 | `1project` 直下 | 0B4U7jwDkjHb_NkNnVXVwYW5vbUE（resourcekey=0-TfH7Sw-wfGMmssXCNrwu9Q） |
| 納品完了＋全タスク完了 | `03client2/<クライアント名>/`（無ければ作る） | 0B4U7jwDkjHb_Z2Itbm96SW9nTWc（resourcekey=0-DFD3xWH-8HUK_gaiTHKgpQ） |

**Why**: aujust の createEventProjectAssets（src/lib/event-master-sheet.ts）が PJ フォルダをマイドライブ直下に作っていた（2026-10-07 ミレーヴ案件 PJ 261104MRV で発覚、手動で 00アプローチリストへ移動済み）。

**How to apply**: 営業アプリ（aujust-sales-automation）と制作アプリ（ブース制作アプリ）の両方で、作成時の親フォルダを状態に応じて決め、受注・完了の状態遷移で自動移動する。旧フォルダ（0B…）は resourcekey 付きなので Drive API 呼び出し時は X-Goog-Drive-Resource-Keys ヘッダが要る場合がある。クライアント名フォルダは表記ゆれに注意（[[project_booth_app_link_exact_match_risk]]）。
