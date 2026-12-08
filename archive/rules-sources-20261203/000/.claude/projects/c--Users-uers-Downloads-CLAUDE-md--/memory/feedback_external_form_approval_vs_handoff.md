---
name: external-form-approval-vs-handoff
description: 社外フォームの送信は「承認だけ」をもらい、入力・下書きの修正は承認を待たずに先に済ませる。下書きの直しを承認待ちの対象に含めない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 03af5a9e-01f6-491e-b415-c5a12dabf47e
  modified: 2026-11-21T02:01:52.592Z
---

社外フォーム（弁護士会・ひまわりほっとダイヤルの予約など）は、送信だけが kim の承認対象。下書きの入力内容の更新や項目の準備は、承認を求める前に Claude が全部済ませておく。

**Why:** 2026-11-19、労働審判の弁護士相談予約で、予約フォームの下書き（C:\Users\uers\terminals\saiben1119\form-fields.json）を「送ってよいか」と kim に出した後で、Claude 自身が相談内容の文面を直した。handoff-regret-gate が「手渡した作業を後で自分でやれた」と検出した。下書きの更新は最初から Claude の作業で、承認と一緒に出す必要はなかった。

**How to apply:** 社外送信の承認を求める前に、下書きの全項目を最新の事実（文書の版、既送書面、日程）に合わせて直し終えてから、「この内容で送ってよいか」だけを1回聞く。送信後の作業（内容の読み戻し・報告）も Claude が行う。

関連: [[feedback_hook_block_fix_not_handoff]] [[feedback_never_handoff_doable_work]]
