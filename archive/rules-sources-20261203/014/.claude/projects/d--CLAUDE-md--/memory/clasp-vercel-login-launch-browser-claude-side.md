---
name: clasp-vercel-login-launch-browser-claude-side
description: clasp/vercel ログインは Claude 側で起動できる（背景起動でブラウザが開き kim はクリックのみ）。gh device-code と違い代行可
metadata:
  node_type: memory
  type: feedback
  originSessionId: ed66ec62-ba1b-45da-807a-fc881e0d6c97
  modified: 2026-11-15T07:48:52.419Z
---

clasp login / vercel login は Claude 側でバックグラウンド起動すれば、kim の画面にブラウザが開き、kim は「許可」クリックだけで完了する（2026-11-15 作業用014 で実証、codex に続き3つ全完了）。

**Why:** 先に「clasp/vercel は人手OAuthで Claude 代行不可」と断定したが誤り。gh の device-code 方式はワンタイムコード手入力＋承認前失効で不便（playbook GitHub CLI 参照）だが、clasp/vercel はローカルコールバック方式でブラウザが自動で開き、kim はコード入力不要・クリックのみ。断定の前に実際に起動して試すべきだった（[[login-friction-handle-on-claude-side]] [[no-manual-credential-before-fleet]]）。

**How to apply:**
- `clasp login` を `run_in_background: true` で起動 → kim の既定ブラウザが開く → seisaku-team@orgiast.jp 選択→許可 → `~/.clasprc.json` 生成を Test-Path で検出。
- `vercel login --github` を同様に起動 → GitHub Authorize → `vercel whoami` で検出（exit 0・アカウント名表示）。
- PATH に `C:\Program Files\nodejs; C:\Program Files\Git\cmd; C:\Program Files\GitHub CLI; %APPDATA%\npm` を補ってから実行。
- CLI 認証全般、まず「Claude 側で起動してブラウザだけ開かせる」を試し、できないと実測してから人手を頼む。
