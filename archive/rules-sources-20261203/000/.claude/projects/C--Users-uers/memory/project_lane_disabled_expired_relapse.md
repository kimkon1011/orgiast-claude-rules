---
name: project_lane_disabled_expired_relapse
description: 一時停止レーン(disabled:expired)が自動復帰せず、手動 probe で復帰しても古い失敗で即再停止する不具合（2026-11-20 原因確定・修正は未着地）
metadata:
  node_type: memory
  type: project
  originSessionId: 720914e9-c08f-45a2-8a98-b5147f156ca7
  modified: 2026-11-28T00:16:05.842Z
---

2026-11-20 03時の無人セッションで deepseek レーン停止を調査。原因2点を確定した。
(a) `tools/sessionstart-lane-health.mjs` の `RETRY_REASONS` に `disabled:expired` が無く、until を過ぎても自動再プローブされない。停止通知だけが kim の TODO に積まれる。
(b) `tools/fallback-backend-health.mjs` の `unhealthyCandidates` が24h窓の失敗をすべて数える。`lane-doctor --probe` で 04:14 JST に復帰させたが、新しい直通呼び出しが0件のまま 04:36 と 05:05 に再停止された。

修正用の指示書は `~/.claude/wt-lane-autoprobe-expired/.codex-task-lane-autoprobe-expired.md` にある（branch fix/lane-autoprobe-disabled-expired、origin/main から作成）。Codex は無人枠切れで、11/21 00:00 に回復する。

2026-11-21 無人セッションで進捗: (a) はコミット済み（Qwen 作・diff 確認済み）、ブランチを origin/main(8512d527) へ rebase し HEAD=2194f974、Windows で sessionstart-lane-health.test 5/5 合格。(b) は未着手。指示書は `~/.claude/wt-lane-autoprobe-expired/.codex-task-lane-restore-window.md`（lanes-restored.json に復帰時刻を記録→unhealthyCandidates が restoredAt 以前の行を除外）。codex-do は無人枠 9/8 で cursor-agent に回り、hook 全拒否で未実施。次は 11/22 0:00 以降に同じ指示書で codex-do（--cwd は worktree）。

2026-11-23 22:20 無人セッション 76b04c4e: 「000KimPC の deepseek が停止（原因未分類）」通知は本件。lane-doctor --probe で deepseek disabled_restored を実測。(a) を最新 main へ cherry-pick し PR #2645 作成（Windows 67/67 合格、branch fix/lane-autoprobe-disabled-expired-v2、作業ツリー ~/.claude/scratch/wt-lane-expired-v2）。PR #2645 は 2026-11-23 23:25 JST マージ済み（df563dfe、CI 4本合格）＝(a) 完了。(b) は未着手のまま。旧作業ツリー wt-lane-autoprobe-expired の lane-disabled.mjs に安いAIの壊れた未コミット差分（disabledLanes export を消す）が残っている＝採用禁止、Codex は指示書から作り直す。

2026-11-28 05:08 JST 無人セッション ae99ec5e: (b) が再発し openrouter/groq/glm/gemini が probe 復帰22秒後に一斉再停止（安いAIほぼ全滅）。(b) を実装＝PR #2949（branch fix/lane-restore-window、作業ツリー ~/.claude/scratch/wt-lane-restore-window、commit 02cc70d9、Windows 175/175 合格）、auto-merge 予約済み。マージ後は lane-doctor --probe → 数分後に lanes-disabled.json に戻らないことを確認する。mistral 直API は HTTP402 billing_no_api_budget_configured（支払い判断 ask ki-20261127201028-e061）。

2026-11-28 09:15 JST 無人セッション 744303c1: PR #2949 は 11/28 05:26 JST MERGED（7ff5effd・CI 4本合格）、nightly-repo の HEAD に入っている。lanes-restored.json の復帰（openrouter 06:33／glm 06:11／deepseek 07:53／cheap-code:deepseek 08:28）は、09:03 の停止判定のあとも lanes-disabled.json に戻っていない＝(b) 解決。09:03 に停止した groq/gemini/grok は復帰記録が無く、実際の失敗（daily_limit／billing）による停止で、本件ではない。**完了・再調査不要。**

**Why:** 代替の openrouter-code（qwen3-coder）は「コミットしました」と報告したが、差分は0件だった（ok=0/11）。そのため codex-do が成功したと出しても信用できない。
**How to apply:** 11/21 00:00 以降に codex-do で委譲する。結果は git status と git log で読み戻してから PR にする。着地後は deepseek について、`lane-doctor --probe` の後も lanes-disabled.json に戻らないことを確かめ、この memory を更新する。応急処置は `lane-doctor --probe` だが、(b) があるため長くはもたない。関連: [[feedback_next_actions_p1_staleness]]
