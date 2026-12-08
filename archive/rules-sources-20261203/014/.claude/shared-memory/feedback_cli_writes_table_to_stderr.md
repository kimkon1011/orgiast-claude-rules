---
name: feedback-cli-writes-table-to-stderr
description: CLI の表出力は stderr に出ることがある。stdout だけ読むと exit 0 のまま0件になり「成功したのに空」で気付けない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9d18f95d-0d3b-4d13-b27f-9013911dcbf2
  modified: 2026-08-28T12:08:18.706Z
---

`vercel project ls` / `vercel teams ls` は**一覧そのものを stderr に書く**（Windows・v54 で実測）。
`spawnSync` の `stdout` だけをパースすると **終了コード0のまま結果が0件**になる。
クラウド台帳では本番URLを持つ Vercel プロジェクト8件が丸ごと消えていた。
シェルで `2>&1` を付けて手動確認していたため、目視では「動いている」ように見えていた。

**Why:** これは最悪の壊れ方に属する。例外も出ず、終了コードも 0 で、
ログには「取得できませんでした」すら出ない（`code === 0` なので失敗分岐に入らない）。
「データが無いのか、取れていないのか」が区別できず、
空の結果が「そういうものだ」として定着する。

**How to apply:**
- 外部 CLI の出力をパースするときは **`stdout` と `stderr` を連結して**渡す。
  進捗行や見出し行はパーサ側で捨てる（捨て方をテストで固定する）。
- 手動確認は必ず**ストリームを分けて**行う（`2>&1` を付けた確認は、この欠陥を隠す）。
  `node -e` で `spawnSync` を直に叩き、`stdout.length` と `stderr.length` を両方見る。
- パーサのテストには**実機の出力全文**を fixture として貼る。整形した想定出力で書くと、
  進捗行・見出し・記号（`√` 等）の実物に当たらない。
- 「0件でした」を返す経路には、**取得不能と本当に0件の区別**を必ず持たせる。

関連: [[feedback_delegation_paths_fail_silently]] [[feedback_node_cannot_execfile_cmd_on_windows]]
[[project_cloud_ledger_sheet]]
