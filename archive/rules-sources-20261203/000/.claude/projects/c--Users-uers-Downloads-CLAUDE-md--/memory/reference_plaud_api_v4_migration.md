---
name: reference_plaud_api_v4_migration
description: Plaud は 2026-11 にアカウントを 4.0 へ移行し旧 /file/* API が status=-1800907 を返す。v4 は /file-app/v4/*
metadata:
  node_type: memory
  type: reference
  originSessionId: bbe56efd-f5fa-484d-88dd-333c66ca7717
  modified: 2026-11-20T06:47:02.473Z
---

- 症状: 旧 `/file/simple/web` `/file/detail/<id>` `/file/temp-url/<id>` が HTTP 200 + `status=-1800907 "Account migrated to 4.0"`。plaud-to-tldv と案件情報ハブの Plaud 取り込みが 2026-11-19 から全停止した。
- v4: `GET /file-app/v4/recordings/all`（cursor）／`GET /file-app/v4/files/detail/{of_<id>}`（objects[].object_type: TRANSCRIPT/AUDIO_TRANSCODED/AUDIO）／`POST /file-app/v4/files/content/url`（content_ids→url_map）。
- 根拠は公開実装の massive-value/plaud-tools#250、riffado/riffado#328。対応 PR は kimkon1011/orgiast-claude-rules#2467（2026-11-20）。
- 残課題: v4 の音声署名URLは HEAD で 403、音声中継（proxyBase）は旧API固定 → tl;dv への音声投入には中継の v4 対応が要る。

**Why:** 「fetched 0」は認証切れではなく API 世代切替だった。ログの status 値を最初に見る。
**How to apply:** Plaud 系が止まったら、まずログで -1800907 を grep する。関連: [[comms-hub-sync]]
