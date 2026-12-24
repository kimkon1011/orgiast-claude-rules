---
name: feedback_red_ci_hides_broken_downstream_job
description: "CI が長期間 red だと needs: の後段 job が skip され続け、その job 自体の欠陥が何ヶ月も隠れる。緑にした直後は必ず後段の初回実行を見届ける"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a445f4b4-d136-49d5-9f47-8ba7ef77e699
  modified: 2026-08-29T23:44:53.179Z
---

**`needs:` で繋がった後段 job は、前段が落ちている間ずっと `skipped` になる。前段を直した瞬間に、後段が「初めて実行されて」落ちる。**
だから CI を赤から緑にする作業は、前段が緑になった時点では終わっていない。**後段の初回実行まで見届けて初めて「CI が通った」と言える。**

**Why**: 2026-08-28、購買部管理アプリの CI は main で**数週間ずっと failure** だった（`Lint / Typecheck / Test` が
`/admin/audit` の prerender で `ECONNREFUSED`＝ビルド時に DB へ繋ぎに行っていた）。
これを `export const dynamic = 'force-dynamic'` で直したら、`needs: quality` の `E2E (Playwright)` が**初めて起動して全 spec 失敗**した。
原因は `playwright.config.ts` の `webServer: process.env.CI ? undefined : {...}` ——
**CI ではサーバを起動しない設定なのに、workflow 側も起動していなかった**。
つまり E2E はこのリポジトリで**一度も CI で成立したことがなかった**のに、
`skipped` は赤くも緑にもならないので、PR チェック欄を見ても誰も気付けなかった。

**How to apply**:
- 前段を直したら `gh run watch <id> --exit-status --compact` で**後段まで**見る。「前段が緑になった」で報告しない。
- 着手前に「その job が過去に一度でも成功したか」を確認する:
  `for r in $(gh run list --branch main --limit 6 --json databaseId -q '.[].databaseId'); do gh run view $r --json jobs -q '.jobs[] | select(.name|test("E2E")) | .conclusion'; done`
  全部 `skipped` なら、その job は**未検証**であって「通っている」ではない。
- Playwright を CI で使うなら `webServer` を CI で `undefined` にしない。
  `command: process.env.CI ? 'pnpm build && pnpm start' : 'pnpm dev'` ／ `reuseExistingServer: !process.env.CI` にして、
  workflow の E2E ステップに build job と同じダミー env（`DATABASE_URL` 等）を渡す。
- Next.js で DB を参照するページは `export const dynamic = 'force-dynamic'` を**route group の layout に置く**（配下の全ページに効く）。
  ページ個別に付けて回ると付け漏れが残る。

**この時に重なっていた「前段そのものを8秒で殺す」バグ（2026-08-28 同日に判明）**:
`pnpm/action-setup` の `with.version: 9` と package.json の `packageManager: "pnpm@9.15.0"` を**両方**書くと
`Error: Multiple versions of pnpm specified` で setup が即死し、以降の全ステップが飛ぶ。
どちらか一方だけにする（`packageManager` を唯一の情報源にして workflow の `version:` を消すのが安全）。
これが直った途端に format:check → build → E2E と**隠れていた障害が順に出てくる**ので、
1つ直して緑を期待せず「次に何が出るか」を前提に連続で回すこと。

関連: [[feedback_gha_step_silent_skip_on_prior_failure]]（同じ「skip は赤く見えない」問題のステップ版）、
[[feedback_ci_must_gate_the_deploying_branch]]、[[feedback_exit_zero_hides_nightly_batch_failure]]、
[[project_feedback_widget_standard_package]]。

## 索引の要約
- 前段を緑にしたら後段の初回実行まで見届ける
