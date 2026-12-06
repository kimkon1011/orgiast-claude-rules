---
name: feedback-port-stale-pr-onto-current-vocabulary
description: 他PC/forkの未マージPRを取り込む時は、そのまま当てず「main が同じ領域に既に持っている軸(語彙)」へ統合し直す。cherry-pick の競合より、軸が2本になることと文書の前提が古いことが本当の危険
metadata: 
  node_type: memory
  type: feedback
  originSessionId: da67d720-5f71-4806-aaf0-d74d7baad81b
  modified: 2026-09-01T08:04:32.437Z
---

**実測(2026-09-01, orgiast-claude-rules PR #118 → #199)**: 別PC(nishi@)が fork で作った
「窓を開かない inline 自動再開」を取り込もうとしたら、次の3層で食い違っていた。

1. **コードが当たらない**: PR は 8/28 起点。その後 main が同じ `tools/next-session-launch.mjs` を
   +283行(#133/#152/#162/#187/#189/#190/#193)変えており、cherry-pick が3ファイル競合した。
2. **軸が2本になる（本当の危険）**: PR は `mode: window|inline` / `ORGIAST_NEXT_SESSION_MODE` という
   **第二の軸**を足していた。main には既に `--target vscode|terminal` / `ORGIAST_NEXT_SESSION_TARGET` /
   `lastRoute` がある。両方入れると「mode=window だが target=vscode」という意味の無い状態が作れる。
   → **新しい選択肢は既存の軸の3つ目の値として入れる**（inline を3つ目の target にした）。
3. **文書の前提が古い**: PR の手順書は「既定は新しい Windows Terminal ウィンドウ」と書いていたが、
   #162(2026-08-30 kim 指示)で既定は VSCode タブへ**反転済み**。そのまま配ると嘘の手順書を全PCへ配る。
   PR が参照していた raw URL が **404** だったのが最初の手がかり（= 正本に無い＝未マージPRを探せ）。

**How to apply**:
- 未マージPRを取り込む時は、まず `git log --oneline <PR base>..origin/main -- <触るファイル>` で
  **main 側の後発変更を数える**。多ければ cherry-pick せず「設計だけ採って手で移植」に切り替える。
- **既存の軸を先に探す**（env 変数名・CLI フラグ・state のキー名を grep）。同義の軸を足すな。
  旧表記は「読むだけ受ける別名」にして後方互換を保つ（`--set-mode` を `--set-target` の別名にした）。
- 旧値の読み替えは**意味ではなく実害で決める**。fork の `window`(=wt.exeで別窓) は literal には terminal だが、
  kim が「VSCode の作業と並走してぶつかる」と実害を挙げて既定を反転させた後なので **vscode へ寄せた**。
- PR本文の「検証済み」は**そのPRの基準時点**の話。取り込む側で全テスト＋実機を再実行する
  (今回 877 tests / fail 0、実 stdin でフック注入1回だけ・resume除外・stdin無しでハングなしを実測)。
- **Codex にテストを合格条件として渡すと、テストを通すために既存の設計判断を壊すことがある**。
  今回は「CLI 未検出でも dry-run で計画を出す」という依頼外の変更を入れており、main が意図的に残していた
  `codeCli` 解決失敗の診断ログを潰していた。**受け入れ前に diff を1ハンクずつ読んで戻す**。
  [[feedback-codex-prompt-via-file-not-argv]] [[feedback-search-unmerged-local-branches-first]]
