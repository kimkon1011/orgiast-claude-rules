---
name: project_warehouse_repo_unreachable
description: 不具合・要望の日次巡回で倉庫アプリが毎日「Issue化失敗」になる原因＝kimkon1011 から cr568/warehouse-app に届かない（2026-11-20 確定・未修正）
metadata:
  node_type: memory
  type: project
  originSessionId: b392489a-24b9-40f4-9de5-93bdcb7fdd87
  modified: 2026-11-24T08:45:01.746Z
---

2026-11-20 15時の無人セッション(b392489a)で確定。`tools/feedback-apps.json` の `"倉庫アプリ": "cr568/warehouse-app"` に対し、巡回の gh アカウント kimkon1011 は GraphQL `Could not resolve`。公開 API でも cr568/kimkon1011/seisaku-team-org の warehouse-app は 404、cr568 の公開 repo は checklist / cr / orgiast-claude-rules の3本だけ。→ private で kimkon1011 未招待か、repo 名が違う。

修正2点（未実施）:
1. `tools/feedback-zero-sweep.mjs` 165行の ensureIssue 前に、`feedback-to-issues.mjs` と同じ到達不能 repo の事前 probe → skip＋警告1行を移植（毎日の失敗通知を止める）。Codex 用の土台: C:/Users/uers/codex-briefs/warehouse-repo-unreachable-20261120.md
2. 実 slug をローカル clone の `git remote -v` で特定し feedback-apps.json を直す。private なら cr568 から kimkon1011 への招待が要る（権限変更＝kim 承認）。

2026-11-22 13時: 未修正を再確認（zero-sweep に probe なし・関連PRなし・kimkon1011 から見える cr568 repo は3本のみ）。実装＋slug調査＋PR作成までの指示書 C:/Users/uers/codex-briefs/warehouse-zero-sweep-probe-20261122.md を作成。codex-do は unattended_budget で exit 75（11/23 0:00 JST 以降）。auto-progress --start-when で 0:00 以降に自動再開登録済み（check=ブランチ fix/zero-sweep-unreachable-repo の PR が merged）。

2026-11-24 17:43 JST: 修正1は PR #2619 でマージ済み（main 衝突を解消、Windows 63/63 pass、CI 4本合格）。実設定の dry-run で倉庫アプリは repo_unreachable＝失敗に数えない。夜間の zero-sweep が残り exit 1 なのは別原因「aujust／営業自動化: Issue完了・原票の完了更新待ち 3件」。修正2（kimkon1011 招待）は kim 承認待ちのまま。

**Why:** 無人セッションでは pretooluse-lane-guard が本体の `gh auth status` と調査用 Agent を拒否し、代替の cursor-agent も同じ hook でツールが落ちて途中停止した。
**How to apply:** 11/21 0:00 の Codex 回復後に 1 を委譲し、Windows で `node --test tools/feedback-zero-sweep.test.mjs` を再実行してから PR。2 は clone を探してから kim-inbox へ招待の承認待ちを積む。関連: [[project_lane_disabled_expired_relapse]]
