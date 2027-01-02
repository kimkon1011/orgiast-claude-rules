---
name: feedback-nightly-failure-notifications-need-a-watcher
description: 無人ジョブの「失敗しました」Discord 通知は誰も見ない。連続失敗は自動で検知して止めるか報告先を変える
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c4ee5862-95b0-4ef2-8d9c-26049e7abd93
  modified: 2026-09-18T11:18:09.017Z
---

auto-session のフォーム報告自動対応が 2026-09-14〜2026-09-18 の **5日連続で全滅**していたのに、誰も気付かなかった。毎晩 Discord に「1件試行し、1件でPRを作成できませんでした」が届いていたが、通知が届くこと自体が「ジョブは生きている」ように見えて放置された。kim に「これってそのまま放置してしまってないよね。まさか。」と指摘されて発覚。

**Why:** 無人ジョブは「起動した／しない」ではなく「連続何日成功していないか」で監視しないと意味がない。子プロセスが spawn に成功して exit 1 を返すだけのケースは `launchFailed` が立たずフォールバックも発動しないので、外形的にはずっと正常に見える。定型の失敗通知は数日で背景ノイズになる。

**How to apply:**
- 無人ジョブの通知は「N日連続失敗」を別チャンネル/DM で**エスカレーション**する。同じ文面の失敗通知を毎日同じ場所に流し続けない。
- `~/.claude/auto-session/runs/*.summary.md` が **0 バイト**なら失敗。サイズを成功判定に使う。
- 新しい無人ジョブを作ったら、同時に「連続失敗検知」も作る。作らないなら無人化しない。
- 実害の型は [[feedback-exit0-is-not-success]] と同根（exit code や通知の存在を成功の証拠にしない）。根本原因側は [[feedback-handoff-regret-root-cause-every-time]]。

**この件の技術的真因（再発参照用）:** `tools/auto-session.mjs` が `buildCheapCodeArgs` に対象アプリのリポジトリを `repoRoot` として渡していたため `tools/cheap-code.mjs` が解決できず MODULE_NOT_FOUND。修正コミット `1b7d7cc`（ブランチ `fix/auto-session-cheap-code-path`）。同関数に existsSync ガードを追加済み。
