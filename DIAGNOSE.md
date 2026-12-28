# Handoff ledger 診断

採取日時: 2026-12-11T12:23:45.663Z
home: `C:\Users\kimko`

## 1. Ledger ファイル

- `stop-gate-runner-ledger.jsonl`: 存在=true / 件数=9523 / 最終更新=2026-12-11T12:12:15.804Z
- `handoff-ledger.jsonl`: 存在=false / 件数=0 / 最終更新=—
- `handoff-gate-skips.jsonl`: 存在=false / 件数=0 / 最終更新=—

## 2. stop-gate-runner-ledger（直近7日）

- 件数: 676
- verdict: block=380 / pass_after_cap=236 / pass=37 / deliverable-cap=23
- blockedBy に handoff-quality-gate を含む: 2
- excerpt あり: 637
- excerpt なし: 39

直近3件:

- `{"ts":"2026-12-11T12:12:15.078Z","sessionId":"1d103346-50bb-4d10-a41d-c0e03bda54f9","verdict":"pass_after_cap","blockedBy":["verify-before-done-detector"]}`
- `{"ts":"2026-12-11T12:12:15.343Z","sessionId":"1d103346-50bb-4d10-a41d-c0e03bda54f9","verdict":"block","blockedBy":["deliverable-drive-link-gate"]}`
- `{"ts":"2026-12-11T12:12:15.813Z","sessionId":"1d103346-50bb-4d10-a41d-c0e03bda54f9","verdict":"pass_after_cap","blockedBy":["deliverable-drive-link-gate"]}`

## 3. settings.json hooks.Stop

- 読み取りエラー: なし
- 配列件数: 3
- handoff-quality-gate を含む: false
- stop-gate-runner を含む: false
- 登録コマンド:
  - `node "C:\Users\kimko\.claude\nightly-repo\tools\hook-dispatch.mjs" Stop`
  - `node "C:\Users\kimko\.claude\nightly-repo\tools\purge-sessions.mjs" --hook`
  - `node "C:\Users\kimko\.claude\nightly-repo\tools\schedule-autopilot.mjs" capture`

注: 現設定は `hook-dispatch.mjs Stop` への間接登録であり、runner ledger の生成実績があるため、文字列を直接含まないことだけでは未実行を意味しない。

## 4. runAudit({days: 7}) の切り分け

- handoff-quality-only: 該当 57 / 違反 57 / unmeasured 51 / unrecordedSession 0
- gatePassed !== true の例（最大10件）: 10
- セッションごと runner ledger 記録なし: 0
- セッション記録あり・当該応答の一致記録なし（または blocked 記録）: 10

- `{"sessionId":"bfbab420-f4c5-4309-b7ea-e29eb68cc45e","ts":"2026-12-05T08:43:40.649Z","gatePassed":false}`
- `{"sessionId":"5b617711-a5bf-4b8f-893b-046186d0a14a","ts":"2026-12-05T08:07:34.728Z","gatePassed":false}`
- `{"sessionId":"5b617711-a5bf-4b8f-893b-046186d0a14a","ts":"2026-12-05T08:08:36.474Z","gatePassed":false}`
- `{"sessionId":"5b617711-a5bf-4b8f-893b-046186d0a14a","ts":"2026-12-05T08:09:39.094Z","gatePassed":false}`
- `{"sessionId":"5087b7cb-f0b0-4935-a507-1fff207217ea","ts":"2026-12-11T07:22:49.442Z","gatePassed":false}`
- `{"sessionId":"21441d6f-dd9e-4d7e-8e0a-3145c7a8a92b","ts":"2026-12-05T08:09:43.603Z","gatePassed":false}`
- `{"sessionId":"21441d6f-dd9e-4d7e-8e0a-3145c7a8a92b","ts":"2026-12-05T08:12:51.872Z","gatePassed":false}`
- `{"sessionId":"37f17d5c-5d6f-45e4-b90f-40acbc256f15","ts":"2026-12-05T08:11:22.950Z","gatePassed":false}`
- `{"sessionId":"9f67753e-4e39-4a6d-965a-9fb9ddcb11e8","ts":"2026-12-05T08:12:55.077Z","gatePassed":false}`
- `{"sessionId":"02a7a2c5-4704-490c-acbf-ddc4281d525e","ts":"2026-12-05T08:06:08.991Z","gatePassed":false}`

## 5. 真因判定

**C: 記録はあるが excerpt の前方一致だけでは応答との突き合わせが外れる。**

根拠: runner ledger は直近7日で 676 件あり、Stop 経路は実際に動作している。一方、handoff-quality-only の未計測 51 件に対し、抽出例ではセッション自体の runner 記録が 10/10 件存在した。現行の `matchingLedgerVerdict()` は sessionId と excerpt 前方一致だけを使い timestamp を使っていない。したがって A や B ではなく C と判定する。

未確認: 最大10例を超える各応答と runner レコードの全文対応関係。修正後は sessionId と近接 timestamp も使い、セッション自体の記録欠落を別集計する。
