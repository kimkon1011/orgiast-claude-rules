---
count: 2
name: feedback-automerge-unsafe-paths-block-workflow-prs
description: automerge ラベルを付けても、PR が .github/workflows/* を変更していると auto-merge.yml の安全弁で eligible=false になり永久にマージされない（しかもジョブは pass 表示）。新規ツールのテストは ci.yml が自動で拾うので workflow を編集しない
metadata:
  node_type: memory
  type: feedback
  originSessionId: db6f5caf-4900-4c78-9cec-173af775a208
  modified: 2026-09-25T17:19:30.923Z
---

# `.github/workflows/*` を含む PR は automerge で永久にマージされない

`orgiast-claude-rules` の `auto-merge.yml` には安全弁があり、PR の変更ファイルに
`.github/workflows/*` / `*keyserve*` / `*secrets*` / `*.env*` が1つでも含まれると
`eligible=false` になり、`gh pr merge --auto` ステップが **skipped** される。
このとき `enable-auto-merge` ジョブは **success（pass）表示**になるため、
「自動マージが有効になった」と読み替えると PR は OPEN のまま永久に残る。

**実測 2026-09-26**: PR #566 / #567 は CI 4件すべて pass・`automerge` ラベルあり・
`mergeStateStatus: CLEAN` なのに、作成から1日 MERGED にならなかった。
`gh api repos/{repo}/actions/jobs/{job_id}` で steps を見ると
`Enable squash auto-merge` が `skipped`、`gh api .../pulls/{n}` で `auto_merge: null`。
変更ファイルに `.github/workflows/test.yml` が含まれていたのが原因。
同日、workflow を触らずに作った PR #568 は同じ手順で自動マージされた（対照実験）。

**How to apply:**
- 新規ツール/アプリのテストは **workflow を編集しなくても CI に載る**。
  `ci.yml` が `node --test tools/*.test.mjs` を ubuntu で全実行するため、
  `tools/<name>.test.mjs` を置くだけで PR の CI に乗る（`test.yml` は特定ゲートの列挙で、
  そこに追記すると手動マージ行きになる）。
- ドリフトゲートを `test.yml` に足したくなったら、まず `ci.yml` の glob で代替できないかを見る。
  どうしても必要なら「そのPRは 管理者 の手動マージ待ちになる」と最初から明記する。
- 「automerge ラベルを付けたのに MERGED にならない」を検証タスクとして次セッションへ
  何度も送らない（同じ確認を繰り返すループになる）。判定は jobs の steps と `auto_merge`
  フィールドで行い、`skipped` なら**人の手動マージ待ち**として確定させる。
- 関連: [[feedback_gh_pr_merge_denied_use_automerge_label]] [[feedback_classifier_coexistence_bash_rules]]
