---
name: delete-approval-reply-example-wording
description: 削除の承認を求めるときの返事例は「削除して」にする。「削除可」だと delete-approval-gate が承認と認めず、kim に聞き直しが発生する（2026-11-19）
metadata:
  node_type: memory
  type: feedback
  originSessionId: fd960e54-d4e4-45df-a244-a167e3083d13
  modified: 2026-11-20T11:01:25.208Z
---

削除の許可を求めるときは、返事の例を「1 削除して」「3つとも削除して」のように **削除して／消して／削除を許可** を含む形で出す。

**Why:** tools/lib/approval-evidence.mjs の approved() は「削除して」「消して」「削除を許可」「OK」「はい」しか承認と認めない。2026-11-19 の TangoMuto 見積の作業で、Claude が返事の例に「3つとも削除可」と書いた。kim がそのとおり返事をしたのに、Drive の trash_file が3件ともブロックされ、聞き直しが1回発生した。

**How to apply:**
- 削除対象のファイルIDは、承認を求めるメッセージ本文に書いておく（Drive の URL に入っていれば通る）。
- 返事の例は「削除して」の形で書く。
- 根本的な直し方は、ゲートに「削除可」を承認語として足すこと（未着手。rules repo に提案する）。
- 削除対象の ID の直後に全角コロン「：」を置かない。delete-approval-gate.mjs の 85 行目で、ID の後に来てよい文字は空白・、。）」』】］/？！, などに限られ、「：」は含まれていない。そのため「r709…：添付なし」と書いた下書き 3 件は、ID が列挙されていないと判定され、kim の「削除して」の後でもブロックされた（2026-11-20）。対象の ID は 1 行に 1 つだけ、ID の後は改行か空白にして列挙する。ゲートの後続文字の集合に「：」を足す修正も rules repo に提案する（未着手）。
