---
name: feedback-vercel-deploy-from-worktree-creates-new-project
description: git worktree から vercel --prod すると .vercel/ が無いためディレクトリ名の新規プロジェクトが作られ、本番は更新されない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f2491861-c821-4687-8583-7ab3ca92403c
  modified: 2026-08-26T12:06:30.489Z
---

`.vercel/project.json` は **gitignore されている**ので `git worktree add` で作った作業ツリーには入らない。
その状態で `vercel --prod --yes` を実行すると、CLI は**ディレクトリ名で新規 Vercel プロジェクトを作って**
そこへ「production」デプロイする。**本番アプリは一切更新されない**のに
`"target": "production"`, `"readyState": "READY"` と出るので成功に見える。

**Why**: 2026-08-26、aujust の本番反映を「他セッションの未コミット変更を巻き込まないため」
クリーンな worktree から行ったところ、`wt-prod` という名前のプロジェクトが新規作成された
（`https://wt-prod-....vercel.app`）。出力の `"message": "Deployment wt-prod-... ready."` で気付いた。

**How to apply**:
- worktree から本番デプロイする時は**先に `.vercel/project.json` を置く**。本体クローンからコピーするか直接書く:
  `{"projectId":"...","orgId":"team_...","projectName":"aujust-sales-automation"}`
- デプロイ後は**出力の URL/`message` に想定プロジェクト名が入っているか**を必ず読む。
  `readyState: READY` だけを見て完了と言わない（[[feedback_execute_verify_before_done]]）
- 逆に、本体クローンが他セッションの未コミット変更で dirty な時にそこから `vercel --prod` すると
  **その未コミット変更が本番に出る**。worktree を使う動機自体は正しいので、リンクを置いて使う
  （[[feedback_concurrent_sessions_share_worktree]]）
- 誤って作られた新規プロジェクトの削除は `vercel project rm` = 不可逆操作なので
  事前承認の範囲外。user に確認する（[[feedback_vercel_prod_pre_authorized]]）

関連: [[feedback_aujust_vercel_main_clobbers_prod]]（aujust の本番は cost-opt-haiku の CLI デプロイ）

**再発（2026-09-02、aujust 督促機能）**: この memory が既にあったのに同じ罠を踏み、`aujust-wt-dunning` という
プロジェクトが新規作成された。原因は**デプロイ直前まで思い出さなかった**こと。
**予防は「デプロイ時にコピー」ではなく「worktree を作った直後に `.env.local` と一緒に `.vercel/` もコピーする」**。
`git worktree add` の直後に必ず `cp -r <本体>/.vercel <worktree>/` をセットで実行する。
誤作成したプロジェクトの削除について（CLI 54.2.0 で実測）: `vercel project rm` に `--yes` は無い
（`unknown or unexpected option: --yes`）。グローバルオプションの `--non-interactive` は**存在するが**、
このサブコマンドでは効かず `Are you sure? (y/N)` が出て削除されない。`yes |` パイプでも抜けられない。
つまり**人が y を押す必要があり、実質 Web UI から消すことになる**。
CLI のヘルプ (`vercel project rm --help`) が一次ソース。"no --yes" だけを見て「CLI では不可能」と
結論すると `--non-interactive` を見落とすので、否定の断定をする前に必ずヘルプを読む
（[[feedback_execute_verify_before_done]]）。

## 索引の要約
- .vercel/はgitignore。READY表示で未更新、プロジェクト名要確認
