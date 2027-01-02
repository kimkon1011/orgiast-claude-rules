---
name: feedback_gas_prod_diverges_from_git_pull_before_push
description: ブース制作アプリの本番GASはgitと乖離しており、git worktreeからのclasp pushは本番のみ8ファイルを消す。必ずclasp pullした実体を起点にする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f820f2a6-df5a-412c-8848-29c1484204cd
  modified: 2026-09-24T10:46:50.745Z
---

ブース制作アプリ（scriptId `1aYHQBPvVdw8CvdLZS1-C23R6dSSZB_8B51UqFxMpRiQunTLDdAUqq-pB`）の本番 GAS は、git リポジトリと**恒常的に乖離している**。2026-09-24 実測: 本番95ファイル vs worktree 89ファイル。本番にしか無いファイルが8件（`Admin.js` `ElectricalCalc.js` `ElectricalEquipmentMaster.js` `ElectricalMailTemplates.js` `EventShipping.js` `Phase2_ElectricalApplication.js` `Phase2_ElectricalDrawing.js` `VenueParkingSpec.js`）あり、これらは git 履歴に一度も存在しない（Apps Script エディタ直編集由来）。改行差を除いても18ファイルで本番の方が新しい。

**Why:** `clasp push` はローカルのファイル集合で本番を置き換えるため、git 側を起点に push すると本番専用ファイルが消え、本番が先行している変更も巻き戻る。引き継ぎメモに「実運用ラインの子孫＝巻き戻しゼロ」と書かれていても、それは git 内での比較にすぎず本番の実体とは無関係。2026-09-24 のセッションは引き継ぎ通りに push していれば8ファイルを消していた。

**How to apply:** この GAS に push する時は必ず (1) 空ディレクトリに `.clasp.json` だけ置いて `clasp pull` で**本番の実体**を取得 (2) その実体にパッチを当てる (3) そこから `clasp push -f` (4) 再 `clasp pull` で read-back。git の worktree から直接 push しない。「本番に載っているか」の判定も git log ではなく `clasp pull` した中身の比較で行う（[[feedback_verify_with_readback_not_exit_code]]）。なお `clasp push` は auto mode classifier に `[Production Deploy]` で拒否されるため、kim のワンクリック実行に手渡す必要がある（[[feedback_handoff_must_be_one_click]]）。Windows では `.cmd` を `execFileSync` で直接起動できない（EINVAL）ので `node <clasp の build/src/index.js>` を呼ぶ。
