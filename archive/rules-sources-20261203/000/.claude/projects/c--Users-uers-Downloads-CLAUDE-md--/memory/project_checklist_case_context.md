---
name: project-checklist-case-context
description: 当日チェックアプリ(?app=checklist)は 2026-10-04 から案件ごとの車両・駐車場・連絡先・勤務時間を実施計画書スタッフ表＋CaseConfig から出す。データの優先順位と、案件ごとの確定値の登録方法
metadata:
  node_type: memory
  type: project
  originSessionId: 48b4c6ed-35a6-480d-b5ce-3cf9159c4505
  modified: 2026-10-04T10:44:38.431Z
---

ブース制作アプリ 当日チェックアプリ（`Checklist.js` / `ChecklistCaseContext.js` / `ChecklistCaseConfig.js` / `StaffDrivers.js`、2026-10-04 kim 依頼で実装・本番反映済み）。

**データの優先順位**（`Checklist_getCaseContext(caseId, refresh)`）: CaseConfig（確定・`Checklist_CaseConfig` シート）> 実施計画書「スタッフ」シート（本番パート）> 搬入出計画 Doc > 搬入出計画シート「トラック判定」> 容積推定（`Phase2_VolumeCalc`）。推定のときは UI に「（推定）」と根拠 1 行を出す。

**実施計画書スタッフ表の構造**（C0040 で確認）: 見出し 2 行（row6 主な業務/名前、row7 TEL/手配状況/日付別 入時間・出時間）、名前列「不要」＝その車両は使わない、「？」「（要アサイン）」＝未決。下に「製作パート」（社内連絡先、連絡先列は LINE 名）と「主な業務（自動）」（原価用複製）の 2 ブロックがあり、当日連絡先には本番パートだけ使う。

**案件ごとの確定値の登録**: スマホの ⚙管理 → 案件設定 タブ（admin token 付き URL、`Checklist_getUrls().admin`）。または コマンドキュー `Checklist_setCaseConfigByQueue(caseId, {vehicles:["デュトロ"], parkingName, parkingNote, parkingUrl, directorName, directorTel, supervisorName, supervisorTel, meetingPoint, notes})`。未指定キーは保持。
**調査用**: `_debug_checklistCaseSources(caseId, rows)` で実施計画書のシート一覧と スタッフ/搬入出 シートの先頭 rows 行を dump。

**Why:** 定型文だけのチェックリストでは「どの駐車場へ」「誰に連絡」が出ず、施工手順書・搬入出計画が未生成の案件（C0040 など）では自動取得だけでは埋まらないため、人が 1 分で確定値を置ける層を足した。
**How to apply:** 当日の表示が違うと言われたら、まず `Checklist_getCaseContext(caseId, true)` を queue で叩いて `vehiclesSource` / `warnings` を見る。推定が間違っているなら CaseConfig を登録する（コードを直さない）。[[feedback_clasp_push_from_stale_staging_deletes_others]]
