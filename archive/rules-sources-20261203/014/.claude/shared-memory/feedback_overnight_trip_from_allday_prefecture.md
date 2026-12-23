---
name: feedback-overnight-trip-from-allday-prefecture
description: kim は大阪在住。カレンダーに大阪以外の都道府県・都市名（東京など）の終日予定がある日は宿泊出張で、日帰り出張として聞かない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 37b767df-0da1-4649-923e-1373275d8083
  modified: 2026-11-02T14:35:24.060Z
---

kim は大阪在住（2026-11-02 kim 回答）。東京（表参道）や新横浜の打合せは宿泊出張になる。

ルール: kim@orgiast.jp のカレンダーに、大阪以外の都道府県名・都市名が入った**終日予定**がある日は宿泊出張と判定する（kim 2026-11-02）。この日は日帰り出張の確認に出さない。京都・兵庫・奈良・滋賀・和歌山は日帰り圏なので、終日予定があるだけでは宿泊扱いにしない。

**Why:** 片道500km級の東京出張を「日帰り出張」として毎回聞いてしまい、kim の回答の手間を増やした。

**How to apply:** daytrip-detect（日帰り出張検出）に限らず、出張判定・日当・移動の計画では、まずその日の終日予定の地名を見る。実装は orgiast-claude-rules のブランチ fix/daytrip-overnight-allday（2026-11-02 に Codex へ委譲）。
