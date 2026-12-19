---
name: feedback-gh-success-run-may-have-no-artifact
description: GitHub Actions の「最新の成功 run」を掴む実装は壊れる。preflight で skip した run も conclusion=success で artifact を残さないため、artifact 実在を確認してから採用する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 88365d9b-a567-4343-b2db-f3a0aea85d2f
  modified: 2026-09-12T16:13:02.748Z
---

`gh run download` の対象を「新しい順の成功 run の先頭」で選ぶと、**artifact を持たない成功 run** を掴んで
`no valid artifacts found to download` (exit 1) で落ちる。

**Why:** 1日に複数回走るスケジュール workflow は、当日すでに成功していると preflight ステップで本処理を
skip して早期終了する。この run は失敗ではないので `conclusion: success` のまま残り、しかし artifact は
アップロードされない。成功/失敗だけを見る実装はこの run を正当な候補として選んでしまう。
実測 (2026-09-12・秘書アプリ週次経営分析): run `34108027105` は success だが
`gh api repos/{owner}/{repo}/actions/runs/34108027105/artifacts` が `total_count: 0`。
実データを持つのは1つ前の `34078915948`。

**How to apply:**
1. 成功 run を**新しい順に複数件（10〜20件）走査**し、`/actions/runs/<id>/artifacts` で
   `total_count > 0` を確認した run だけを採用する。1件目で決め打ちしない。
2. それでも取れない場合（保持期限切れ・ジョブ停止）に備え、**直近成功データをディスクにキャッシュ**し
   フォールバックする。UI は赤いエラーではなく「過去データを表示中（最終更新: …）」の警告つきで
   中身を出す — データが5日古いことより、画面が真っ赤で何も読めないことの方が害が大きい。
3. 「成功 run = 成果物あり」を前提にした他の箇所も同じ穴を持つので併せて疑う。

実装例: `C:\Users\uers\Downloads\secretary-pc\lib\weekly-analysis.ts` の `runHasArtifacts()`
(commit `6cb739d`)。関連: [[project-secretary-pc]] [[secretary-pc-self-heal]]
