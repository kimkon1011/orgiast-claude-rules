---
name: feedback-kim-operates-all-seats
description: nishi@・cr@・seisaku-team@・Genba(genbateam.toho) の席も kim 本人が見ている。どのPCでも user=kim として扱い、kim が別PCにいる前提の手渡し・判断依頼の転送をしない（kim 2026-10-28）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 456a69e5-182f-4fcb-a12b-56a66110ce7f
  modified: 2026-10-28T09:46:59.808Z
---

nishi@orgiast.jp・cr@orgiast.jp・seisaku-team@orgiast.jp・genbateam.toho@gmail.com（Genba）の Claude Code セッションも kim 本人が操作して見ている。どの席でも user=kim として扱い、kim の好み・厳命・判断基準をそのまま適用する。

**Why:** kim-PC で話した内容が他アカウントに反映されず、同じ話を繰り返していた。原因は配布側にあり、①受信側の索引冒頭に「このPCの user は別人」と注記していた、②user 型（kim の役割・プロフィール）を配っていなかった、③webhook や40桁hexを含む memory を丸ごと除外していた、④夜間 publish が Vercel の ETIMEDOUT で4夜落ち、再試行がなかった、の4つ。さらに⑤対話セッションの質問を kim-PC へ `[判断依頼]` として二重に転送していた（PR #1230 で修正）。

**How to apply:**
- 他の席で「kim-PC に確認します」「kim さんに伝えてください」と書かない。その場で直接聞く。
- fleet-mail で kim-PC に送るのは、kim-PC の Discord・ローカルファイルなど kim-PC でしか触れない資源を使う作業依頼だけにする。
- 対象アカウントの正本は orgiast-claude-rules の `tools/lib/kim-operated.mjs`。社員本人が使う席（例: 東邦2階HP＝木下さん）は従来どおり別人として扱う。
- kim-PC 側で知見を残すときは、他の席にも届く前提で書く（user 型は `user_` で始まる名前にしないと配られない）。

関連: [[project_memory_full_share_pipeline]] [[feedback_split_sessions_per_task]]
