---
name: feedback_running_process_keeps_prefix_code
description: 走行中の長時間プロセスは起動時のコードで動き続ける。走っている最中にマージした修正はその回の結果に出ないので、当夜の exit code を修正の反証に使わない
metadata:
  type: feedback
---

長時間走るバッチ（夜間 auto-session など）の結果でコード修正の効果を判定するときは、
**そのプロセスの「起動時刻」と修正の「マージ時刻」を必ず突き合わせる**。Node はモジュールを起動時に
読み込むので、走行中にマージした修正はその回には一切効かない。

**Why:** 2026-09-02、`OrgiastAutoSession` の `LastTaskResult=1` 誤報を追って 15回以上のセッションが
「まだ実行中」を見に行き続けた。15:27 にようやく完走後を観測できたが、`verify/2026-09-02.json` は
`verdict: ok`（38/38 完走・失敗0）なのに `LastTaskResult=1`＝誤報は再現していた。ところが
`launcher.log` の `exit 1 elapsed=15165s` を逆算すると本体の起動は **00:30:02** で、修正の PR #204（00:41）
も PR #210（03:35）も**起動より後にマージ**されていた。つまりこの回は修正前のコードで走っており、
**この exit 1 は修正が効いていない証拠にはならない**。危うく「直っていない」と誤結論するところだった。

**How to apply:**
- 判定の前に `elapsed` かログの `start` 行からプロセス起動時刻を出し、`git log --date=format:'%m-%d %H:%M'` の
  マージ時刻と比べる。起動 < マージ なら**その回は判定に使えない**。次に起動する回を待つ。
- 「実行中(`LastTaskResult=267009`)」を数分おきに何度も見に行かない。締切時刻＋後処理（auto-session なら
  verify json が書かれる 07:45）を過ぎてから1回だけ見る。[[feedback_exit_zero_hides_nightly_batch_failure]]
- 同型の罠: [[feedback_port_stale_pr_onto_current_vocabulary]]（着手前に読んだコードが古い）。
