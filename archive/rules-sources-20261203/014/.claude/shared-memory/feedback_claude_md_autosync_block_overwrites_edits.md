---
name: feedback-claude-md-autosync-block-overwrites-edits
description: ~/.claude/CLAUDE.md の BEGIN/END 自動同期ブロック内を直接編集しても次の同期で消える。正本は公開repoのONBOARDING.md
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 205f062d-b38d-4b2b-8be8-52be1c3fad68
  modified: 2026-08-26T04:19:45.607Z
---

`~/.claude/CLAUDE.md` の `<!-- BEGIN: オージャスト共通ルール (自動同期 YYYY-MM-DD) -->` 〜 `<!-- END: オージャスト共通ルール -->` に挟まれた範囲（§1.x / §2.x の共通ルール全部）は、**`orgiast-claude-rules` の `ONBOARDING.md` から毎回再生成される**。ここを直接編集しても**次の自動同期で丸ごと上書きされて消える**。

**Why:** 2026-08-26、Drive 整理の知見を §2.9 に書き足したが、同セッション中の自動同期で消えた（`grep -c` が 0 件）。「ローカルに書いたから残った」と報告した直後に失われており、**編集した気になって実際は何も永続化されていない**状態が起きうる。

**How to apply:**
- 共通ルールを変えるときは **`orgiast-claude-rules/ONBOARDING.md` を変更して push する**。ローカルの CLAUDE.md を編集しない。
- ローカル CLAUDE.md に書いてよいのは **BEGIN マーカーより上（このPC固有の恒久設定）だけ**。
- 編集後は必ず `grep -c "<追記した特徴的な語>" ~/.claude/CLAUDE.md` で **read-back verify** する。同期は任意のタイミングで走るので、書いた直後に消えることがある。
- `~/.claude/rules/orgiast-onboarding.md` も同じ経路で配られるキャッシュ。ここも正本ではない。
- **注意**: `~/orgiast-claude-rules` は Claude Code の作業ディレクトリ外なので編集も git 操作も auto mode classifier にブロックされる。作業ディレクトリ内のクローン（`C:\Users\uers\Downloads\orgiast-claude-rules`）を使う。
- この repo は **PUBLIC**。個人メールアドレス・Drive のフォルダID・webhook を本文に書かない（2026-08-26 時点でどちらも未混入）。

関連: [[feedback_distributed_script_cache_and_versioning]] [[feedback_onboarding_marker_false_match]] [[feedback_execute_verify_before_done]] [[feedback_drive_workfile_is_shared_editable]]

## 索引の要約
- 正本はONBOARDING.md。read-back必須
