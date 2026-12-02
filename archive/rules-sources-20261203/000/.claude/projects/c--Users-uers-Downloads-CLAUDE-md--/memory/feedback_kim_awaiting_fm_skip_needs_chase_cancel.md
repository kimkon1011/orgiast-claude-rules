---
name: feedback_kim_awaiting_fm_skip_needs_chase_cancel
description: kim-awaiting の fm:（別PCの質問）は --skip しても期限切れメールだと消えない。fleet-chase --cancel が必要で、それは管理PC判定が通る時だけ効く
metadata:
  node_type: memory
  type: feedback
  originSessionId: 849a83ab-1612-41d9-ab16-54ed20021c20
  modified: 2026-11-25T01:30:25.333Z
---

`kim-awaiting.mjs --skip fm:<id>` は内部で `fleet-mail --ack` を呼ぶだけ。元メールが `expired` などの終了状態だと ack が付かず、`~/.claude/fleet-chase/ledger.json` の `inbound-<mailId>` が open のまま残り、返事待ち一覧から消えない（2026-11-25 実測: 31件 skip しても fm は 70件のまま）。ap: は台帳を直接閉じるので効く。

**Why:** 棚卸しで「外した」と報告しても実際は残り、kim に同じ質問が再提示され続ける。

**How to apply:** fm を外した後は必ず `kim-awaiting --list --json` で件数を読み戻す。残っていたら `fleet-chase.mjs --cancel inbound-<mailId> --reason ...` を使う。ただし fleet-chase は `resolveFleetLabel()==='kim-PC'` 以外では `skipped:not-controller` で黙って何もしないので、実行後に ledger の status を読み戻す（000KimPC は REPORTER_LABEL が優先されて kim-PC にならない不具合あり・2026-11-25 時点）。1件40秒かかるので多数は背景実行にする。
