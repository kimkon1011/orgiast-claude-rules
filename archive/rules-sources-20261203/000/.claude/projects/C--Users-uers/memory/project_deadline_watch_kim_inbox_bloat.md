---
name: project-deadline-watch-kim-inbox-bloat
description: "kim-inbox 台帳の肥大（11/22 時点 9,254件）でロック競合。保管庫化は未着地、Codex 指示書あり。DeadlineWatch Gmail 取込は 11/22 02:40 にエラー0"
metadata:
  node_type: memory
  type: project
  originSessionId: 7d822ad4-4dfe-4b33-b95c-37e546ce97f2
  modified: 2026-11-25T10:13:00.381Z
---

2026-11-19 確定: \OrgiastDeadlineWatch が失敗。deadline-watch.mjs が行ごとに `kim-inbox.mjs --add` を子プロセスで呼び、`locked('info-aggregation')` 内の listItems が全件を読むため各呼び出し約60秒 → timeout。

2026-11-22 03:50 再確認: 保管庫化は未着地（open PR なし、nightly-repo の kim-inbox.mjs 最新は #2544）。台帳は 9,254件（閉じた項目 8,195・未回収 1,059）、`.stale-*` 523件、`.tmp` 29件。`lost-prompt-scan.mjs` が addItem をループして 02:47 から1時間以上ロックを取り続け、他の `--add` は待ち10秒で「台帳が使用中です」。回避は addItem を import して最大30回再試行（24回目≒4分で通過）。

DeadlineWatch 側（PR#2541）: 11/22 02:40 実行はエラー0。kim@ 箱は取込位置 11/22 01:37 JST まで追いつき、seisaku-team@ 箱はページ送り途中で取込位置 11/13 のまま（次回 11/23 02:40 後に確認）。

2026-11-22 08:40: Codex が実装し PR #2559（fix/kim-inbox-archive-closed）作成。Windows 関連テスト139件・CI 4件合格、diff --check 空、合成9,000件で addItem 877→187ms。無人指示の「本番反映禁止」によりマージせず、承認依頼を notify-kim でスプール（id ec580ef4…）。08:41〜08:44 も `--add` は「台帳が使用中です」で3回失敗（lock 保持 PID 51984）→ ロック中は `notify-kim.mjs --kind ask --body-file` のスプール経路が通る。Codex レーンは lane-doctor probe exit 1 でも codex-do 主経路は完走（lane-repair-log に fixed 記録）。

2026-11-22 09:35 JST: kim 承認で PR #2559 マージ（bbad8094）。nightly-repo 反映後 `--archive-closed --apply` で 863件＋ロック残骸552件を .archive/ へ移動。`--show` は1.4秒。注意: notify-kim でスプールした PR マージ承認 ask は受信箱に見つからなかった（merge-request 分類で別経路に回った疑い）→ PR マージ承認は notify-kim ではなく最終メッセージで聞く。pr-merge.mjs は cwd がリポ外だと gh が失敗するので `gh pr merge -R` を使う。

2026-11-25 16:50: ロック起因の失敗は解消（11/24〜 完走）。11/25 08:30 の exit 1 は別原因＝D-007 の auto-close で根拠 Gmail スレッド 1a1b6fefb78ad924 が 404。指示書 Downloads/codex-briefs/deadline-watch-autoclose-404.md（404 は sourceMissing に記録し exit 0）を Codex 復帰（11/25 17:02）以降に codex-do。

2026-11-25 19:1x（無人 34066253）: 実行指示書 Downloads/codex-briefs/deadline-watch-autoclose-404-run.md を作成し codex-do → exit 75 deferred（unattended_budget、retryAt 11/26 0:00 JST）。auto-progress に「DeadlineWatch 404修正PR」として 0:00 以降の自動再開を登録済み（check=ブランチ fix/deadline-watch-autoclose-404 の PR 存在）。再開時は先に gh pr list --head で着地確認。

**Why:** 閉じた項目を毎回全件読む設計が根本。重複排除が閉じた項目を参照するため、単純移動では再提示事故が起きる。

**How to apply:** Codex 指示書 `C:\Users\uers\Downloads\CLAUDE.md配布\codex-brief-kim-inbox-archive-20261122.md`（保管庫 `.archive/` へ移動＋照合用索引＋addItems 一括化）を codex-do へ。着地確認は `git -C ~/.claude/nightly-repo log -5 -- tools/kim-inbox.mjs`。マージ後に実データへ `--archive-closed --apply`、`node ~/.claude/nightly-repo/tools/deadline-watch.mjs` で EXIT=0。無人セッションは next-session.md を書けないので結果は kim-inbox info へ [[feedback_unattended_next_session_edit_denied]]。片付けは削除でなく移動（組織指示12）。
