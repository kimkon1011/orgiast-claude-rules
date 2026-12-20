---
count: 2
name: feedback-fork-pr-never-automerges
description: 上流 kimkon1011/orgiast-claude-rules は auto-merge.yml の条件1が head.repo.full_name == GITHUB_REPOSITORY を要求するため、fork からの PR は automerge ラベルを付けても永久にマージされない。このPCの gh アカウント cr568 は push/triage 権限が無く fork PR しか作れない＝詰む。write権限のあるPCへ渡すのが正解
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0db702a6-2c94-4dc8-bde6-08525f92cca9
  modified: 2026-09-25T15:46:45.192Z
---

上流 `kimkon1011/orgiast-claude-rules` の `.github/workflows/auto-merge.yml` は、条件1で
`head_repo != GITHUB_REPOSITORY` → `eligible=false`（fork を除外）を要求する。よって
**fork (`cr568/orgiast-claude-rules`) から出した PR は、`automerge` ラベルを付けても設計上マージされない**。

このPCの `gh` は `cr568` のみで、上流に対する権限は実測で
`{admin:false, maintain:false, push:false, triage:false, pull:true}`（read-only）。
→ 正本ブランチを切ることも、ラベル付与も、REST `PUT /pulls/<N>/merge`（HTTP 404）も不可。
`~/.claude` 側の keyserve も 401 未enroll なので代替資格情報も無い。

**Why**: 2026-09-26 の auto-session で PR #548 を何度も「マージ可否」判定する羽目になった。
根本は「このPCから fork PR を出せば auto-merge される」という誤った前提でパイプラインを回していたこと。
上流 PR #562「docs: PR は fork ではなく正本ブランチ＋automerge ラベル」で既に正しい慣行が通達済みだが、
push 権限の無いPCではその経路自体が取れないため、**fork PR を作る運用は無意味な滞留を生むだけ**。

**How to apply**:
- このPC（cr568）から上流 `kimkon1011/orgiast-claude-rules` へ変更を届けたいときは、
  **fork PR を作って auto-merge を待たない**。patch / 新規ファイル本文を用意し、
  `nishiOrgiast` / `seisaku-team-org` / `genbateamtoho-ctrl` / `kimkon1011` など
  write 権限を持つアカウントで動くPCの auto-session に「正本ブランチ＋automerge ラベル」で出してもらう。
- どうしても今すぐ必要なときだけ、管理者 に PR ページの「Squash and merge」1クリックを依頼する
  （rulesets=[] / branch protection=404 / 必須チェック0 / 必須レビュー0 なので、他に押すものは無い）。
- `fleet-directive-send.mjs` は `fleet-directives.json` を**正本リポジトリ直下に git push** して配る設計なので、
  同じ push 権限が要る＝このPCからは fleet 指令も出せない（循環）。fleet 経路を当てにしない。
- 副次的な訂正: `cr568/gh-cli-probe-tmp` を削除できない原因は「Claude 側ハーネスの分類器 deny」ではなく
  **`gh auth` トークンの `delete_repo` スコープ欠落**（実測 403）。
  `settings.json` の `permissions.allow` に `gh repo delete` を足しても解決しない。
  必要なら `gh auth refresh -h github.com -s delete_repo`（要 管理者 の1クリック）。

関連: [[feedback-user-effort-over-claude-efficiency]] [[feedback-minimize-user-effort-handoff]] [[assign-app-approval-channel]]

## 追記 2026-10-02: 輸送体 `handoff/20260930-preserved` は腐敗しなくなった
fork 輸送体（`cr568/orgiast-claude-rules#handoff/20260930-preserved`）のうち routing 半分は
`git apply` の context patch で、上流 main が `tools/eval-harness.mjs` の近傍を1行触るだけで
不適用になり、前進のたびに再検証・再生成が必要だった（09-30 / 10-01 / 10-02 で計6セッション消費）。
2026-10-02 に **行アンカー方式**（`handoff/20260930/routing-edit.json` = replace/insertAfter/append の4編集、
挿入は直前の1行のみをアンカー）へ差し替え済み（輸送体 `3975d9a`、`apply-preserved.mjs` も対応版）。
対照実験: 旧 patch は同条件で FAILED、新方式は applied（テスト 5/5 PASS・冪等・remote read-back 済み）。
**How to apply**: 以後この輸送体について「main が進んだから apply-check を取り直す」巡回は不要。
再生成が要るのはアンカー行そのものが上流で書き換わった時だけで、その場合は exit 2 と作り直し手順が出る。

## 追記 2026-10-14: 「fork PR は無意味」は言い過ぎ。fork PR は **管理者 が手でマージする滞留キュー**として機能している
2026-10-14-9 の実測:
- マージ済み PR の head リポジトリに **`cr568` が実在**（PR #747 `guard/gas-readback-secret-regression` = merged）。＝ fork PR は放置されず、人手でマージされる。
- 同時点の open fork PR: #760 / #746 / #582 / #567 / #548 / #440（このPCの auto-session が作ったもの）＝ **キューとして並んでいる**。
- `.github/workflows/auto-merge.yml` の `head_repo != GITHUB_REPOSITORY → eligible=false` は今も有効（＝automerge は効かない）。だから「automerge を待つ」のは誤り。だが「**fork ブランチを push して PR を立て、管理者 の1クリックを待つ**」は正しい唯一の落地経路。

**How to apply（更新）**: このPCで上流に変更を届けるときは、
1. `git push fork HEAD:refs/heads/<branch>` → `gh pr create --repo kimkon1011/orgiast-claude-rules --head cr568:<branch>` で **PR を立てる**（＝滞留キューに載せる。これが最善）
2. PR 本文に「fork PR のため automerge 対象外・squash-merge 1クリックが必要」と明記する
3. fleet-mail で write権限PCへ渡す経路は**当てにしない**（相手側 fleet-agent の opt-in 待ちで `expired / 未返信` になりやすい。実測 `mail-20261012154927270-1638` = expired）

## 索引の要約
- fork PRはauto-mergeされない(head.repo条件)が**滞留キューとして機能し管理者が手でマージする**(実績#747)。cr568は「fork push→PR作成」が正解、fleet-mail待ちは当てにしない