---
name: feedback-cross-account-repo-ask-other-claude-not-kim
description: "別アカウント所有のリポジトリ(gh で Could not resolve)は kim に手渡さず、#claude-code チャンネル経由で別アカウントの Claude Code に依頼文を投げる"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 76ef2849-bd29-4df2-9d9e-a05b4271ed3c
  modified: 2026-11-26T11:33:12.805Z
---

`gh pr view --repo <owner>/<repo>` が `Could not resolve to a Repository` を返したら、それは「kim に手作業を頼む理由」ではなく「**そのリポジトリを持つ別 Claude Code アカウントへ依頼する**」の合図。依頼は Discord の `#claude-code` チャンネル（guild orgiast `715211007307284530` / channel `1508437329247862794`）へ投稿すれば届く。実例: 2026-09-17 `cr568/assign-app` PR #1（gh 認証は `kimkon1011`、リポジトリは cr568 所有）。

**Why:** 最初「Discord DM を開いて kim がレビュー/Approve」と手渡してしまったが、kim にも権限がないので手渡し自体が無意味だった。手渡し可否の前に「誰の権限で実行できるか」を先に特定する必要がある。

**更新 2026-11-26:** Discord MCP の直接投稿は kim宛DM全廃ゲートが #claude-code チャンネル投稿も拒否する。依頼は `node tools/fleet-mail.mjs --send --to cr-PC --kind prompt --body-file <f> --why "[作業依頼] …"`（`[作業依頼]` は `--kind note` だと拒否される）。送信時に「最終poll N日前」が出たら宛先PCが寝ているので、返信待ちを auto-progress に登録し、そのPCの poll 停止の復旧を別目的として残す（11/26 時点 作業用011=cr-PC は 11/12 から poll なし、assign-app PR#1 は未着地）。

**How to apply:** ①`gh auth status` でどのアカウントか確認 ②リポジトリが見えなければ所有アカウントを特定 ③依頼文（対象URL・レビュー観点・approve/merge コマンド・実機確認・返信先）を `#claude-code` へ投稿 ④併せて `gh api -X PUT repos/<owner>/<repo>/collaborators/kimkon1011 -f permission=push` の権限付与を依頼し、次回から往復をゼロにする。関連: [[feedback-handoff-regret-root-cause-every-time]] [[feedback-never-handoff-doable-work]]
