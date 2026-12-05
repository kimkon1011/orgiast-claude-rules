---
name: project-daily-top3-delivery
description: 日次TOP3 の生成(GitHub Actions)から秘書アプリ着地までの経路と、Funnel が落ちた日に artifact から回収する仕組み
metadata: 
  node_type: memory
  type: project
  originSessionId: 937c381b-b4f3-4646-9b8b-ef9ddf66295e
  modified: 2026-09-02T07:43:34.712Z
---

# 日次TOP3 の配達経路と取りこぼし回収（2026-09-02 構築）

## 経路

1. 生成: `kimkon1011/orgiast-weekly-bot` の `.github/workflows/daily-top3.yml`
   （`0 22 * * *` / `0 23 * * *` = 07:00 / 08:00 JST の2本。preflight が同日の成功済み run を見て2本目をskip）
2. `src/daily_top3.py` が `out/top3.json` を書き、**その後で** `post_to_secretary()` が POST
3. POST 先 = repo var `TOP3_INGEST_URL` = `https://claude-pc.tailc5d751.ts.net/secretary/api/top3/ingest`
   （このPCの Tailscale Funnel）→ `localhost:3939`（`claude-mobile`、Next.js）
   → `next.config.js` の rewrite で `localhost:3940`（`secretary-pc`）
4. `secretary-pc` の `app/api/top3/ingest/route.ts` が `x-top3-secret` を検証し
   **`~/.claude/secretary-state/top3.json`** へ書く。読みは `app/api/top3/route.ts`（36時間で stale 判定）

シークレットは `~/Downloads/secretary-pc/.env.local` の `TOP3_INGEST_SECRET`。

## 何が壊れていたか

2026-08-29〜09-01 の4日間、**2本とも `NameResolutionError` で失敗し TOP3 が一度も届かなかった**。
`claude-pc.tailc5d751.ts.net` が GitHub-hosted runner から名前解決できない状態。

**真因は未特定**。実測で分かっているのは:
- 当該4日間このPCは**スリープも停止もしていない**（System ログに Kernel-Power の該当イベント無し）
- Tailscale サービスの再起動・エラーイベントも**ゼロ**
- 今は公開DNS（8.8.8.8）から正常に解決できる

＝「PCが落ちていたから」ではない。Funnel 側の失われ方が分かっていないので、
**Funnel に依存しない経路を用意する**ことで対処した。

## 回収の仕組み（`orgiast-claude-rules`）

**鍵になる事実**: 失敗した run でも `out/top3.json` は POST の前に書かれ、
`upload-artifact@v4`（`if: always()`）で GitHub に残る。失敗 run `33459832558` の artifact に
`asOf` 付きの完全なデータが入っていることを実物で確認済み。**失われるのは配達だけで生成ではない。**

- `tools/top3-catchup.mjs` — ローカル `top3.json` の `asOf` が当日でなければ、直近36時間の
  completed run から当日ぶんの artifact を落とし `localhost:3940` へ POST、**read-back で反映確認**。
  当日 run 自体が無ければ `workflow_dispatch`（1日2回まで、11時JST以降。理由は
  [[feedback-gh-schedule-delay-causes-double-generation]]）
- `tools/register-top3-catchup-task.ps1` — `OrgiastTop3Catchup` を 08:30〜20:30 の毎時で登録。
  **`nightly-bootstrap.ps1` 経由**なので起動のたび origin/main へ自己同期する＝ツール改修時の再登録が不要
- `tools/cron-liveness-check.mjs` の `evaluateTop3Delivery()` — 監視は「workflow が成功したか」ではなく
  **ローカル `top3.json` の `asOf`**（2日で stale）。回収が効くと run が赤くても届いているため。
  `cron-watch.json` から `daily-top3.yml` のエントリは外した

PR: #217（回収本体）/ #218（監視指標の是正）

## 未検証

`dispatch` 分岐の実行そのもの（実 workflow を1本焼くため見送り）。判定はテスト済み、実行部は
`gh workflow run` の4行。

関連: [[feedback-gas-funnel-bridge-to-local-app]] [[feedback-wiring-that-never-fires]]
