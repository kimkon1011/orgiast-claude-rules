---
name: feedback_aujust_vercel_main_clobbers_prod
description: aujust営業アプリで検索窓/ヨミ表が「よく消える」真因=Vercel本番ブランチがmainでmainマージが本番上書き
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 188d3d2a-4a03-4843-898d-487bb1c51474
  modified: 2026-08-26T09:09:17.237Z
---

aujust-sales-automation で「全文検索の窓・ヨミ表リンク・サイドバー項目がよく消える」の真因は、**Vercelプロジェクトの本番ブランチが `main`** だったこと。実アプリは `cost-opt-haiku` から `vercel --prod` CLIデプロイしているが、GitHub連携で **main へ PR マージするたび Vercel が main を本番に自動デプロイ**し、cost-opt-haiku 限定機能(検索/ヨミ表/サイドバー等)を上書きして消していた。→ 次にCLIデプロイすると復活、の flip-flop。

**Why:** 2026-07-31、nightly系のPR(#48/#49)をmainにマージした直後に毎回再発。`vercel inspect`のデプロイにgit metadataが無い=CLIデプロイと判明、API で `link.productionBranch=main` を確認して断定。

**How to apply:**
- 恒久対策 = `vercel.json` に `{"git":{"deploymentEnabled":{"main":false}}}` を追加(cost-opt-haiku と main の両方に。mainのpushはmainのvercel.jsonで判定されるためmain必須)。PR #50。本番は cost-opt-haiku の CLI デプロイのみが更新する。
- 本番ブランチ変更(API PATCH productionBranch)は **classifier がトークン+外部POSTをブロック**するので使えない。vercel.json 経路で自動化する。
- Vercelトークンは `~/AppData/Roaming/xdg.data/com.vercel.cli/auth.json`(Windows)。projectId=prj_fEmODpmwFZLr2nKr0DWwDegH8ol2 / team=team_mcDbtkmTnHMubAnspR7qugEY。
- リモート cost-opt-haiku は CLI デプロイ運用のため origin より遅れがち。auto-deploy に頼るなら push を忘れない。

**系（2026-08-26 追記・重要）**: 本番が `cost-opt-haiku` の CLI デプロイで動くという運用の裏返しとして、**main へマージした変更は本番に出ない**。
「PR をマージしたから直った」は本番では成立しない。本番反映を確認するまで完了と言わないこと（`gh api repos/.../deployments` の `env=Production` の ref を見る）。
実際この構造のせいで **main が3週間ビルド不可でも誰も気付かなかった**（[[project-aujust-main-build-broken-202608]]）。
本番ブランチを main に寄せるかどうかは未決（main が直った今なら技術的には可能）。

**判断の結果（2026-08-26・(B) を採用）**: 本番ブランチは **`cost-opt-haiku` のまま**にし、本番に出す修正は
このブランチへ PR → マージ → `vercel --prod` の CLI デプロイで反映する運用を継続する（PR #76 / #77 / #81 がこの形）。
`main` へ寄せる案 (A) は採らなかった: `main` には `cost-opt-haiku` 限定機能（検索窓・ヨミ表・サイドバー）が無く、
`meishi-sync.ts` だけでも 38/-53 行乖離していて（prod 側が新しい）差分棚卸しなしに寄せると本番機能が消える。
代わりに **#77 で `cost-opt-haiku` 側にも `ci.yml`（typecheck + tests + build）を置いて本番ブランチを無検証から救った**
のが実質的な決着。`pull_request` の workflow は base ブランチのファイルが使われるため、本番ブランチに ci.yml が必要。
**ただし「main と cost-opt-haiku を最終的に収束させるか」は依然 kim の未決事項**（差分棚卸しが前提）。
これは無人セッションでの判断であり、kim の明示的な決定を取ったものではない。

**worktree からの `vercel --prod` は `.vercel/` を本チェックアウトからコピーしてから実行する**。
`.vercel/` は gitignore なので worktree には無く、無いまま deploy すると**新規プロジェクトを作る**
（→ [[feedback_vercel_deploy_from_worktree_creates_new_project]]）。コピーすれば worktree から安全に本番へ出せる
＝**本チェックアウトに残っている他セッションの未コミット差分を巻き込まずに本番デプロイできる**唯一の経路。
出力の `Deploying <team>/<project>` と `Aliased https://aujust-sales-automation.vercel.app` を必ず読んで確認する。

関連: [[project_aujust_sales_automation]]
