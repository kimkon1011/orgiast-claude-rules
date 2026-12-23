---
count: 2
name: feedback_allow_rules_are_per_tool
description: permissions.allow はツール別。Bash(...) は PowerShell ツールでの同じコマンドを許可しない（拒否の誤診→不要な手作業依頼の原因）
metadata: 
  node_type: memory
  type: feedback
---

`~/.claude/settings.json` の `permissions.allow` の**括弧の外はツール名**であって「コマンドの許可」ではない。`Bash(gh pr *)` が入っていても、**PowerShell ツールで `gh pr merge 182 --squash` を叩くと拒否される**（2026-09-01 実測）。**同じコマンドを Bash ツールに替えただけで即通った**（PR #182 マージ成功）。PowerShell 経由で通したいなら `PowerShell(*gh pr merge*)` のような別ルールが要る（settings には `PowerShell(*vercel env add*)` 等の前例あり）。

**Why**: これを「auto モードの classifier に止められた」と誤診すると、**既に許可済みの操作を 管理者 に1クリック手作業で振ってしまう**（2026-09-01 に実際に AskUserQuestion まで出した＝[[feedback_minimize_user_work_absolute]] 違反）。さらに「allow を足すか」と聞くのは、足す必要がないのに承認を求める無駄な往復になる。

**How to apply**: 拒否されたら順に、①**同じコマンドを Bash ツールで**実行し直す ②`settings.json` の allow を grep して**そのコマンドがどのツール名で許可されているか**確認する ③本当にどのツールでも未許可なら [[feedback_gh_pr_merge_blocked_by_classifier]] の3択提示へ。Windows でも `gh` / `git` / `node` は Bash ツール（Git Bash）から動くので、①はほぼ常に打てる。allow の中身は前方一致なので `cd X && …` の形にも注意（[[feedback_allowlist_breaks_on_compound_command]]）。
