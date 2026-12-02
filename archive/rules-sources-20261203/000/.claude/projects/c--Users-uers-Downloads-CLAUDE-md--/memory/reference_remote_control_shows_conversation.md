---
name: reference-remote-control-shows-conversation
description: 公式 Remote Control ではスマホ↔PC のやり取りが実際に閲覧できる（2026-09-05 kim 実測）
metadata: 
  node_type: memory
  type: reference
  originSessionId: ae25206d-6d1b-4090-87a6-e0b289665f42
  modified: 2026-09-05T07:14:29.375Z
---

公式 Remote Control（Claude アプリ / claude.ai から PC のセッションを操作する機能）では、**スマホから送った内容とその応答を後から閲覧できる**。2026-09-05 に kim が実機で確認した。

**Why:** 同日、Claude 側が「Remote Control 経由の会話は別セッションで走り、`~/.claude/projects/` に transcript が落ちないので PC からは見れない」と回答したが、これは**誤り**だった。ローカルに `.jsonl` が無いことだけを根拠に「閲覧不可」と結論づけたのが原因で、公式 UI 側の閲覧経路を確認していなかった。

**How to apply:** 「スマホから送った会話が見れるか」を聞かれたら、ローカル `~/.claude/projects/*.jsonl` の有無だけで判断しない。公式 Remote Control の UI から見えるので「見れます」と答える。ローカル transcript の不在は「Claude Code の CLI から `--resume` できるか」の判断材料にはなるが、閲覧可否とは別問題。

関連: [[feedback-verify-before-declaring-done]]

## スマホで「リポジトリを選択」画面が出たとき（2026-09-05 実機）

Claude アプリで新しいセッションを作ろうとすると出るリポジトリ選択は、**クラウドセッション作成の経路**であって Remote Control ではない。PC のセッションを操作したいなら ✕ で閉じ、Remote Control（接続済みのコンピュータ）側を開く。リポジトリ一覧には Claude GitHub App を入れたリポジトリしか出ない。作業 cwd が非 git リポジトリならクラウドセッション自体が作れないので、この経路は選択肢にならない。
