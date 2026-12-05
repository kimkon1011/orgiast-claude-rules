---
name: project_kim_inbox_lock_bloat_recurrence
description: "kim-inbox 8,180件でロック5分超→車検監視など定期ジョブが「台帳が使用中です」で落ちる。11/24 応急済み、恒久修正は Codex 指示書あり"
metadata:
  node_type: memory
  type: project
  originSessionId: 3cee2639-a0d9-4444-8769-d235c08d88cd
  modified: 2026-11-24T20:33:18.506Z
---

2026-11-24 09:10〜09:55、`\OrgiastVehicleInspectionWatch` の LastTaskResult=1 は、kim-inbox のロック取得タイムアウト（`kim-inbox: 台帳が使用中です`）が原因だった。売却済みの車両を閉じる `closeKey` が try の外にあったため、処理全体が落ちていた。kim-inbox 直下の JSON が 8,180 件あり、`create()` がロックを持ったまま全件を読むので、`lost-prompt-scan.mjs` が約2時間ロックを占有していた。`.stale-*` のロックファイルが約50個残っていた。

応急処置: `kim-inbox.mjs --archive-closed --apply --older-than-days 1` で 6,315 件を保管庫へ移した（既定の3日では対象0件。閉じた項目の更新時刻が新しいままで、日次の保管処理が効いていない）。その後の実行は exit 0、タスク結果も 0。

**Why:** [[project_deadline_watch_kim_inbox_bloat]] と同じ型の再発（11/22 に PR #2559 で 863 件を移したが、再び膨らんだ）。
**How to apply:** ほかの定期タスクが「台帳が使用中です」で失敗していたら、まず `--status` と直下の JSON 件数を確認し、`--archive-closed --dry --older-than-days 1` を試す。恒久修正の指示書は `C:/Users/uers/Downloads/codex-briefs/kim-inbox-lock-bloat-recurrence.md`（未実行。Codex 枠の回復後に codex-do で実行する）。kim-inbox の記録は ki-20261124010043-abaa。
11/25 05:3x 無人: 第1段（archiveClosed を answeredAt 基準に・車検監視 closeKey の try/catch）を deepseek 代替レーンで実装、監督レビュー済み、Windows 103/103 pass。PR #2708 作成・auto-merge 設定済み（CI 実行中）。第2段（create() 索引化・lost-prompt-scan のロック占有）は未着手、指示書 kim-inbox-lock-bloat-recurrence.md の手順3・4 を Codex 復帰（11/25 17:02 以降）で。指示書を2点に絞ると安いレーンでも1発で合格した。
11/24 23時 無人: Codex は quota_wait（11/25 01:29 復帰予定）で未実行。作業ツリー `~/.claude/wt-kim-inbox-lock`（ブランチ fix/kim-inbox-lock-bloat・差分なし）を作り、指示書に実行環境を追記。auto-progress で 11/25 01:35 JST 以降に再委譲を予約（check=同ブランチの PR が merged）。この時点の直下 JSON は 2,101 件・1日超の保管対象 0 件。
