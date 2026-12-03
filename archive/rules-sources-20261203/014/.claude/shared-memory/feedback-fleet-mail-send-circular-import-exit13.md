---
count: 2
name: feedback-fleet-mail-send-circular-import-exit13
description: fleet-mail.mjs --send の exit 13 は 2026-10-12 の PR #735 で恒久修正済み（resolveFleetLabel を lib/fleet-label.mjs へ分離）。非 entry ラッパーは旧ツリー限定。配達済み未読は GAS v2 の unseen アラートが見る
metadata:
  node_type: memory
  type: feedback
  originSessionId: 15584e52-6f11-442a-908d-d9a433f7eddc
  modified: 2026-10-18T06:29:32.894Z
---

`node tools/fleet-mail.mjs --send ...` が出力なしで `Exit code 13 / Warning: Detected unsettled top-level await ... fleet-mail.mjs:576` で終わる（2026-10-12 nishi-PC 実測、nightly-repo main も同構造）。

**Why:** --send 中の describeTargetFreshness が `await import('./fleet-beacon.mjs')` し、fleet-beacon.mjs が `import { resolveFleetLabel } from './fleet-mail.mjs'` で、トップレベル await 中の entry モジュールの評価完了を待つ→デッドロック。--reply / --poll は影響なし。送信前に「宛先 …: 最終poll」行すら出ないのが目印。

**How to apply（同期前の旧ツリーだけ）:** scratchpad に
`import { main } from 'file:///C:[path]'; process.exitCode = await main(process.argv.slice(2));`
を置き、同じ引数で実行すれば送れる（非 entry 読み込みなので TLA が無い）。恒久対策は resolveFleetLabel を別モジュールへ切り出す PR。管理者-PC へ 2026-10-12 に報告済み（mail-20261012043711851-6852）。関連: [[feedback-fleet-mail-reply-state-not-recorded-locally]]

**追記 2026-10-18:** その 10-12 の note は 1 分後に 管理者-PC へ配達されたが、seenAt なしのまま 24h で expired になった（相手が外出中でセッションを開かず、期限切れは未読表示から除外される）。不在の相手への note は `--expires-hours 168` を付け、後で `--sent-status` の seenAt を確認する。

**訂正 2026-10-19（実測）:** 上の「正本が直るまで」はもう古い。PR #735（`fix: import 循環で fleet-mail --send が exit 13`・2026-10-12T05:05Z マージ）が `resolveFleetLabel` を `tools/lib/fleet-label.mjs` へ切り出して循環を解消済み。nishi-PC の実行ツリーにも反映済み（`fleet-mail.mjs:15` が `./lib/fleet-label.mjs` を import）。`node tools/fleet-mail.mjs --sent-status …` は exit 0 で通る。**scratchpad の非 entry ラッパーは不要**（同期前の旧ツリーだけの回避策）。

同じ追記の「watchdog は配達済み未読を見ていない」も誤り。GAS v2 のサーバー側 sweep が status 非 new のとき `kind:'unseen'`（未読 SLA 超過）のアラートを生成し（`tools/fleet-mail-gas-v2.test.mjs:174`）、`fleet-mail-watchdog.mjs` がそれを Discord/DM に通知する。検出は 管理者-PC（サーバー）側なので nishi-PC からはコードでしか確認できないが、仕組みは存在する。

2026-10-18 に 7 日期限で再送した `mail-1792304961394-addb1ecc` は、配達 2026-10-18T06:30Z・**既読 2026-10-18T06:56Z**（seenBy 管理者-PC:f697a78c）で、期限延長の対策は効いた。resultAt/ackAt は未設定。

**追記 2026-10-20（実測）:** 上の「nishi-PC からはコードでしか確認できない」は誤り。nishi-PC で `node tools/fleet-mail-watchdog.mjs --dry-run` を実行し、サーバーの `mail-alerts` を実際に叩けることを確認した。出力は `監視=0 / 未通知=0 / 通知=0 / 失敗=0`、exit 0（`UNSUPPORTED_ACTION` が返らない＝GAS v2 のアラート API は本番にデプロイ済み）。同じ実行で `レーン健全性: dead=1`（nishi-PC / glm / lane_doctor_usage_limit）も出る。
受信側の受信タスク `OrgiastFleetMail` は 2026-10-20 03:08 に rc=0 で実行、2分間隔で稼働中（`~/.claude/logs/nightly-bootstrap-2026-10-20.log` に `ok:fleet-mail.mjs 終了コード=0`）。nightly は毎回 origin/main 8e4a441 を pull してから実行するため、**正本にない修正は定時 poll には効かない**。
残る小 defect: `--poll` のたびに `送信状態取得再試行待ち=1` が出る。原因は `fleet-mail-sent-status.json` に残る `mail-1792201643529-46063d04`（sent.jsonl には `send-attempt` だけ・サーバーに存在しない）。`refreshSentStatus`（`tools/fleet-mail.mjs:553` 付近）が `send-attempt` も対象に mail-get するため毎回失敗する。恒久修正は正本側（失敗した attempt を対象外にするか失敗回数で failed に落とす）。

**追記 2026-10-21（修正 PR 作成）:** 上記 defect を正本へ修正する **PR #937**（`fix/sent-status-abandon-unreachable`）を作成し `automerge` ラベルを付与（作成時点 OPEN）。内容は `lookupFailures` を数え、`SENT_STATUS_MAX_LOOKUP_FAILURES=5` 回で自動取得を打ち切る（成功でリセット、`--sent-status` の明示照会は影響なし）。`node --test tools/fleet-mail-v2.test.mjs` は **141/141 pass**（`CLAUDE_HEADLESS=1` のままだと `--answer` 系 11 件が headless ガードで落ちる環境依存なので `env -u CLAUDE_HEADLESS -u ORGIAST_HEADLESS_JOB` で実行）。マージ後も実行ツリーへは `onboarding-sync.mjs --force` するまで反映されない点は従来どおり。

**追記 2026-10-22（実測・回帰修正）:** #937 の打ち切りは `sent` 行のある id にも例外/タイムアウトを失敗として数えたため、**期限前の生存メールを恒久的に打ち切っていた**（`mail-1792540917857-3b162b8f` と `mail-1792304961394-addb1ecc` は打ち切り済みなのに `--sent-status` で `status: seen` が返る）。打ち切り対象を「sent 行の無い id」または「id 時刻から8日超」に限定する **PR #973**（`fix/sent-status-abandon-live`, commit 12f9f6f）を作成・automerge ラベル付与。`node --test tools/fleet-mail-v2.test.mjs` は 143/143 pass。マージ後の実行ツリー反映には `onboarding-sync.mjs --force` が必要。

## 索引の要約
- **PR #735（2026-10-12）で修正済み・直実行でOK**。非 entry ラッパーは旧ツリー限定。配達済み未読は GAS v2 の unseen アラートが通知
