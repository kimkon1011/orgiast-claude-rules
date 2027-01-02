---
name: feedback_codex_do_large_log_crash
description: "codex-do.mjs は Codex の出力が数十MBになると stderr 蓄積で RangeError: Invalid string length で落ちる。WSL 直叩きは codex が PATH に無く exit 127"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9e8e98b0-2165-4d9f-ab0d-0e787d805b87
  modified: 2026-10-01T11:41:04.532Z
---

`tools/codex-do.mjs` は子プロセスの stderr を文字列に全部ためる（560行付近）。Codex が JSON ダンプや大きな diff を出し続けると数十MB（実測 44MB）で `RangeError: Invalid string length` → wrapper だけ死に、Codex の作業は途中まで本番反映済み・報告なし、になる（2026-09-25 印刷物チェックシート task12）。
WSL 直叩き `wsl -d Ubuntu -- codex exec …` / `bash -lc "codex exec …"` はこの機体では codex が PATH に無く exit 127（2回実測）。codex-do は executor=codex で動く。

**Why:** wrapper が落ちると完了報告も検証結果も残らず、どこまで本番に入ったか Claude が後から読み直すしかなくなる。
**How to apply:** Codex への指示書に「ログには全行を出さず件数と要点だけ。大きな JSON は件数と先頭数件だけ」を必ず書く（以後は落ちていない）。落ちたら exit 1 でも成功扱いせず、本番を Sheets API 等で読み直して到達点を確定する。根本修正（stderr を末尾 N KB だけ保持）は orgiast-main 側の未着手 TODO。関連 [[feedback_codex_exec_hangs_on_stdin]]
