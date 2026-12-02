---
name: feedback_codex_effort_none_noop
description: codex-do の chatgpt_auth_default レーンは effort 未指定だと gpt-6.2-sol が reasoning effort none で起動し、作業せず変更0件で終わる。指示書に「メール送信」等の語があると irreversible 判定で再試行・フォールバックも止まる
metadata:
  node_type: memory
  type: feedback
  originSessionId: ad4e61ef-a221-4176-ae22-89487f451289
  modified: 2026-11-26T07:52:46.955Z
---

2026-11-26 実測: codex-do が gpt-6.2-sol を `reasoning effort: none` で起動し、「承知しました、まだ実施できていません」と返して変更0件・exit 0 で終了した。WSL の ~/.codex/config.toml に effort の指定がない。さらに指示書の禁止事項に「メール送信」という語があると irreversible 判定になり、再試行もフォールバックも止まる。

**Why:** 終了コード0と台帳の status=ok だけを見ると成功に見えるが、実際は何も変わっていない。

**How to apply:** 実装を委譲するときは `--effort medium` を明示し、禁止事項には「送信」ではなく「Gmail への書き込み系 API を呼ばない」のように書く。完了後は必ず `git log origin/main..HEAD` と `git status` で変更とコミットがあるかを読み戻す。根本対策（既定の effort を medium にする codex-do.mjs の修正）は next-session.md の残TODOにある。
