---
name: feedback_health_signal_is_self_report_not_exit_code
description: 定期ジョブの健全性を終了コードで判定するな。真値はジョブ自身の自己申告(ok/finishedAt)の鮮度で、「申告が無いこと」自体を異常として扱う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8d536c0d-1feb-406a-8453-53cf102972c4
  modified: 2026-09-02T14:41:56.691Z
---

Windows タスクの `LastTaskResult`（rc）は、健全性の判定にも障害の検知にも使えない。
**両方向に嘘をつく**ことを 2026-09-02 に同じ日のうちに実測した。

- **rc=1 でも無事**: `OrgiastAutoSession` は rc=1 だが `~/.claude/auto-session/verify/2026-09-02.json` は
  `verdict: ok` の 38/38 完走。`launcher.log` に「detach pinned worktree に失敗 → **警告は非致命: 継続します** → exit 1」
  があり、無事に終わっても exit 1 を返す経路が実在する。
- **rc を見ても手遅れ**: `OrgiastEveningDigest` は 18:00 に rc=1、`~/.claude/evening-digest-state.json` の
  `lastSentDate` が前日のまま＝**kim にアラート7件＋未処理の判断4件が届いていなかった**。
  さらに悪いことに `~/.claude/logs/nightly-bootstrap-2026-09-02.log` に evening-digest の実行行が**1行も無い**。
  ラッパー `~/.claude/tools/nightly-bootstrap.ps1` が対象実行に到達する前に落ち、**ログを1行も残さず死んだ**。
  本体は手動 `node tools/evening-digest.mjs --dry-run` で exit 0＝スクリプトは健全だった。

**Why:** ログが「無い」障害は、ログを見る監視では永久に見つからない。rc も当てにならないので、
この失敗は**どの既存の仕組みからも観測できなかった**。人が偶然「今日の通知が来てないな」と思うまで誰も気付かない。
これは自動化基盤の中で最も危険な壊れ方で、「表を見れば全部わかる」という前提を根本から崩す。

**How to apply:**
- 健全性の真値は**ジョブ自身の自己申告**（`{job, startedAt, finishedAt, ok, summary}`）＋その**鮮度**にする。
  既に `verify/<date>.json` の `verdict` と `evening-digest-state.json` の `lastSentDate` がこの形なので、
  新しい仕組みを作るのではなく**この形に標準化する**。
- **「申告が無いこと」を異常と定義する**（周期の2倍を超えて未申告なら異常）。これが無ログ death を捕まえる唯一の方法。
- **見張りを対象と同じ場所に置かない**。PC 内の見張りは PC と一緒に死ぬ。GAS など外側に置き、
  見張り自身の最終稼働時刻も人が毎日見る画面に出す（見張りの死に誰が気付くかを設計する）。
- ラッパースクリプトは**1行目で started を送る**。「開始したのに終了申告が無い」を検出可能にする。
- rc は補助情報として記録してよいが、**判定条件に入れない**。
- 同型: [[feedback_exit_zero_hides_nightly_batch_failure]] [[feedback_running_process_keeps_prefix_code]]
  [[feedback_distributed_tooling_silent_noop]] [[feedback_time_gated_script_skips_in_daytime]]
- 設計への反映: [[project_ai_ops_target_model]] の G0（`~/.claude/design-ai-ops.md` §2 G0）
