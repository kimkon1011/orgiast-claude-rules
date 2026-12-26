---
name: feedback-always-state-which-account-opens-the-url
description: URL を出すときは必ず「どのアカウントで開くか」と、既定値が意図と違う選択肢を併記する
metadata:
  node_type: memory
  type: feedback
  originSessionId: a8106b73-bea0-4e95-818c-246ea6f46ca0
  modified: 2026-10-04T05:04:52.757Z
---

リンクを user に渡すときは、**そのURLをどのアカウントでログインして開くのか**を必ず同じ場所に書く。形式は `<URL>（**<アカウント名>** で開く）`。既定アカウントと違う場合は「シークレットウィンドウで開く」も添える。

あわせて、画面操作を頼むときは **選択肢の既定値が意図と違う箇所** を明示する。「Role を Admin にして」だけでは足りず、「未選択だと Write が既定で入るので必ず Admin を選ぶ」まで書く。

**Why:** 2026-10-04、`https://github.com/seisaku-team-org/makimono-cli/settings/access` を kim に渡したが、どのアカウントで開くかを書かなかった。kim の既定ブラウザアカウントは個人 Gmail / kimkon1011 で、このURLは seisaku-team-org でしか開けない。kim から「これはどのアカウントで開くのかな？毎回開くアカウントを必ず一緒に伝えるように」と指摘された。同じ回で、Add people の Role を選ぶ手順は書いたが「未選択だと Write が既定」と書かなかったため、admin で依頼した招待が `permissions: "write"` で発行された（`gh api repos/.../invitations` で確認）。Google Workspace は `/a/orgiast.jp/` と `?authuser=` のルールで既に吸収されているが、GitHub / Vercel / npm / X / Discord / Supabase には同等の仕組みが無く、URL だけでは誰も正しいアカウントに辿り着けない。

**How to apply:**
- URL を書く行に必ずアカウント名を入れる。デスクトップのショートカットを配る場合はファイル名か本文にも入れる。
- 複数アカウントを使い分けるサービス（GitHub の kimkon1011 / seisaku-team-org、Google の kim@orgiast.jp / 個人 Gmail）は、どちらで開くかを書かない限り手順として未完成とみなす。
- UI 操作を頼むときは、既定値が意図と違うドロップダウン・ラジオを先に洗い出して「ここは既定が X なので Y に変える」と書く。
- 結果は API で読み戻して確認する（招待なら `gh api repos/<owner>/<repo>/invitations` で `permissions` を見る）。画面のスクショだけでは Pending 行に Role が出ないので判別できない。

恒久化済み: `~/.claude/CLAUDE.md` 冒頭、および共通ルール `ONBOARDING.md` の 1.5.0（kimkon1011/orgiast-claude-rules の main、commit f3a17f0）。全PCは `/main/` の raw を参照するので自動で行き渡る。

関連: [[feedback-nontechnical-full-procedure]] / [[feedback-file-reference-always-link]] / [[feedback-external-state-evidence-expires-across-sessions]]
