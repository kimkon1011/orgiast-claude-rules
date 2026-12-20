---
name: feedback_verify_distribution_by_blob_sha
description: 「配布した＝各PCで動いている」ではない。各PCのファイルを GitHub tree API の blob SHA と突き合わせて版ドリフトを検知する。比較は git の index SHA でやる(作業ツリーのバイト列だと Windows の CRLF で全滅)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 0f2975fc-cf75-47b4-b8c2-549be98dc8a0
  modified: 2026-08-20T06:29:15.162Z
---

配布物（全PCへ配る tools/hook）が**各PCで実際に最新版になっているか**は、マージ済み・raw が新版を返す、
のどちらでも証明にならない。共有作業ツリーが汚れていると `git pull --ff-only` は abort し、
取得失敗を配布本体の巻き添えにしない設計（`d49a4af` 以降）のため **skill だけ配られて tools が古いまま静かに残る**。
2026-08-20 に実測で踏み、日次点検（`tools/version-drift.mjs` + `tools/tool-adoption-check.mjs`／PR #33 = `07c356a`）で
🚨 を出すようにした。

**How to apply（他リポジトリ・他配布物でも同じ手が効く）:**

1. 上流の正解は **GitHub tree API 1発**で取る: `git/trees/main?recursive=1` が全ファイルの blob SHA を返す（認証不要・未認証は 60req/h）。
   **`raw.githubusercontent.com` は使わない** — CDN キャッシュ〜5分で古い版を返し誤検知する。
2. ローカル側は **`git ls-files -s` の index SHA** と突き合わせる。作業ツリーのバイト列を sha1 すると、
   Windows（`core.autocrlf=true` / `.gitattributes` の `* text=auto`）では `.md/.json/.ps1` が CRLF 展開されて
   blob SHA と必ず食い違い、**実機で17件の偽陽性 🚨**が出た（index は LF 正規化後を持つので影響を受けない）。
   git 管理外にコピーされた配布物用に「バイト列 → 不一致なら CRLF→LF 正規化で再計算」のフォールバックを併走させる。
   blob SHA は `sha1("blob "+len+"\0"+content)` で git 互換に自前計算できる。
3. **`git status` に出ているファイルは ⚠️ に落とす**（開発機のローカル編集）。🚨 は「pull 失敗由来の旧版・欠落」だけに絞らないとノイズで読まれなくなる。
4. 取得不能は必ず「照合できず」と**言葉で出す**（黙って省略は [[feedback_distributed_tooling_silent_noop]] の再演）。
   文言は既存レポートの assert と衝突しないものを選ぶ（「判定不能」は衝突した）。
5. Discord へ出す報告は末尾でトリムされる（`slice(0, 1950)`）ので、**新しい判定行は先頭付近に入れる**。
6. テストから API を叩かせない逃げ道（`VERSION_DRIFT_SKIP=1`）を用意する。テスト数 × 実 API で未認証レート制限に当たり、
   無関係な assert が落ちる。

**検証のやり方**: 「意図的に旧版へ戻して 🚨 が出るか」は `git checkout <古commit> -- <file>` では**ステージされて ⚠️ になる**ので再現しない。
本番の再現は **HEAD を古いコミットに置いた clean な作業ツリー**（＝pull が失敗して止まったPC）。
`git worktree add --detach <dir> <old-sha>` で作り、戻して ✅ に消えることまで見る。

[[feedback_shared_worktree_parallel_sessions]] [[feedback_distributed_script_cache_and_versioning]] [[feedback_test_under_real_runtime_conditions]] [[project_fleet_status_sheet_sync]]
