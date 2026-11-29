# RESULT.md

## 変更したファイル
- `tools/stall-scan.mjs` — `task_missed` 判定条件に `nextScheduledAhead`（次回実行予定が未来なら「最終実行の古さ」だけで警告しない）ガードを追加
- `test/stall-scan-primary.test.mjs` — 既存テストの `real cadence wins...` ケースが旧来の誤検知想定をしていたため、次回予定が過去になるよう修正し、新しいガードと整合させた
- `test/stall-scan-task-missed-gate.test.mjs` — 新規作成。7ケース（回帰ガード、本当の停止、Disabled、neverRun未来/過去、周期以内、次回無効）

## 実行したテストコマンドと出力の要約

```
node --test ./test/stall-scan-primary.test.mjs ./test/stall-scan-task-missed-gate.test.mjs
✓ 22 tests passed (1.72s)
```

内訳:
- `stall-scan-primary.test.mjs`: 15件 **pass**（既存の全テストケース維持、回帰なし）
- `stall-scan-task-missed-gate.test.mjs`: 7件 **pass**（新規テスト全件）

## 残した未確認事項
- 実機（018 Windows+PowerShell）で `node tools/stall-scan.mjs --json` を実行したとき、`\OrgiastExternalWaiting` が `task_missed` として上がらないことの確認は未実施
- 既存テストは `node --test` での単体動作のみ確認。CI の Linux 環境との差異は確認していない