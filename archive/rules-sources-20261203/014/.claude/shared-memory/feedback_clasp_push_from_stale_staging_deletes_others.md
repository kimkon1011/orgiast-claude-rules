---
name: feedback_clasp_push_from_stale_staging_deletes_others
description: clasp push -f はスナップショットに無いファイルを本番から消す。ステージングの pull から push までの間に別セッションが本番反映していると、その成果を黙って消す（2026-10-04 ブース制作アプリで2回実害）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 440e0941-1f49-422b-b1df-d826aa932930
  modified: 2026-10-04T10:37:38.683Z
  count: 2
  critical: true
  status: PROMOTE
---

2026-10-04、ブース制作アプリで「clasp pull した本番スナップショット + 自分の変更ファイルだけ」のステージングから `clasp push -f` した。
スナップショットは 18:28 の pull で、別セッション（当日チェックアプリ改善）が 18:35 以降に本番反映した `ChecklistCaseContext.js` / `ChecklistCaseConfig.js` 等を、19:01 と 19:20 以降の push で **2回本番から消した**。
clasp push は「ローカルの全ファイル＝本番の全ファイル」に揃えるので、スナップショットに無いファイルは削除になる。

**Why:** ステージング方式は「作業ツリーの他人の途中作業を乗せない」ためのものだが、スナップショットが古いと今度は「他人の本番反映を消す」側に倒れる。GAS 本番は複数セッションが同時に push する共有リソース。

**How to apply:**
- push の直前に **必ずステージングで `clasp pull` をやり直し**、その直後に自分の変更ファイルだけ重ねて **pull→overlay→push を連続で**行う。pull から push まで数分以上空けない。
- push 後は別ディレクトリに `clasp pull` して、自分のファイル **と** 直前の pull で存在した他人のファイルが残っているかを確認する（ファイル数の比較だけでもよい）。
- 本番反映をサブエージェントに委譲するときは、この pull→overlay→push→verify の順番を指示に明記する（1回目の委譲では「スナップショットは用意済み」と渡してしまい再 pull が抜けた）。
- 消してしまった場合は、消した側が復旧する。相手セッションの作業ツリーから該当ファイルをステージングにコピーして push し直し、HANDOFF に記録する。
**消された側の対処**（当日チェックアプリ側セッション 48b4c6ed の実測）:
- コマンドキューが `unknown command` / `is not defined` を返したら、自分のコードのバグより先に**本番からの消失**を疑い、`clasp pull` で本番のファイル一覧を見る（今回は CommandQueue.js だけ新しく、登録先の関数ファイルが消えた矛盾状態だった）。
- 消した相手がまだ動いているなら、再 push だけでは相手の次の push でまた消える。相手の scratchpad `staging/src` に自分の変更ファイルを直接コピーして相手の push に同乗させ、SendMessage で「push 前に pull し直す」と伝える。相手の staging は `find %TEMP%/claude -name .clasp.json -mmin -180` で見つかる。
- 再 push 後に `clasp pull` で自分のファイルの残存を read-back し、HANDOFF.md に時刻つきで記録する。
関連: [[feedback_concurrent_sessions_share_worktree]] [[feedback_claim_the_objective_before_working]]
