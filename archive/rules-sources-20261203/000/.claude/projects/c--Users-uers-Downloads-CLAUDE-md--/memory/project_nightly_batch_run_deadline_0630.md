---
name: project-nightly-batch-run-deadline-0630
description: 夜間バッチの batch-run は 06:30 の壁時計デッドラインで打ち切る設計。よって batch-producer→batch-run の経過時間は「遅さ」の指標にならない（正常時は23〜43秒、締切到達時は最大52分）。性能は締切到達の有無と ok:N件処理 で見る
metadata:
  type: project
  originSessionId: fe4f0eed-d47d-4e13-a61e-829b3d8f7c6a
  modified: 2026-09-11T17:53:47.543Z
---

# 夜間バッチの batch-run には 06:30 の壁時計デッドラインがある（2026-09-12 実測）

`tools/lib/batch-deadline.mjs` が `batchDeadline()` を返し、既定は `ORGIAST_BATCH_DEADLINE='06:30'`。
`tools/batch-run.mjs` は要所で `deadlineReached()` を見て `batch wall-clock deadline reached` で打ち切り、
残ジョブを翌晩へ回す（`deadline:残り N件は翌晩へ` を出力）。

**Why（なぜ経過時間が指標にならないか）**:
- 2026-09-11 の夜間バッチは `batch-producer` 05:38:43 → `batch-run ok:14件処理` 06:35:42 ＝ **57分00秒**。
  これは「遅い」のではなく **06:30 の締切まで使い切った** 結果（締切+5分の最終ジョブ超過で 06:35 終了）。
- 正常時の実績は `batch-producer`→`batch-run` が **23〜43秒**（2026-08-31〜09-07 の `~/.claude/logs/nightly-batch-*.log` で 1〜4件処理）。
  09-11 だけ **3.7分/件** に膨れた（groq の日次429で 87秒×3リトライ × 14件 ≈ 52分 と整合）。
- つまり「所要時間が短くなったか」で効果を測ると、**締切に張り付いている限り何を直しても 52分前後のまま**に見える。
  逆に「50分超だから遅い」も誤りで、締切設計どおりの正常動作でありうる。

**How to apply**:
1. 夜間バッチの性能判定は、`batch-producer` と `batch-run` の**経過時間**ではなく、
   ①締切到達の有無（`deadline:残り N件は翌晩へ` が出たか）②`ok:N件処理` の N ③1件あたり秒数（正常 ~7.5秒/件）で行う。
2. 経過時間を期待値にする検証TODOを書くときは、**平常値（23〜43秒）に戻るか**を基準に書く。「57分より短い」では締切到達と区別できない。
3. 実行リポは `~/.claude/nightly-repo`（`nightly-bootstrap.ps1` が毎回 `reset --hard origin/main`）。
   `~/orgiast-claude-rules`（sync-main）や `~/orgiast-main` は**実行経路ではない**。修正が効くかは `~/.claude/nightly-repo` の HEAD で判定する。
4. ジョブは `~/.claude/batch-queue/pending.jsonl`。`kind=eval-harness` のジョブは `batch-run.mjs` が
   `spawnSync(node tools/eval-harness.mjs --all)` に変換する＝ eval-harness の provider スキップが直に効く。
   一方 `tools/llm-fallback.mjs` は provider の daily cooldown を見ない（該当0箇所）ので、eval-harness 以外のジョブには効かない。

関連: [[feedback_absence_in_claude_logs_is_not_absence]] [[feedback_verifier_blind_to_whole_category_deletion]] [[project_hook_process_pileup_2026_09_11]]
