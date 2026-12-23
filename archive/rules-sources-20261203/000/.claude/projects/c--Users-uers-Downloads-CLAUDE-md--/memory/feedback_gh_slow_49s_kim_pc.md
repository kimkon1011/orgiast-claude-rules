---
name: kim-pc-gh-25-80-gh-cpu-100
description: gh --version 単体でも 24〜83 秒。プロキシ/認証/DNS は無関係。pr-merge.mjs の spawnSync 60 秒が ETIMEDOUT する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5beac1a2-8b8d-4730-8b91-a5aea4c5a359
  modified: 2026-10-14T16:06:12.097Z
  count: 2
---

kim-PC（i7-10700）で `gh` が毎回 25〜80 秒かかる（2026-10-15 実測）。

**Why:** 切り分けで `gh --version`（通信なし）が 24〜83 秒、`git --version` 4 秒、`cmd /c ver` 1.4 秒、`curl api.github.com` 0.5 秒、HTTP_PROXY/GH_* 環境変数なし。Win32_Processor LoadPercentage=100%、SearchIndexer ≈99%・svchost 100%・claude 多重各 40% と CPU 飽和＋Defender リアルタイム保護（除外設定は管理者権限なしで変更不可）で、50MB 級の Go 製 exe の起動が遅くなる。gh の設定（更新チェック・hosts・credential helper）が原因ではない。`tools/pr-merge.mjs` の spawnSync は timeout 60_000 固定で環境変数では延ばせず、ETIMEDOUT でも実際はマージ済みのことがある（#772）。

**How to apply:** pr-merge が ETIMEDOUT したら再実行する前に `gh pr view <n> --json state,mergedAt` で状態を read-back（MERGED なら成功）。gh を連打せず 1 コマンドずつ待つ。恒久対策は CPU 負荷源（並行 claude セッション数・SearchIndexer）を減らすこと。pr-merge.mjs の timeout 環境変数化は別 PR の候補。
