---
name: feedback_onboarding_distributed_generic
description: ONBOARDING.md は全社員に配布される→kim固有値をハードコードせず運用者自身の環境に汎用化して書く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 85617222-581a-4d38-a234-4f5fdc5418cb
---

`Downloads/CLAUDE.md配布/ONBOARDING.md`（および Drive ハブ claude-common-rules 経由で同期される共通ルール）は **kim 以外の社員（seisaku-team, nishi 等）の Claude Code にも配布・適用される**。したがって ONBOARDING に書く内容は常に「読み手＝運用者自身の環境」で成立する汎用形にする。

**Why:** kim 固有値（`kim@orgiast.jp`、kim のマイドライブ ID、kim のローカルパス `c:\Users\uers\...`、kim 個人の Vercel/GitHub アカウント名など）をそのまま書くと、他社員の環境では動かない／その社員が開けない。特に `?authuser=kim@orgiast.jp` を固定すると、他社員のClaudeがkim固定リンクを生成し**受け手本人が開けない**（2026-07-07 kim 指摘）。

**How to apply（ONBOARDING/共通ルールを編集するとき毎回）:**
- アカウント/メールは **`{運用者自身のメール = その環境の userEmail}`** と汎用表記（kim環境=kim@orgiast.jp、seisaku-team環境=seisaku-team@orgiast.jp）。特定個人をハードコードしない。
- ローカルパス・個人フォルダID・個人アカウント名も「自分の〜」と一般化、または例として `（例: ...）` 明示。
- 「自分以外の人に渡すリンク」は authuser を付けない等、**配布先が第三者になるケースを常に想定**。
- 対比: **kim 私物の `~/.claude/CLAUDE.md` と本 memory 群は kim 固定でよい**（本人環境のみで読まれる・非配布）。配布物(ONBOARDING/common-rules)だけ汎用化する、の二層で管理。
- 具体反映例: Google Workspace URL ルール（[[feedback_google_workspace_url_format]]）で Drive authuser を `{運用者自身のメール}` に汎用化。[[project_orgiast_onboarding_guide]] [[feedback_retrospective_docs]]
