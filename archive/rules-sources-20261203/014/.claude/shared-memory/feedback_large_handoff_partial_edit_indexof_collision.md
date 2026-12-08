---
name: feedback-large-handoff-partial-edit-indexof-collision
description: 巨大な next-session.md の部分置換で indexOf のアンカーがポインタ行と衝突し、その間の残TODO 13KB を丸ごと消した。置換は一意性を検証してから
metadata:
  type: feedback
---

`~/.claude/next-session.md`（147KB / 数十の残TODO）の 0b 項目を `s.indexOf(マーカー)` 〜 `s.indexOf('\n33. 元メモ')` の範囲置換で更新したところ、**先に自分で挿入した「下の 0b を読め」というポインタ行の中の同じ文字列**を `indexOf` が先に拾い、ポインタ行から 33 項目までの **13,311 文字（AIニュース提案・handoff-audit 9件・FB 2件・aujust PR #105 等）を丸ごと削除**した（2026-09-16）。

**Why:** 「一意だろう」と思った見出し文字列を、直前の編集で自分がもう1箇所作っていた。範囲置換は start が1文字ずれるだけで end までの全部が消えるので、失敗が局所で済まず**間にある無関係なデータを巻き込む**。しかも書き込み直後の read-back は「置換後のブロック」だけを見ていたため成功に見えた。

**How to apply:**
- 範囲置換の前に **アンカーの出現数を数え、2件以上なら中止する**（`s.indexOf(M, start+1) >= 0` で throw）。
- 書き込み前に必ずバックアップを取り、書き込み後の read-back は**置換箇所ではなく、触っていないはずの項目リスト**を marker 配列で照合する（長さの差分だけでは気づけない。今回 delta -13311 は出ていたのに見落とした）。
- 相互参照を書くときは、**参照先の見出し文字列をそのまま引用しない**。「このファイル内を『督促の残欠陥』で検索」のように別語にして将来の衝突を断つ。
- 同じターンで bash 経由の `node -e "..."` にバッククォート付き文字列を渡してコマンド置換で bot 名が消える事故も同時に起きた。**使い捨てスクリプトは heredoc で .mjs に書き出して `node file.mjs` で実行する**（[[feedback_codex_prompt_via_file_not_argv]] と同型）。

関連: [[feedback_exit0_is_not_success]] [[feedback_readback_verify_after_write]]
