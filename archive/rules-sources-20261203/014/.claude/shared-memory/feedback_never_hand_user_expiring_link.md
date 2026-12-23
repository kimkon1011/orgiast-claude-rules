---
name: feedback-never-hand-user-expiring-link
description: 期限付き認証URL(デバイスフロー等)をそのまま user に渡さない。失効しない固定リンクに包んでから渡す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1af73cee-e0d4-47a0-b944-b3ba04fce341
  modified: 2026-09-01T09:05:21.281Z
---

OAuth デバイスフローの認可 URL のような**期限付きリンクを、そのまま user に渡してはいけない**。
user が開く前に失効し、「もう一度出します」の往復が発生する。**失効しない固定入口に包んでから渡す。**

**Why:** 2026-09-01 実害。Genspark CLI の `gsk login --no-open` が出す
`https://www.genspark.ai/api/cli_auth/verify?code=...` を「10分以内に開いてください」と添えて渡したが、
kim が開く前に 600 秒が経過して `Authorization expired` で exit 1。キーは保存されず、リンクは死に、
渡し直しが必要になった。「10分以内に」と急かすこと自体が user の都合を無視した設計。

**How to apply:** ローカル HTTP サーバで包む。user には `http://127.0.0.1:<port>/` の**固定 URL** だけを渡し、
アクセスされた時点で**その場で新しい認可コードを発行**して 302 リダイレクトする。
これなら user はいつ開いても通り、渡すリンクは一度きりで貼り替え不要（配布物は貼り替え不要の原則と同じ）。
実装例: `~/orgiast-claude-rules/tools/gsk-login-keeper.mjs`
（127.0.0.1 のみバインド / 540秒以内は同じ URL を再利用 / 認可完了で `~/.claude/<service>.env` に自動保存して自終了）。

一般化: user に渡すものが「時間・回数・順序に依存して壊れる」なら、それは渡す前に包むべき合図。
待ち受け・再発行・保存は全部こちら側でやる。user に残す操作は「開いて許可」の1回だけにする。

関連: [[feedback-minimize-user-work-absolute]] [[feedback-max-automation-minimum-handoff]] [[feedback-nontechnical-full-procedure]]
