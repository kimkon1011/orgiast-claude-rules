---
status: PROMOTE
count: 5
name: feedback-case-master-edit-ai-account
description: 案件一覧マスターを AI が編集する時は seisaku-team@ ではなく「AI用の長い文字列の Gmail」で（管理者 2026-11-10）
metadata:
  node_type: memory
  type: feedback
  originSessionId: d8c70cfe-87cc-49f9-a900-c2be4aa399ef
  modified: 2026-11-10T00:51:36.688Z
---

案件一覧マスターに seisaku-team@orgiast.jp の編集権限は付けない。AI が編集する時は、過去に作った「長い文字列の AI 用 Gmail アドレス」に編集権限を付けて、その名義で編集する。

**Why:** seisaku-team@ は人も AI も使う共有アカウントなので、変更履歴で誰が編集したか分からなくなる（管理者 2026-11-10、佐藤さん経由の返信）。
**How to apply:** マスターの状態修正（例: 261102PAL パレスのキャンセル反映）を自動化する時は、AI 用アカウントの認証経路を使う。アドレスは 2026-11-10 時点で user-PC の memory・shared-memory・config・docs・Drive「ログイン情報」シートに見当たらなかった。管理者-PC への fleet-mail は権限の話なので seat-send-gate に止められた。2026-11-10 判明: アドレスは orgiast-weekly-bot@orgiast-100oku-analytics.iam.gserviceaccount.com（サービスアカウント）。佐藤さんがマスターのアクセス管理画面のスクショで提示した。同日時点では、マスター上の権限は「閲覧者」。鍵は GitHub kimkon1011/orgiast-weekly-bot の secret GOOGLE_SA_JSON_CONTENT にあり、user-PC の keyserve では配布されていない。マスターの一般アクセスは「リンクを知っている全員が編集可」になっていた。関連: [[project-satou-secretary-ledger]]
