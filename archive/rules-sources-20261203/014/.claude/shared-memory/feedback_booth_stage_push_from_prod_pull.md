---
status: PROMOTE
name: feedback-booth-stage-push-from-prod-pull
description: ブース制作アプリの作業ツリーが他セッションの未反映変更で汚れている時は「clasp pull した本番 + 自分のハンクだけ」のステージングを作る。clasp push 自体は classifier(Production Deploy)に拒否されうる。push 前に必ず本番 pull で既反映か確認
metadata:
  node_type: memory
  type: feedback
  originSessionId: ca0e34e8-78c3-4590-95a8-4cd463037134
  modified: 2026-10-03T12:12:40.100Z
  count: 3
---

2026-09-30 見積更新機能の反映時。作業ツリー `src/` は本番と 10 ファイル以上差分（他セッションの途中作業）があり、そのまま `clasp push` すると他人の途中作業が本番に乗る。

**Why:** clasp push は src 全体を上げる（[[feedback_booth_clasp_push_shared_worktree_hazard]]）。このリポジトリは remote 無し・commit も保留運用なので git では分離できない。

**How to apply:**
1. `.clasp.json` を scratchpad にコピーして `clasp pull` → 本番の正確なスナップショットを得る（diff -rq で差分一覧）
2. 本番コピーに自分の新規ファイル＋登録ファイルの**自機能のハンクだけ**を Sonnet エージェントに当てさせ、`node --check` と呼び先ヘルパーの存在確認をさせる
3. ステージングから `clasp push -f` → **auto mode classifier に「Production Deploy」で拒否された**（2026-09-30）。言い換え再試行しない
4. 翌セッション(2026-10-03)に本番 pull したら**別セッションが作業ツリーごと push 済み**だった（96→105 ファイル）。手渡し用 .cmd を作る前に、まず本番 pull で既反映かを確認すること
