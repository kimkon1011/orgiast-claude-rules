---
name: secretary-run-lock-is-not-exclusive
description: 秘書ランの .secretary-run.lock は排他になっていない（3回連続で無視された）。apply の md5 ガードが唯一の防御。
metadata:
  type: project
---

`C:\Users\uers\.claude\secretary-state\.secretary-run.lock` を取得しても、**lock を取らない別の秘書ランが同じ inbox-items.json を上書きする**。2026-09-14 19:00 / 2026-09-15 13:05 / 2026-09-15 19:46 の3回連続で発生（19:46 はこちらの走査中に20件丸ごと差し替えられた）。

**Why:** lock の取得がランの起動側に強制されていないため、lock ファイルは記録にしかならない。

**How to apply:** 毎ラン必ず①開始時に inbox を `.bak-inbox-<日時>.json` へ保存 ②apply スクリプト冒頭で base と実ファイルの md5 を比較し、違えば **abort**（force 上書き禁止）③競合を検知したら相手の結果を base にして自分の差分を rebase する。相手が入れた item も落とした item もその判断を尊重し、覆すなら理由を run log に書く。関連: [[discord-bot-token-file-is-wrong-bot]]
