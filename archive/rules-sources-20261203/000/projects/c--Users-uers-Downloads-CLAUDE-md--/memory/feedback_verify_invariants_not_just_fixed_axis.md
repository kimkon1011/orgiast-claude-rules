---
name: feedback-verify-invariants-not-just-fixed-axis
description: 委譲した修正の verify では「直った軸」だけでなく「変わってはいけない量」を before/after で数える。Codex は仕様外にスコープを広げることがある
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8ddf9c78-1a63-4d27-8fda-34259943aadf
  modified: 2026-09-17T10:13:13.392Z
---

委譲（主に Codex）した修正を verify するとき、**指示した軸が直ったことだけを確認して合格にしない**。
同時に「この修正で変わってはいけない量」を before/after で**数えて**比較する。

**Why**: 2026-09-17、auto-session の「別ブロックの `## 対象 / ## 完了条件` が混入する」バグ修正（PR #434）で実際に起きた。
Codex は指示どおり混入を止めた（実測: 37件の TODO でセクションが縮小）が、**仕様に無い変更**として
「セグメント内の `## 残TODO` 見出しを全部走査する」まで足していた。結果、入れ子の旧ハンドオフに埋もれていた
TODO が無人 runner の選択対象に浮上し、**実行対象が 42 → 75（+33）**に増加。その中に
`gh workflow run dunning-push.yml --ref main`（本番実行）や Discord の権限付与が含まれていた。
CI は 4ジョブ green、unit も 99 pass 0 fail。**テストも CI も、この退行を1つも捕まえなかった**——
既存テストは「増えないこと」を誰も assert していなかったから。

**How to apply**:
- 指示書の完了条件に「**不変量ゲート**」を必ず1行入れる。例:「実データに対し `parseHandoff().todos` が
  修正前と deepEqual（件数も内容も）」「実行対象件数が 42 のまま」。
- verify では自分で before/after スクリプトを書いて走らせる。`git worktree add --detach <tmp> origin/main` で
  修正前コードを取り出し、**同じ実データ**を両方に食わせて差分を数える。Codex の自己申告と CI green は根拠にしない。
- 不変量の選び方: 「この修正の対象ではないが、壊れると危険な出力」。無人実行系なら
  **実行対象の集合**が第一候補（増えた分だけ無人セッションが勝手に着手しうる）。
- 差し戻すときは**既存ブランチへ追加コミット**させ、新 PR を作らせない。

関連: [[feedback-handoff-regret-root-cause-every-time]] / [[feedback-never-trade-dev-quality-for-cost]]
