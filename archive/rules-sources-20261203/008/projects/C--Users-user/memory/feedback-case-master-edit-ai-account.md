---
name: feedback-case-master-edit-ai-account
description: 案件一覧マスターを AI が編集する時は seisaku-team@ ではなく「AI用の長い文字列の Gmail」で（kim 2026-11-10）
metadata:
  node_type: memory
  type: feedback
  originSessionId: d8c70cfe-87cc-49f9-a900-c2be4aa399ef
  modified: 2026-11-30T14:18:39.531Z
---

案件一覧マスターに seisaku-team@orgiast.jp の編集権限は付けない。AI が編集する時は、過去に作った「長い文字列の AI 用 Gmail アドレス」に編集権限を付けて、その名義で編集する。

**Why:** seisaku-team@ は人も AI も使う共有アカウントなので、変更履歴で誰が編集したか分からなくなる（kim 2026-11-10、佐藤さん経由の返信）。
[REDACTED]

- 2026-11-30 kim 承認（「1可」）で orgiast-weekly-bot SA をマスター（14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY）の writer に変更し読み戻し済み。seisaku-team@ は writer だがオーナー設定で共有変更不可 → `node tools/drive-share.mjs --id <ID> --to <mail> --role writer --as kim@orgiast.jp`（DWD）で通った。SA 鍵は未だ user-PC に無い。

## 索引の要約
- seisaku-team@ に権限を付けない。アドレスは未特定（kim 2026-11-10）
