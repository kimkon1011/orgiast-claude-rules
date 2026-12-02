---
count: 2
name: feedback-autoprogress-check-is-completion-not-start
description: auto-progress の --check は「完了判定」。時刻条件を入れると作業せずに完了扱い・完了通知になる。開始の予約は --start-when（PR #1410）、完了判定は成果物を確かめるコマンドにする
metadata:
  node_type: memory
  type: feedback
  originSessionId: 08a079eb-b09d-43e5-837a-f2dc9b861691
  modified: 2026-11-02T12:26:20.905Z
---

`node tools/auto-progress.mjs --add-check --check "<cmd>"` の check は **exit 0 = 約束を果たした** という完了判定。開始の予約ではない。

実害（2026-10-28〜11-02）: 「今夜23時以降に着手」を `Date.now()>=Date.parse('…23:00…')` の check で登録 → 23:00 に watch が done にし「完了」通知まで出した。作業は一度も起動されず、`--next-claude` も再開プロンプトに渡らない作りだった。管理者 が5日後に「進捗どう？」と聞いて発覚（「聞かなくても進捗が来る」は以前から依頼済み: [[feedback-progress-must-be-pushed-durably]] [[feedback-declared-autoprogress-must-run-in-same-turn]]）。

**Why:** 時刻だけの check は成果物を何も見ていないので、何もしなくても必ず「達成」になる。
**How to apply:**
- 完了判定の check は成果物を確かめる（pending メモが消えた、PR が MERGED、ファイルがある 等）。
- 「夜に着手」「リセット後に着手」の予約は `--start-when "<開始条件>" --next-claude "<やること>"` を使う（PR #1410 で追加・2026-11-02 マージ。完了判定の `--check` と併用可。静穏時間でも着手する）。
- 時刻だけの check は addCheck が拒否する（PR #1410、本番の nightly-repo で拒否を実機確認済み）。
