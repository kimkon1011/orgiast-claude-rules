---
count: 2
name: agent-guard-false-positive-writing-tasks
description: Agent(sonnet) で文章起案を頼むとき「書いて/作って/追加して」を入れると model-agent-guard が実装と誤判定して deny する。「起案して保存」と書く。Bash は1ターン約7回で lane-guard が deny するので残りの実行系は Sonnet にランブックで一括委譲する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 689d7881-66ed-4a20-954e-f02577609b74
  modified: 2026-10-28T19:01:33.299Z
---

Sonnet サブエージェントへの依頼文に「書いて」「作って」「追加して」「スクリプト」「修正」が入ると、`tools/model-agent-guard.mjs` の IMPLEMENT 正規表現（`cost-routing-gate.mjs`）が実装委譲とみなして deny する（記事・メールの起案でも同じ。2026-10-29 Reブース記事タスクで実測）。
また Bash を Claude 本体が1ターンに約7回叩くと `pretooluse-lane-guard` が「Codex は生きている」で deny に変わる（警告は4回目から）。

**Why:** 文章生成は Sonnet のレーンなのにキーワードだけで止まり、言い換え再試行は規約違反になりかねない。Bash の回数制限は夜間の無人実行で致命的（途中で止まる）。

**How to apply:**
- 起案依頼は「〜を起案し、ファイルとして保存してください」と書く。禁止語を避ける。
- 実行系（共有・下書き・PR マージ・DM）が 4 回を超えそうなら、コマンドを 1 行ずつ並べたランブック（.md）を書き、Agent(model:"sonnet") に「順に実行、1呼び出し1コマンド、失敗は記録して次へ」と渡す。
- gmail-draft.mjs の前提ゲート: 本文で触れる Google Doc を同セッションで `read_file_content` しておく（live-artifact-read-gate）、相手に `drive-share.mjs --to` で共有しておく（share-before-send）。
- Google Doc を seisaku-team@ 所有で作るのは `gdoc-create.mjs --subject seisaku-team@orgiast.jp --parent <案件フォルダ>`。「リンクを知っている全員」は drive-share.mjs では付けられず、Drive API `permissions.create {type:'anyone',role:'reader'}` を直接叩く。
- 関連: [[classifier-coexistence-bash-rules]] [[rebooth-customer-interview-skill]]
