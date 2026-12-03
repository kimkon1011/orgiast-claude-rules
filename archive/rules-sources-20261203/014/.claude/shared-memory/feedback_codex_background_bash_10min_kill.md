---
name: feedback_codex_background_bash_10min_kill
description: Bash run_in_background は最大10分で子プロセスごと kill される。30分級の codex-do は PowerShell Start-Process で detached 起動しログをポーリングする
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9e2deaa5-ad1d-4573-a900-8d9722753c57
  modified: 2026-10-02T07:13:45.717Z
---

Bash ツールの `run_in_background` は timeout 上限 600000ms(10分) で wrapper を kill し、WSL 側の `codex exec` も一緒に死ぬ（2026-10-02 実測: 営業アプリ・制作アプリの Codex 2本が約10分で `killed`、WSL に codex プロセス残らず、コミット0）。セッション終了でも同様に全滅する（2026-09-30 実測）。

**Why:** codex-do は --timeout 1800 が標準で、10分では調査フェーズすら終わらない。「走らせた」と報告しても成果物が1行も残らない。

**How to apply:** 30分級の Codex は `Start-Process node -ArgumentList ... -RedirectStandardOutput <log> -WindowStyle Hidden -PassThru` で detached 起動し、ScheduleWakeup/通知でログ末尾と `git log` を確認する。Bash の背景実行は10分以内に終わるものだけ。関連: [[feedback_classifier_coexistence_bash_rules]]
