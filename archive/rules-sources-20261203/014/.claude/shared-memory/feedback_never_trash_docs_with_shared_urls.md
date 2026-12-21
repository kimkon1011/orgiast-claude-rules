---
name: feedback_never_trash_docs_with_shared_urls
description: 外部に渡したURLのDocをゴミ箱にするな／Drive MCPはuntrashもDoc本文編集も不可
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 7a8028f9-b5e5-43c9-9282-c5ae5ebfd9d3
  modified: 2026-08-28T10:19:37.131Z
---

成果物Docを版ごとに「新規作成→旧版をtrash_file」で作り直したら、kimが**山田さんに既に渡していたURL**がその旧版で、開くと「ゴミ箱にあります」になった（2026-08-28、万博イエメン館PR）。配布物は貼り替え不要にする原則（ONBOARDING §配布物・[[feedback_distributed_script_cache_and_versioning]]）に反する自爆。

**なぜ:** Drive MCP（claude.ai Google Drive コネクタ）には次が**無い**ことを実測で確認 —
- untrash / ゴミ箱から復元するツール（trash_file はあるが戻せない）
- 既存 Google Doc の**本文を書き換える**ツール（create_file=新規, update_file=title/parentのみ, copy_file=新id, share_file=email指定のみ／anyone-with-link不可）

trashした3つのうち2つ（初版）は get_file_permissions が「not found」＝APIから復元も参照も不可になっていた。1つはゴミ箱に残るが本文更新できないので中身は旧版のまま。

**How to apply:**
- 成果物Docは**最初から1本を正本**にし、URLを外部（山田さん等）に渡したら**絶対にtrashしない・作り直さない**。
- 本文を差し替えたい時、Drive MCPでは既存Docを編集できない → ①内容が固まってから1回だけ作る ②以降の修正は「kim/担当が同じDocを直接編集」or「差し替えテキストを渡してペースト」。新規Docを作ると必ずURLが変わる＝再配布の手間が出る。
- 版管理したいなら旧版はtrashでなく**タイトルに(旧)を付けて残す**（URL温存）。
- 共有は share_file が email/group 指定のみ。anyone-with-link は不可。社内配布は「作業ファイル」配下（社員グループ共有継承）に置けば syain@ で全社員が開ける。個人Gmail既定対策に /a/orgiast.jp/ 形式URLで渡す。

## 索引の要約
- Drive MCPはuntrashもDoc本文編集も不可。正本1本をtrashせず温存
