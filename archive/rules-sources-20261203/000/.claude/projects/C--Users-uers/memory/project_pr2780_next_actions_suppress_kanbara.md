---
name: project_pr2780_next_actions_suppress_kanbara
description: "推奨に回答済みの神原さん再署名依頼が出続けた件。PR #2780（suppress ルール追加）11/26 06:2x 作成・automerge"
metadata:
  node_type: memory
  type: project
  originSessionId: d148c1d3-999b-4415-b4e3-52a2c1c8c417
  modified: 2026-11-26T05:06:49.263Z
---

2026-11-26 06:1x 無人確認: PR #2773/#2768 マージ後に next-actions を再生成 → PR#2768 は消えたが「神原さん契約書署名依頼」が残存。
原因の型: kim が回答済みでも next-session.md の「未決」行が残り、LLM が TODO として毎回拾う（無人セッションは next-session.md を編集できないので自力で消せない）。
対策: config/next-actions-suppress.json に `神原.*(契約|署名)` を追加（PR #2780、automerge ラベル、作業ツリー C:/Users/uers/wt-na-suppress-kanbara）。既存テスト 5/5、作業ツリー版で実再生成し「除外した候補」へ移ることを確認済み。T-6810（振込期日11/30・未払い）は正しく推奨に残す。

11/26 14:0x 無人確認: #2780 は 11/26 06:30 JST MERGED、08:38 の next-actions で「除外」側に移動済み。next-session.md 未決行の削除だけ残り（無人は sensitive file 拒否）→ kim-inbox info ki-20261126050642-8076 で対話セッションへ引き継ぎ。

**Why:** 回答済み事項が毎朝推奨に出ると kim に同じ判断を再要求する形になる。
**How to apply:** 次回 gh で #2780 の MERGED を確認。対話セッションで next-session.md の「未決」から神原さん行を消す。同型（回答済み未決が残る）は suppress ではなく「kim-inbox --answer 済みの未決行を next-actions 入力から除く」仕組み化を夜間に Codex で検討。関連 [[project_kanbara_contract_resign]] [[project_digest_deadline_format_bypass]]
