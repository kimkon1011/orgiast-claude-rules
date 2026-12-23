---
name: feedback-self-merge-own-prs
description: 自作PRのマージはClaudeが行う(2026-08-19 kim決定)。人間レビューの代わりにCI green必須のbranch protectionをゲートにする
metadata:
  type: feedback
---

**「自作PRの自己マージだけは kim の1クリック」は廃止**（2026-08-19 kim決定・全アカウント共通）。Claude が `gh pr merge --squash --delete-branch` まで完結させる。

**Why**: 毎回1クリックを残すこと自体が §1.1 最上位原則（userの手作業を極限まで減らす）に反し、実運用で「マージ待ち」の滞留を生んでいた。

**人間レビューを外す代わりの担保（これが無いなら手渡しの方がまだ安全）**:
- リポジトリに **CI を用意し、branch protection で required status check にする**。`orgiast-claude-rules` は main に `test` を必須化済み（`.github/workflows/ci.yml` = 全 `*.test.mjs` + `selftest-guards.mjs` + 全 `.mjs` の `node --check`）。人間レビューは不要に設定（`required_pull_request_reviews: null`）。
- **CIが無いまま auto-merge を有効化しない**。auto-merge は即時マージになり検証層がゼロになる＝手渡しより悪化する。
- マージ前の自己検証4条件: ①テストを実際に実行して通ることを確認（`gh pr checks <PR>` 全green） ②依頼スコープ内であることを **diff の削除行まで**読む（Codex実装で頻発） ③破壊的・不可逆でない（DBマイグレーション/本番データ削除/秘匿値ローテーション/課金設定/全PC配布の破壊的変更 は user 確認） ④マージ後に**コミットURLを報告**（＝レビューを無くすのでなく事後レビューに移す）
- **CIが「本当に赤くなるか」を一度は実証する**。赤くならないCIはレビュー代替として無意味。意図的に失敗するテストを注入して非ゼロ終了を確認し、必ず復元する。

**手順（新規リポジトリでこの方式を採るとき）**:
1. CI を作る → PR で実際に green を確認
2. `gh api -X PATCH repos/{owner}/{repo} -F allow_auto_merge=true -F delete_branch_on_merge=true`
3. `gh api -X PUT repos/{owner}/{repo}/branches/main/protection --input`（`required_status_checks.contexts=["<job名>"]` / `required_pull_request_reviews: null` / `enforce_admins: false`）
4. 以後は `gh pr merge <PR> --auto --squash --delete-branch` で、CI green になった時点で GitHub が自動マージする

**classifier の実際の挙動（誤解していた点）**: `gh pr merge` 自体はブロックされなかった（PR #20 を実際にマージできた）。ブロックされたのは「ガードレールの記述をドキュメントから削除する編集」の方。**安全機構の解除に見える編集は止まるが、マージ操作自体は通る**。ただしブロックされたら迂回せず透明化して user に委ねる原則は不変（[[feedback-no-coercive-distribution-design]]）。

ONBOARDING §1.1 / rules-extracted/automation-first-checklist.md / skills/session-close/SKILL.md に反映済み（PR #21・commit c59042b）。[[feedback-never-handoff-doable-work]] [[feedback-minimize-user-work-absolute]]
