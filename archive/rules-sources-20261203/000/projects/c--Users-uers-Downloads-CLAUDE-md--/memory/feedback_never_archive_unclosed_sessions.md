---
name: feedback-never-archive-unclosed-sessions
description: セッションの自動アーカイブは「クローズ済み」だけ。時間経過だけで判定しない（スマホ Code 一覧を28件誤アーカイブした事故）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 57bf9f7c-df7f-443c-be08-eb3354f10d39
  modified: 2026-10-22T15:30:58.346Z
---

スマホ／claude.ai の Code 一覧（リモートセッション）は、kim がクローズしたものだけアーカイブしてよい。「切断済み＋24h無活動」のような時間だけの判定は禁止。

**Why:** PR #804（2026-10-15）の purge-remote-sessions.mjs が時間だけで判定し、10/16〜17 に未クローズ28件を一覧から消した。kim が「スマホのセッションがめちゃめちゃ減っている」と発見（2026-10-18）。PR #869 で自動実行を止め、28件は `POST /v1/code/sessions/{id}/unarchive` で復元済み。

**How to apply:** 2026-10-22 PR #983 でクローズ済みだけの形で再開した。照合は `GET /v1/code/sessions/{cse}/events` の user/assistant `payload.uuid` ＝ローカル transcript 行の `uuid`（session_id やタイトルでは結べない）。closed 帳簿は誤ることがある（close-session 後に作業継続→末尾「このセッション: まだ閉じない」）ので、末尾の「このセッション:」行も見る。ローカル transcript 側の purge-sessions.mjs にも「72h 放置＝abandoned」で未クローズを移す規則が残っている（VSCode 履歴が対象で、`--restore` で戻せる）。[[feedback-split-sessions-per-task]]
