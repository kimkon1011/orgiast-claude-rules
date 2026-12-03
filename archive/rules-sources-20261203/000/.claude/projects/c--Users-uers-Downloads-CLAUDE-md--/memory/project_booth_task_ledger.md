---
name: project_booth_task_ledger
description: ブース制作アプリ 統合タスク台帳(Claude_タスク台帳) — 7系統のタスクを1枚に統合し、AIが1件ずつ実行、userが修正指示で再生成させる
metadata: 
  node_type: memory
  type: project
  originSessionId: 24434578-4e9c-4f85-9a95-baeee576da2b
  modified: 2026-09-02T08:21:50.351Z
---

ブース制作アプリの**案件別残タスクの正本** = 実施計画書内シート `Claude_タスク台帳`（実装 `src/TaskLedger.js`、仕様は同アプリ CLAUDE.md §3.2）。2026-09-02 本番稼働開始。

**なぜ作ったか**: タスクが7系統(master工程/メール/議事録の宿題/書類更新/確認シート/資料チェック/手配物/提出書類)に散っていて、user が案件のヌケモレを1箇所で見られなかった。kim の要望は「統合して管理 → user がヌケモレを見る → AI が1件ずつ実行 → その結果を user が修正して反映」のループ。

**確定した運用方針（kim 選択・2026-09-02）**
- 台帳は各案件の実施計画書に置く（他の `Claude_*` シートと同じ場所）＋案件一覧SSに全案件ロールアップ `🧭タスク台帳(全案件)`
- **夜間(22:00〜05:00)に「下書きを作るだけ」の生成系だけ自動実行。外部へ送信する機能(アサイン依頼送信・購買部への手配依頼)は user のチェック必須**

**設計の要点（壊さないこと）**
- 重複キー = `発生源 + '|' + 正規化タスク名`。**行は絶対削除しない**。`状態` が `完了`/`不要`/`要人手` の行と `修正指示`/`実行結果`/`失敗回数` は sync が絶対に書き換えない
- `修正指示` 列 → `ClaudeClient_setExtraInstruction` で全生成プロンプト末尾に追加指示として乗る（`finally` で必ず clear）。これが「user が直して反映」の唯一の汎用経路
- 失敗は自分でリトライせず `失敗回数` 3 回で `要人手`（無人ループの暴走防止 / [[feedback_unattended_loop_needs_failure_cutoff]]）
- 実装は全部 Codex へ委譲、監督は設計・レビュー・実機検証のみ（[[feedback_delegate_implementation_to_codex]]）

関連: [[project_booth_exec_panel_percase]] [[project_booth_master_integration]] [[feedback_gas_six_minute_budget_split]]
