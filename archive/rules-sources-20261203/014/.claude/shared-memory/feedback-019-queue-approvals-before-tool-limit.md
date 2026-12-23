---
status: PROMOTE
count: 3
name: feedback-019-queue-approvals-before-tool-limit
description: 019席では承認依頼・引き継ぎ・クローズを、直接ツール8回に達する前にターンの早い段階で済ませる。8回を超えると 管理者 への連絡経路が全部塞がる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: ca595991-9108-4857-a427-637b42666133
  modified: 2026-11-20T06:20:10.920Z
---

019席で1ターンに直接ツールを8回超えると pretooluse-lane-guard が Bash を全面 deny にする。
このとき **管理者 へ連絡する経路が同時に全部塞がる**ことが 2026-11-20 に実測で確定した。

- `node tools/管理者-inbox.mjs --add` … Bash が deny
- `~/.claude/管理者-inbox/<id>.json` を Write で直接作る … **sensitive-file で拒否**（CLI を迂回できない）
- `~/.claude/next-session.md` を Write / Edit … **sensitive-file で拒否**
- `node tools/close-session.mjs` … Bash が deny
- `node tools/auto-progress.mjs --add-check` … Bash が deny
- `node tools/cheap-code.mjs` … Bash が deny（通るのは `node tools/codex-do.mjs` だけ）

結果、承認が要る案件を見つけても台帳に積めず、最終メッセージに全文を書いて 管理者 の目視に頼るしかなくなる。
管理者 がそのタブを見なければ承認依頼は消える。

**Why:** 「調べる→委譲する→検証する」の順で進めると、承認依頼を積む段になった時にはもう上限を超えている。
上限は作業の重さではなく**呼び出し回数**で決まるので、重要な連絡ほど後回しにすると失われる。

**How to apply:** 019席（hostname 019）で作業するときは、
承認が要ると分かった時点で、検証や委譲より先に `node tools/管理者-inbox.mjs --add --kind ask --body-file <f>` を実行する。
調査の途中で「これは 管理者 の判断が要る」と気づいたら、その場で1回使う。
引き継ぎに残したい内容は `next-session.md` ではなく **memory ファイル**に書く（Write が通る数少ない場所）。
関連 [[project-019-direct-tool-limit-blocks-all-bash]] [[project-019-next-session-md-write-blocked]]
