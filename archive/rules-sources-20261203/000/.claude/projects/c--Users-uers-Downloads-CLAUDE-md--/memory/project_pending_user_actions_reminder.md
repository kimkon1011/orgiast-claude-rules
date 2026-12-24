---
name: project-pending-user-actions-reminder
description: kim がやるしかない未処理アクション(購入/OAuth同意)を期日ベースでセッション開始時に自動再提示する仕組み。台帳=~/.claude/pending-user-actions.md
metadata: 
  node_type: memory
  type: project
  originSessionId: 4cbffebc-39da-4754-a872-af9552be5597
  modified: 2026-09-03T10:20:39.902Z
---

**「明日やってください」と書いても機械的な再提示が無く忘れられる**問題を塞ぐ仕組み（2026-09-03 構築・実測検証済）。
kim 本人しかできない作業（外部サービスの購入・OAuth 初回同意・支払い）を手渡すときは、**必ずこの台帳に1行足す**。
口頭で「明日やって」と書くだけで終わらせない。

## 使い方
台帳 `~/.claude/pending-user-actions.md` に1行足すだけ:
```
- [ ] 2026-09-04 | 件名 | 補足(URLやメモ・0個以上・複数可)
```
- 行頭 `- [ ]` が未処理、`- [x]` は完了で無視される
- **期日が今日以下の項目だけ**が SessionStart で提示される（未来日付はまだ出ない）＝先の予定を積んでおける
- 完了したら `- [x]` に変える。変えるまで毎セッション出続ける
- 補足には「なぜ必要か・詰まった時の回避策・完了後に Claude が何をやるか」まで書く。kim がその行だけ見て実行できる状態にする（§1.5.3 自己完結）

## 実装
`tools/pending-actions-notice.mjs`（+ `.test.mjs` 4件 pass）。実装は Codex へ委譲、検証は Claude（§1.18）。
- `settings.json` の SessionStart に登録。**`async: true` を付けてはいけない**（context 注入は同期でないと捨てられる）
- `parsePendingActions(text, today)` を named export・`isEntry()` で本体を囲む＝テスト可能にする作法
- **`process.exit()` を使わない**。top-level await 中の exit は Windows の Node で libuv assertion を踏み、
  exit≠0 だとホストが hook 失敗として**出力を丸ごと捨てる**＝「機能だけ静かに消える」壊れ方をする
  （マキモノ `hook-windows-process-exit-top-level-await` の指摘。私の指示書は誤って `process.exit(0)` と書いていたが Codex が正しく回避した）
- 読み込み時に BOM を除去し、全体を try/catch で囲む（SessionStart フックが落ちるとセッション起動に影響する）

## 限界
**kim が Claude Code を開かない日は届かない**。開かない日もリマインドしたいなら、
[[project-line-openchat-ai-news]] 系と同じく Discord DM を併用する（`~/.claude/hooks/plaud-renewal-notice.mjs` が
「Discord MCP の send_dm で kim に DM せよ・1日1回でよい」という自己指示を出力本文に入れる先例）。
DM は外向きの送信なので、有効化は kim の同意を取ってから。

関連: [[feedback-minimize-user-work-absolute]] [[feedback-nontechnical-full-procedure]] [[feedback-always-pair-id-with-name]]
