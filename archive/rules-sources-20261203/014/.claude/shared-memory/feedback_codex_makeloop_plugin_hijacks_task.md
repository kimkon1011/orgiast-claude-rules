---
name: feedback-codex-makeloop-plugin-hijacks-task
description: Codex(WSL) に makeloop プラグインが入っていると、指示文に「順に行う」等の手順があるだけで勝手に makeloop スキルを起動し「ループ契約を保存・実装未実行」で終わる。プロンプト先頭に禁止行を入れる
metadata:
  type: feedback
  originSessionId: fa52dad7-5739-42dc-ac51-e66c12fdafb7
  modified: 2026-10-23T03:58:20.062Z
---

**実測（2026-10-23 kim-PC）**: `codex-do.mjs --prompt-file` で「3リポの next を上げて PR を作れ」と渡したら、Codex が自発的に `$makeloop:makeloop` を呼び、SKILL.md の「Build the loop contract; do not do the project work」に従って `.loop/next.md` を書いて終了（PR・ビルドなし、37k tok 消費）。codex-do が注入する memory 文脈に makeloop の memory が含まれていたことも誘因。

**Why:** makeloop の description が「ゴール＋複数ステップ」の指示に広くマッチする。Codex は `codex exec` でもプラグインスキルを自動選択する。

**How to apply:** Codex へ渡す指示ファイルの1行目に必ず
`【重要】makeloop などのスキル・プラグインは使わない。ループ契約を作らず、この指示の作業そのものを今すぐ直接実行して完了させる。`
を置く（再実行で実装が始まったのを実測）。codex-do.mjs 側で自動付与するのが恒久策（未実装）。結果の末尾に「ループ契約」「.loop/」が出たら実装未実施と判定して即再実行する。[[feedback-makeloop-marketplace-ebusy-use-local-clone]]
