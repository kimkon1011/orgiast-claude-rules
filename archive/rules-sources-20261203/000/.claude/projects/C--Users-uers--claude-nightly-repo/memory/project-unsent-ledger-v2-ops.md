---
name: project-unsent-ledger-v2-ops
description: 送信待ち台帳v2（PR#2814/#2821）の運用要点と、codex-do unattended予算保留・ロック競合の落とし穴（2026-11-26）
metadata:
  type: project
---
送信待ち台帳 v2 は 2026-11-26 に PR#2814（本体）と #2821（ALERT要約化）でマージ済み。毎時タスク OrgiastUnsentLedger は :20/:50、出力は gb-reports\unsent-ledger\ALERT.md（要約）/ALERT-full.md/alerts.json/cards、SUMMARY.md 先頭に UNSENT-ALERT 区間。定期ランナーは --send を渡しても常に dry-run（社内自動送信の毎時実送信は未オプトイン）。kim 通知は kim-inbox 経路のみ（DM経路は作っていない）。

**Why:** 11/25〜26 に催促等の送信が REPORT に埋もれ未送信だった事故の再発防止策。

**How to apply:**
- 手動で `node tools/unsent-ledger.mjs --dry-run` を走らせると、同時刻の定期実行は台帳ロックで exit 1（「台帳処理が実行中・次回再試行」）になる。:20/:50 の直前直後は手動実行を避ける。
- codex-do を `--origin unattended` で呼ぶと unattended_budget で exit 75（翌0時まで保留）になることがある。無指定なら cursor-agent が起動した。cursor-agent は worktree を作らず nightly-repo 本体で作業し、auto-session-rescue がブランチを rescue/ に切り替える（[[project-auto-session-rescue-commits-mid-edit]]）。
- auto-progress --add-check は「社外送信」誤検知で拒否されることがある。
