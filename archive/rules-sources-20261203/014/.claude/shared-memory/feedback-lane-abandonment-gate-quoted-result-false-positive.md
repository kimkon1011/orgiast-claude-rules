---
name: feedback-lane-abandonment-gate-quoted-result-false-positive
description: lane-abandonment-gate は Codex 結果ファイルの「修正内容」引用をレーン失敗と誤検知する（2026-10-21）
metadata:
  type: feedback
---

Stop フック lane-abandonment-gate は、Bash 出力に Codex の結果ファイル（修正内容の説明文）を丸ごと表示すると、その文面を「他AIレーンの失敗」と誤検知して差し戻す（2026-10-21 実害、Codex は PR #936 を作成し成功していた）。

**Why:** ゲートはツール出力中の長い説明文を失敗ログとパターン照合しており、成功した委譲でも引用文があれば発火する。

**How to apply:** Codex 結果ファイルを read-back するときは「真因」「PR」「テスト」の節だけを表示し、修正内容の長文は表示しない。誤検知で差し戻されたら、レーン失敗は無い事実を [LANE-REPAIR] 行に明記して終える。関連: [[feedback-handoff-regret-gate-quoted-context-false-positive-2]]
