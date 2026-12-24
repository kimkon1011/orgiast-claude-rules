---
name: feedback_gtasks_tool_missing
description: Googleタスクの読み書きはGASコマンドキュー経由で動く。DWDスコープ登録をkimに依頼するのは誤り（不要）
metadata: 
  node_type: memory
  type: feedback
  modified: 2026-09-05T13:35:21.069Z
  originSessionId: 4579de19-accb-42c6-9f1d-c1e8258f1c5d
---

**Googleタスク（kim@orgiast.jp）の読み書きは、サービスアカウントの DWD ではなく GAS のコマンドキュー経由で行う。**`node tools/gtasks.mjs list --refresh` / `note <listId> <taskId> --text-file <file>` / `done <listId> <taskId>` が実データで成功することを 2026-09-03 に実測済み。

**Why**: Tasks API を SA で直接叩く実装（2026-09-04 PR #255）は `unauthorized_client` で必ず失敗する。DWD の許可スコープに `auth/tasks` が無いため。そこから「kim が Admin Console でスコープを追加するまで着手不可」と結論した無人セッションが 2026-09-04〜05 に複数あり（2026-09-05-1「楽天・ウォレット/金庫」、2026-09-05-2「外国人採用の人に連絡」など）、**実際には動く経路があるのに4日間タスクが1件も消えなかった**。DWD 登録を kim に依頼するのは不要な手作業依頼で、[[feedback_minimize_user_work_absolute]] 違反にあたる。

**動く経路（これを使う）**: GAS プロジェクト `kessan-link-importer`（scriptId `1_NlCRicJ0Zd_xC58rr9MBpQLv8rSYW0llLLJI6ewGn5M7oMS3JC4tRQ2`）が Tasks 高度サービスを kim 権限で持っている。Drive フォルダ `1grKtdl1DFcrQZLm766rgV079_IzLjav7` に `cmd_<id>.json`（`{"command":"...","args":[...]}` / text/plain / UTF-8）を置くと1分以内に実行され `result_<id>.txt` が返る。使える command は `dumpTasksToCache` / `completeTask` / `appendTaskNotes` / `insertTaskInList` / `deleteTaskById`。Drive 認証は `tools/lib/drive-auth.mjs`。詳細は [[feedback_gas_command_queue]]。

**How to apply**: 「Googleタスク消化」のセッションでは、`unauthorized_client` が出たら **DWD を疑わず transport を疑う**（キュー経由の実装になっているか）。`node tools/gtasks.mjs list --refresh` が通れば書き込みも通る。kim に Admin Console 操作を依頼してはいけない。タスク側に結果を書けないことを理由に「着手不可」で終わらせず、必ず note を残してから終わる。
