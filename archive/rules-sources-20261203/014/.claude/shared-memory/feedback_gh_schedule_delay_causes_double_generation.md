---
name: feedback-gh-schedule-delay-causes-double-generation
description: GitHub Actions の schedule は1〜3時間遅れる。定刻直後に「まだ生成物が無い」と判断して自動 dispatch すると、遅れて来る本来の run と二重生成になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 937c381b-b4f3-4646-9b8b-ef9ddf66295e
  modified: 2026-09-02T07:43:07.118Z
---

# GitHub Actions の schedule は1〜3時間遅れる。定刻を「もう走ったはず」の根拠に使わない

2026-09-02、日次TOP3 の取りこぼし回収ツール（`tools/top3-catchup.mjs`）を設計したとき、
「当日ぶんの生成物が無ければ `gh workflow run` で走らせ直す」という自動復旧を入れた。
最初の仕様では**時刻の条件を付けていなかった**ため、08:30 の初回チェックで必ず
「artifact が無い」と判定して dispatch する挙動になっていた（レビューで発見・マージ前に修正）。

## なぜ壊れるか

`daily-top3.yml` の schedule は `0 22 * * *` / `0 23 * * *`（= 07:00 / 08:00 JST）だが、
**実測の起動時刻は定刻から1〜3時間遅い**:

| 予定 (UTC) | 実際の起動 (UTC) | 遅延 |
|---|---|---|
| 2026-09-01 22:00 | 2026-09-01 00:58（翌） | 約3時間 |
| 2026-09-01 23:00 | 2026-09-01 01:43（翌） | 約2時間45分 |
| 2026-09-01 23:00 | 2026-09-01 23:47 | 約47分 |

GitHub の schedule は混雑時に遅延・間引きされる公称仕様で、これは異常ではない。
定刻直後に「無い＝失敗した」と判断すると、**遅れて到着する本来の run と自分の dispatch が二重に走る**。
日次TOP3 の場合は1回あたり約3分半＋Anthropic API 呼び出し一式なので、毎朝2回焼くことになっていた。

## How to apply

- **「定刻を過ぎた」を「もう走ったはず」の根拠にしない**。自動 dispatch/再実行は
  *観測された最大遅延の外側*まで待ってから打つ（今回は 11:00 JST = 定刻+4時間を採用）。
- 待つ／打つ／鳴らすの3段に分け、境界を定数で名前付きに出す
  （`DISPATCH_AFTER_JST_HOUR=11` / `ALARM_AFTER_JST_HOUR=14`）。回帰テストで
  「定刻直後の時刻では dispatch しない」を固定する。
- 同じ罠は「cron が動いたか」を定刻ベースで監視する仕組み全般にある。
  実際の起動時刻は `gh run list --json createdAt` で必ず実測してから閾値を決める。
- 自動再実行には**1日あたりの上限**を必ず付ける（今回は2回）。上限に達したら
  黙るのではなく鳴らす。

関連: [[feedback-wiring-that-never-fires]] [[project-daily-top3-delivery]]
[[feedback-exit-zero-hides-nightly-batch-failure]]
