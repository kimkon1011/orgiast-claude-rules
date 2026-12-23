---
name: platform-codex-do-wsl-cold-start-silent-native-fallback
description: codex-do.mjs の WSL codex 検出プローブ(15秒)はWSLのコールドスタートに間に合わず、read-only固定の native Windows codex へ静かに落ちて委譲が丸ごと空振りする
metadata:
  type: feedback
  count: 2
---

`tools/codex-do.mjs` は WSL 経路を使う前に `wsl -d Ubuntu -- codex --version` を **timeout 15000** で叩いて可否を判定する。WSL が停止状態から起動する（コールドスタート）と 15 秒では返らず、判定が「WSL に Codex が無い」になる。すると `npm i -g @openai/codex` の自動インストールを試み、それも失敗して **native Windows codex へフォールバック**する。Windows 版は read-only サンドボックス固定（openai/codex#35428）なので**ファイルが1つも書かれないまま exit 0 で終わる**。

**Why:** 2026-09-12、PR #346 のコンフリクト解消をこの経路で委譲したところ、警告は出たが exit 0 で完了扱いになり、ブランチが1コミットも進んでいなかった。WSL を再度叩いたら codex 0.154.0 は正常に存在しており、**壊れていたのは検出側だけ**だった。`⚠️ WSL 経路が使えないため…` の警告は出るが exit 0 なので、自動判定でも人の目でも成功と区別がつかない。

**How to apply:** Codex 委譲の出力に `WSL Ubuntu に Codex がないため自動インストールを試します` または `ネイティブ Windows codex で実行します` が出ていたら、**結果を信用せず WSL を温めてから再実行**する（`wsl -d Ubuntu -- codex --version` を1回叩けば以後は速い）。成功判定は exit code ではなく `git log` / `git diff` の実体で行う。恒久対処はプローブを 60 秒へ延ばし、native フォールバックは既定で中断にすること（next-session.md に起票済み）。関連: [[feedback-fallback-executor-report-is-unverified]] [[feedback-codex-do-false-429-fallback]] [[project-codex-gpt6-astra-lane]]
