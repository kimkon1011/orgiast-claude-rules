---
name: platform-bash-tool-empty-path-fallback-powershell
description: Bash tool が PATH 空で全コマンド exit 127 になるセッションがある。1回で見切って PowerShell tool へ切り替える
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b95363c0-d5ad-416e-9c54-5afd2c2ef4bf
  modified: 2026-09-20T04:16:17.732Z
---

auto mode の指示は「作業は極力 Bash tool で」だが、このPCでは **Bash tool の PATH が空で `git` `cat` `grep` すべて `command not found` (exit 127)** になるセッションが実在する（2026-09-20 実測。3コマンド全滅、tool 側の環境依存でコマンド側の問題ではない）。

**Why:** 同じコマンドを言い換えて撃ち直すと1往復ずつ溶ける。127 は「そのコマンドが無い」ではなく「この Bash tool に PATH が無い」のサインなので、リトライしても永久に通らない。

**How to apply:** Bash tool が exit 127 を返したら **その時点で Bash を捨てて PowerShell tool に切り替える**（絶対パスで叩き直さない）。ファイル読み書き・検索は Read / Grep / Edit の専用ツールに寄せる。auto mode の「Bash 優先」は Bash が動く時だけの話で、動かないセッションでは専用ツールが正。関連: [[feedback_sandboxed_bash_cannot_spawn_windows_exe]]、[[feedback_classifier_coexistence_bash_rules]]
