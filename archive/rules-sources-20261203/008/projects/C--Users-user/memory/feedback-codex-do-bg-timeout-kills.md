---
name: feedback-codex-do-bg-timeout-kills
description: codex-do を Bash の run_in_background で起動する時、timeout 600000 だと10分で killed になる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 146e27e1-dd4a-4de9-bf46-5608a2777529
  modified: 2026-11-22T19:23:38.390Z
---

codex-do（--timeout 1800）を Bash run_in_background で起動し timeout=600000 にすると、10分で「killed」と通知される。2026-11-23 は cheap-first(deepseek) が先に result.md を書き終えていたため実害はなかった。

**Why:** 通知だけ見て失敗と判断し、再起動すると同じ作業が重複する。
**How to apply:** 背景起動の timeout は codex-do の --timeout より長く（例 2000000）する。killed と通知されたら、再起動の前に指示書に書いた出力ファイルがあるかを先に見る。無人席では ~/.claude 配下へ指示書を書けないので、C:\Users\user\work-<名前>\ に置く（[[feedback-headless-register-inbox-early]]）。

## 索引の要約
- 再起動前に出力ファイルを確認・指示書は work-* に置く
