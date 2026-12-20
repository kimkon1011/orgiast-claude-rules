---
name: project_next_actions_suppress_zero_sweep
description: 推奨P1 T-00001（夜間バッチ失敗＝zero-sweep）の除外。ブランチ push 済み・PR未作成（11/30）
metadata:
  node_type: memory
  type: project
  originSessionId: 41bea8da-f6ba-4303-9588-2f2a11ad4ef1
  modified: 2026-11-30T13:15:04.762Z
---

2026-11-30: 推奨P1 T-00001「夜間バッチ失敗原因調査・修復」は、feedback-zero-sweep の exit 1 のこと。11/30 の夜間バッチの失敗はこの1件だけで、原因は [[project_zero_sweep_aujust_originals]] と同じ（承認待ち ki-20261127135829-ee69）。config/next-actions-suppress.json に pattern "zero-sweep" を追加して commit 064eb230 を作り、ブランチ chore/next-actions-suppress-zero-sweep を push した（作業ツリー %TEMP%/wt-suppress-zero-sweep）。PR は未作成。codex_cooldown で 11:16 JST まで延期になり、gh pr create・pr-land の直接実行は委譲ゲートが拒否した。

11/30 11:23 再試行も codex_cooldown（16:18 JST まで・exit 75）で保留、PRは未作成のまま。auto-progress を 16:20 以降に再予約済み（check=MERGED判定）。無人で再試行を重ねない。

11/30 18:14 確認: PR はまだ無い（gh pr list --head で []）。codex は quota_wait（解除は 21:5x JST ごろ）、auto-progress 台帳の open 行（07:13Z 登録）は生きている。~/orgiast-claude-rules（=Downloads 配布ツリー）の auto-progress.mjs は SESSION_CHECK_TIMEOUT_MS の import エラーで動かない→ [[project_stale_dist_tree_000]] と同根。

11/30 19:16・20:12・21:13 毎時無人で再確認: PR はまだ無い（[]）。他の推奨（T-10977）は解決済みで、毎時無人セッションで選べる目的はこれだけ。21:5x 前は確認だけで閉じる。codex の quota_wait が解除される 21:5x 前のため再試行しなかった（lane-health の until は 16:18 で古いが alive=false のまま）。

11/30 22:13 毎時無人で再確認: PR はまだ無い（[]）。lane-doctor --probe 実測で codex の quota_wait 解除は **12/02 05:27 JST** に延びた（21:5x ではない）。glm 12/03・groq 12/01 09:00 も停止。12/02 05:27 までは確認だけで閉じ、再試行しない。

**Why:** 推奨に毎朝出ても、無人のセッションではできることが無い。
**How to apply:** auto-progress --start-when に登録済み（11:16 以降に指示書 %TEMP%/brief-land-zero-sweep.md を codex-do で実行）。MERGED になったか gh で確かめる。原票の更新が承認されて実施したら、除外行を外す。作業ツリーの削除は許可を取ってから行う。
