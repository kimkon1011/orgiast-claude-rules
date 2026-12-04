# CODEX-RESULT4

## 実装

- `scanScheduled()` は、深さ0の取得失敗を実際の実行参照だけで停止するよう変更した。
- `.md` / `.txt`、`claude -p` のプロンプト散文、存在前提でない出力先は取得失敗にしない。
- パス抽出は日本語句読点（`、。「」『』（）【】［］〈〉《》`）で切る。
- `.ps1` / `.cmd` / `.bat` / `.mjs` / `.js` / `.cjs` の実行参照は検査し、実在しない `C:\missing\send.ps1` と `C:\missing\send.mjs` は停止する。
- 無効化済みタスクは実行されないため検査対象外にした。
- nightly-repo の Discord 統合テスト失敗は、`assertContextApproved` が値を返さないテスト経路で `context.approvalRecord` を直接参照していたことが原因。`context?.approvalRecord` に修正した。
- PR #3248 相当の承認記録関連ファイルを clone と nightly-repo で一致させた。

## 検証

- clone の主要送信系テスト: 116/116 PASS。
- nightly-repo の送信系テスト: 201/201 PASS。
- 保存済み `C:\Users\uers\gb-reports\t1679s11675-gate-sends-1204-r2\schtasks.csv` を `decodeTaskOutput()` で読み、実ファイル読み取りの `scanScheduled()` を実行: `rows: 0`, `failures: []`。
- 指定の Beeper 整合性確認コマンド: `ok: true`。`UNVERIFIED_scheduledSends` なし（未対応項目の `UNSUPPORTED_otherPcState` / `UNSUPPORTED_otherDrafts` は warning のみ）。
- LINE / Discord / Beeper / Gmail の実送信は0件。

## 母数

- 指定 DONE_CRITERIA 5件 = 完了5 + 失敗0 + 除外0 + 未認識0。
