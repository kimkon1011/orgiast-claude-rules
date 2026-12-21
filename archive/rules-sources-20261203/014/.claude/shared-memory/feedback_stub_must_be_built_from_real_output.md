---
name: feedback-stub-must-be-built-from-real-output
description: テスト用スタブは実物の出力を一度captureしてから作る。想像で作ったスタブは自分の思い込みを再現して緑になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1af73cee-e0d4-47a0-b944-b3ba04fce341
  modified: 2026-09-01T09:10:15.724Z
---

外部コマンド/APIのテスト用スタブは、**実物の出力を1回キャプチャしてから**それを写して作る。
仕様書や想像で書いたスタブは、**こちらの誤った前提をそのまま再現する**ので、
テストは全部緑なのに実物では動かない。緑のテストが「動く証拠」にならなくなる。

**Why:** 2026-09-01 実害。`gsk-login-keeper.mjs`（Genspark のデバイスフロー認可URLを中継するサーバ）で、
「CLI は Login URL を **stdout** に出す」と決めつけて実装し、スタブも stdout に出す作りにした。
**スタブテストは 6/6 pass。実物を叩いたら 500**（`Login URL を 15000ms 以内に取得できませんでした`）。
実測すると Genspark CLI は URL を **stderr** に 398ms で出していた。
スタブが誤った前提を忠実に再現していたため、テストは不具合を一切検出できなかった。

**How to apply:**
- スタブを書く前に実物を1回 spawn して、**stdout と stderr を分けて**生ログを取る。それを写す。
- 特に外しやすいのは: **どちらのストリームに出るか** / 終了コード / バッファリング / TTY 有無で変わる挙動 / 改行コード。
- スタブテストが全部緑でも、それは「実物で動く」ことを意味しない。
  **実物に対する起動確認を1回必ず通してから「完成」と言う**（deploy-verify の Layer2 と同じ考え方）。
- 委譲(Codex等)する場合も、仕様書に**キャプチャした生ログを貼る**。「stdoutから拾って」と書くと
  その前提でスタブまで作られ、緑のまま壊れたものが返ってくる。

関連: [[feedback-verify-before-done]] [[feedback-never-assert-nonexistence-from-search]] [[feedback-wiring-that-never-fires]]
