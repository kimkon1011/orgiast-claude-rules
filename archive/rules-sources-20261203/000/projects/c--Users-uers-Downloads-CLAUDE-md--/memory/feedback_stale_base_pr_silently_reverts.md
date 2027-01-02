---
name: feedback_stale_base_pr_silently_reverts
description: 古い main を基点にした PR は、無関係ファイルの削除という形で後発のマージ済み PR を巻き戻す。マージ前に必ず `git diff --diff-filter=D --name-only origin/main <branch>` で「消えるファイル」を実測する
metadata:
  type: feedback
  originSessionId: 14e543c5-2bb5-499c-aaff-dd2e994d154f
  modified: 2026-09-06T14:31:08.346Z
---

**PR をマージする前に「この PR は main から何を消すか」を実測する。** CI green と本題の差分だけを見て判断しない。

```bash
git fetch -q origin main <branch>
git diff --diff-filter=D --name-only origin/main origin/<branch>   # 消えるファイル
git log --oneline origin/main --not origin/<branch> | head          # 基点以降に入ったマージ
```

**Why（2026-09-06 実測）**: PR #270（夜間バッチKPIの結果判定を修正）は本題としては正しい修正だったが、
**#271 マージの3分前の main を基点**にしていた。そのままマージすると本題と無関係な
`tools/gtasks-loop.mjs` / `gtasks-loop.test.mjs` / `gmail-search.test.mjs` / `nightly-reload-vscode.ps1`
の4ファイルが main から削除され、**#271（Google Tasks CLI を GAS キュー経由に一本化）が巻き戻る**状態だった。
GitHub 上は `mergeable` が UNKNOWN のままで、PR 画面を見ても危険が分からなかった。
kim の「どちらもマージして良い」をそのまま実行していれば、先行マージ済みの仕事を黙って消していた。

**How to apply**:
- 並行セッションが多い repo では、PR の作成時刻と「その後に main へ入ったマージ」を必ず突き合わせる。
  作成が古い PR ほど危険。`mergeable: UNKNOWN` は安全の証拠ではない。
- 本題の修正が既に別 PR で入っているなら、**古い PR は rebase せずクローズし、現在の main を基点に載せ直す**方が安全。
  今回は KPI 部分だけを現在の main へ載せ直して #280 として出し、#270 は理由をコメントしてクローズした。
- user が「両方マージして良い」と言っても、**巻き戻しが起きる側は一度止めて具体的な削除ファイル名を示して確認する**。
  曖昧な同意（「どちらも」）を、破壊的な側への承認として読まない。
- 関連: [[feedback_parallel_sessions_duplicate_the_work]] / [[feedback_check_open_prs_before_starting_work]] /
  [[feedback_stacked_pr_never_reaches_main]]
