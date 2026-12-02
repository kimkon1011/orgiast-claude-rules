---
name: project_stale_dist_tree_000
description: 000の ~/orgiast-claude-rules が11/24から作業ブランチのまま（main より2205コミット遅れ）。推奨の除外設定が効かない原因
metadata:
  node_type: memory
  type: project
  originSessionId: dc23efef-2244-4bdb-8c97-c6f7ec194bd1
  modified: 2026-11-29T16:22:13.588Z
---

2026-11-30 確認: ~/orgiast-claude-rules → Downloads/orgiast-claude-rules は 11/24 15:31 から feat/meet-recorder-shadow のまま（HEAD は 10/23 のコミット、origin/main より 2,205 コミット遅れ）。未コミットは A 4本（meet-recorder-shadow 関連）＋ほぼ全ファイルの M（改行コード）。

**Why:** 推奨（next-actions）をこのツリーから作ると、main の config/next-actions-suppress.json（11/29 PR#2996 の T-11067 除外）が無く、解決済みの P1 が再び出る。session-start スキルが呼ぶ session-claims / event-shop-inquiry-triage も古い版で動く。最新は ~/.claude/nightly-repo（T-11067 除外あり）。

**How to apply:** 手で推奨を作り直すときは `node C:/Users/uers/.claude/nightly-repo/tools/next-actions.mjs` を使う。main への復帰は kim-inbox ask ki-20261129162151-9bb7 の回答待ち（退避ブランチにコミットしてから checkout。何も消さない）。kim-inbox 本文に「PR#番号」を書くと、マージ依頼ゲートで spool 行きになる → 番号は書かない。関連: [[project_codex_probe_false_inconclusive]] [[project_next_actions_suppress_pr2996]]
