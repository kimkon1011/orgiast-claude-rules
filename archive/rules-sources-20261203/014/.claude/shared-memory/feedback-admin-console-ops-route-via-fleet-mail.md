---
status: PROMOTE
count: 4
name: feedback-admin-console-ops-route-via-fleet-mail
description: 管理コンソール専用操作(DWD等)は user に手順を渡す前に、まず fleet-mail で管理者PC(管理者-PC)の Claude に依頼する
metadata:
  node_type: memory
  type: feedback
  originSessionId: cdc529a3-fd82-472a-a1ac-cdd878f9ed47
  modified: 2026-10-15T09:43:24.676Z
---

Google Workspace 管理コンソールでしかできない操作（DWD のスコープ追加など、API が無いもの）が必要になったら、**user（cr 等）に手順を渡す前に、まず fleet-mail で 管理者-PC の Claude Code に依頼する**（`node tools/fleet-mail.mjs --send --to 管理者-PC --kind prompt --body-file <file> --why ...`）。依頼本文には、実測済みの既存スコープ・追加後の完全な値・触らない項目・完了判定を書く。返信待ちと反映検知はバックグラウンドの見張り（scope 別トークン取得＋`--sent-status <id>`）で行い、user への手渡しはしない。管理者-PC が「不可」と返した時だけ、理由を添えて人に頼む。

**Why:** 2026-10-13〜15 アサインアプリ応募分析で、DWD への gmail.readonly 追加を cr に手順付きで繰り返し手渡した（36h 待っても未実施）。cr から「userの手間をかけさせない。Claude code 間でやり取りしたらできるでしょ」と指摘。原因は「API が無い＝人の作業」と短絡し、管理者アカウントの PC の Claude（fleet-mail の宛先）を経路の候補に入れていなかったこと。cr 本人は特権管理者でない可能性も高く、手渡しはそもそも宛先違いだった。

**2026-10-15 追記（実測）**: `--kind prompt` で送ると 管理者-PC の自動受付（ヘッドレス）が1〜2分で処理し、実施せずに設定警告文だけを返した（mail-20261015093544540-3469）。人の判断・管理画面操作が要る依頼は、最初から本文先頭を `[判断依頼]` にした `--kind note` で送る（管理者-PC 側で「管理者 の判断待ち」に登録され、対話セッションに出る）。返信の有無ではなく、対象（DWD ならスコープ別トークン取得）を直接見張って完了を判定する。

**How to apply:** 手渡し判定で「user でないと無理」と書く前に、経路リストへ「fleet-mail で 管理者-PC に依頼」を必ず入れて実際に送る。fleet-mail の `--send` が `read-back mismatch` で落ちても行はシートに残る（status new）ので再送しない。ID は `~/.claude/fleet-mail-sent.jsonl` の最終行で確認する。関連 [[assign-app-mail-sendas-route]] [[feedback-try-fleet-mail-before-handoff]] [[feedback-shared-config-steps-no-pingpong]]

## 索引の要約
- 管理コンソール専用操作(DWD等)はuserに渡す前にfleet-mailで管理者-PCのClaudeへ依頼。read-back mismatchでも行は残る=再送しない