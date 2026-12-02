---
name: project-booth-feedback-ledger-stale
description: ブース制作アプリの不具合要望は ~/.claude/booth-feedback-ledger.json が stale で、完了済みを new のまま保持する。未対応件の正本はライブAPI(booth-feedback-intake.mjs --list)のみ。2026-10-09 実測
metadata:
  node_type: memory
  type: project
  originSessionId: 7d1e709e-757a-4b70-9dd0-4ad24bc4fe15
  modified: 2026-10-08T17:49:43.889Z
---

# ブース制作アプリ 不具合要望: 未対応件の正本はライブAPI、ledger は stale（2026-10-09 実測）

- 取得（正本・読み取り専用）: `node C:/Users/uers/orgiast-main/tools/booth-feedback-intake.mjs --list --json`
  - 接続先は `~/.claude/booth-feedback.env` の `BOOTH_FEEDBACK_URL` / `BOOTH_FEEDBACK_TOKEN`（GAS WebApp, action=feedback）。
  - シート: `1t6eMvbPIu17m7hbv6foJcvd-fXrJkZqrePb8P6njxGI` の `不具合要望`（＝ `src/Feedback.js` の `_FEEDBACK_MASTER_SS`）。
- **`~/.claude/booth-feedback-ledger.json` の `lastStatus` は信用しない。** `--list` は ledger を更新せず、更新されるのは `--resolve` 実行時と通常注入時の item.status のみ。2026-10-09 時点で ledger は row20/21/22/23/24/25/30 を "new" のまま保持していたが、ライブは open=3（row27/28/29）で、それらは既にシート上 done だった。
- done 化は `--resolve <key> --status done --note '<文言>'`（GAS の resolveFeedback を叩き、シートの状態列と対応メモを書く）。

**Why:** ledger を信じると、完了済みを再実装して 1 周を丸ごと空費する（実際 iter62 で row30/21/20 は反映・done 済みだった）。

**How to apply:**
- ブースの未対応を数えるときは必ずライブ `--list --json` を実行し、ledger は無視する。
- 「実装済みだが未反映／未 done」を見分けるには、`git -C <repo> log --grep="\[FB:<key>\]"`（コミットメッセージ末尾に `[FB:<key>]` が入る運用）と `scratch/iter*-evidence/` の deploy・read-back 記録を見る。
- 関連: [[project-app-feedback-table-shared-across-apps]]（営業アプリ側は Supabase app_feedback、宛先は page_path で判定）
