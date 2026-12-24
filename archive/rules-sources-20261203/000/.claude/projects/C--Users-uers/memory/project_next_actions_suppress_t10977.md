---
name: project_next_actions_suppress_t10977
description: "完了済み T-10977（鳥取 病院前救急 30日〆提出物）が 11/30 3:11 の推奨に再出→suppress 追加 PR #3026（automerge）"
metadata:
  node_type: memory
  type: project
  originSessionId: 9f5d22bb-eb4d-4849-8598-1f196b2a2482
  modified: 2026-11-30T16:15:31.129Z
---

2026-11-30 03時 無人セッション。台帳では完了・11/27 送付済みの T-10977 が next-actions の P1 推奨に出た（nightly-repo 版で生成、除外は Amazon/乳癌のみ）。`config/next-actions-suppress.json` に `(30日〆提出物|T-10977)` を追加した PR #3026 を作成し auto-merge 設定。作業ツリー `C:\Users\uers\.work-na-suppress-t10977`（マージ後に削除許可待ち）。

11/30 03:22 CI 失敗（test×2・test-posix）。落ちたのは無関係の2件「ONBOARDING.md と配布用 CLAUDE.md は軽量化後のサイズの110%以下」と「ConsistentHashRing: distribution is relatively even」（揺れ）。main の直近（fleet directive コミット）も failure。main が緑に戻ったら `gh run rerun <run> --failed` で再実行すれば自動マージされる。

**Why:** 台帳の完了を next-actions が拾わず、無人セッションが毎回再調査していた（[[project_t10977_tottori_prehospital_submission]]）。台帳完了の取り込み漏れ自体は未修正（[[project_pr2526_digest_skip_done]] の型）。
**2026-12-01 効果確認済み（解決）:** PR #3026 は 11/30 08:33 JST MERGED（gh 確認）。12/1 00:14 生成の next-actions.md に T-10977／30日〆 は0件。再調査不要。

**How to apply:** マージ確認後に nightly-repo で next-actions を再生成して消えたか見る。消えていれば再調査不要。
