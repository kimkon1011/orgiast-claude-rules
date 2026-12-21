---
name: login-friction-handle-on-claude-side
description: CLI認証（gh等）でユーザーにワンタイムコードを手入力させる方式は不便。今後はClaude側で極力完結させる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: ed66ec62-ba1b-45da-807a-fc881e0d6c97
---

CLI ログイン（`gh auth login` の web ブラウザ方式など）で、ユーザーにターミナルのワンタイムコード（例 `A4AA-9492`）をコピー＆ブラウザ貼り付けさせる手順は**非常に不便**とフィードバックあり（2026-10-30、seisaku-team@orgiast.jp、DELL機）。コードがコピーできないケースもある。

**Why:** ユーザーの手間を最小化するのがオージャスト運用の最優先（ONBOARDING §1.1）。device-code 方式は人間に余計な作業を強いる。

**How to apply:** 今後のCLI認証は Claude 側でできるだけ完結させる。device-code のコピー手入力を避ける方向で設計する（例: トークン方式 `gh auth login --with-token` を使い、ユーザーには PAT 発行とクリックだけに留める／ブラウザは自動で開き「Authorize」だけで済むフローを選ぶ）。やむを得ず本人操作が要る場合も、コピペ手順ではなく最小クリックで済む経路を優先案内する。[[orgiast-setup-standard-pc]]
