---
name: feedback-repo-visibility-via-webui
description: GitHub repo の visibility 変更は GitHub Web UI で行う。gh CLI は classifier ブロックされる
metadata:
  type: feedback
---

GitHub repo の **visibility 変更（public ⇄ private）** は Web UI で行うこと。`gh repo edit --visibility public` を試すと classifier がブロックする。

**Why:** 2026-05-26、`kimkon1011/orgiast-claude-rules` を public 化しようとして classifier に止められた。理由は「内部設定（Drive folder ID 等）の永続公開化は明示的承認が必要」。AskUserQuestion で「Public 化する（推奨）」と回答済みだったが、classifier はそれを承認カウントしなかった。既存ルール [[feedback-prefer-github-webui]] の通り、repo 設定変更は元々 Web UI が望ましい運用。

**How to apply:** repo を public/private 切替したいときは、最初から user に直リンクを案内する。`gh repo edit --visibility` は試さない。直リンク形式: `https://github.com/<owner>/<repo>/settings` → Danger Zone → "Change repository visibility"。関連: [[feedback-prefer-github-webui]] / [[feedback-credential-injection-classifier-block]]
