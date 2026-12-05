# Handoff ledger 診断

採取日時: 2026-12-04T14:20:46.687Z
home: `C:\Users\kimko`

## 1. Ledger ファイル

- `stop-gate-runner-ledger.jsonl`: 存在=true / 件数=8870 / 最終更新=2026-12-04T13:59:11.601Z
- `handoff-ledger.jsonl`: 存在=false / 件数=0 / 最終更新=—
- `handoff-gate-skips.jsonl`: 存在=false / 件数=0 / 最終更新=—

## 2. stop-gate-runner-ledger（直近7日）

- 件数: 1159
- verdict: block=543 / pass=62 / pass_after_cap=543 / deliverable-cap=9 / pass_after_autoregister=2
- blockedBy に handoff-quality-gate を含む: 6
- excerpt あり: 1075
- excerpt なし: 84

直近3件:

- `{"ts":"2026-12-04T13:58:02.963Z","sessionId":"36ff4a31-a267-43a6-bf65-67c378fedc42","verdict":"block","blockedBy":["next-action-gate"]}`
- `{"ts":"2026-12-04T13:59:10.374Z","sessionId":"36ff4a31-a267-43a6-bf65-67c378fedc42","verdict":"pass_after_cap","blockedBy":["verify-before-done-detector"]}`
- `{"ts":"2026-12-04T13:59:11.601Z","sessionId":"36ff4a31-a267-43a6-bf65-67c378fedc42","verdict":"pass_after_cap","blockedBy":["progress-handoff-check","decision-research-gate","external-state-claim-gate"]}`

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

- handoff-quality-only: 該当 36 / 違反 36 / unmeasured 32 / unrecordedSession 2
- gatePassed !== true の例（最大10件）: 10
- セッションごと runner ledger 記録なし: 0
- セッション記録あり・当該応答の一致記録なし（または blocked 記録）: 10

- `{"sessionId":"27cec858-9d37-4fd0-a25d-2d2c7e68debe","ts":"2026-11-28T22:11:07.000Z","gatePassed":false}`
- `{"sessionId":"27cec858-9d37-4fd0-a25d-2d2c7e68debe","ts":"2026-11-28T22:12:20.052Z","gatePassed":false}`
- `{"sessionId":"2b760754-9a2e-4539-82d5-5e51b091d906","ts":"2026-11-30T05:23:08.329Z","gatePassed":false}`
- `{"sessionId":"5188cc6f-fe88-4fa9-8325-dc2f514c8dcf","ts":"2026-11-28T01:44:50.377Z","gatePassed":false}`
- `{"sessionId":"518cafad-7247-4c7e-99a0-59cb9a6ce551","ts":"2026-11-29T01:22:52.878Z","gatePassed":false}`
- `{"sessionId":"80dc381d-4593-482b-a8cc-4480baf0622c","ts":"2026-12-04T04:36:29.103Z","gatePassed":false}`
- `{"sessionId":"80dc381d-4593-482b-a8cc-4480baf0622c","ts":"2026-12-04T04:37:54.046Z","gatePassed":false}`
- `{"sessionId":"8e0b525d-c0d4-4d1d-924f-5d4e6f2c1e60","ts":"2026-11-28T18:12:53.027Z","gatePassed":false}`
- `{"sessionId":"c4af7834-a491-4bbb-b0c3-1e111d813e06","ts":"2026-11-27T19:37:29.995Z","gatePassed":false}`
- `{"sessionId":"ce259a4c-2770-4109-97f2-a61a7a5d1920","ts":"2026-11-28T17:20:52.213Z","gatePassed":false}`

## 5. 真因判定

**C: 記録はあるが excerpt の前方一致だけでは応答との突き合わせが外れる。**

根拠: runner ledger は直近7日で 1159 件あり、Stop 経路は実際に動作している。一方、handoff-quality-only の未計測 32 件に対し、抽出例ではセッション自体の runner 記録が 10/10 件存在した。現行の `matchingLedgerVerdict()` は sessionId と excerpt 前方一致だけを使い timestamp を使っていない。したがって A や B ではなく C と判定する。

未確認: 最大10例を超える各応答と runner レコードの全文対応関係。修正後は sessionId と近接 timestamp も使い、セッション自体の記録欠落を別集計する。
