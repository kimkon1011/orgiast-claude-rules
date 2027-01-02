---
name: feedback-grep-c-zero-breaks-and-chain
description: `grep -c` は 0 件で exit 1 を返すので `&&` チェーン内に置くと以降(cp/push)が静かにスキップされる。読み取り専用のチェックは `|| true` を付けるか `$(...)` に閉じ込める
metadata:
  type: feedback
---

# `&&` チェーンの途中に `grep -c` を置くと 0 件で全部止まる(2026-09-09 実害)

clasp push のワンライナーで `clasp pull && grep -c MARK file && cp ... && clasp push -f` と書いたところ、
MARK が 0 件(別セッションの push で消えていた)→ grep が exit 1 → cp も push も走らず、
最後の `clasp push` は「Script is already up to date」と**成功風のメッセージ**を出した。
read-back で初めて「反映されていない」と分かった。

**Why:** `grep -c` は件数を出力しつつ、マッチ 0 なら exit 1。`&&` はそれを失敗と見なす。

**How to apply:**
- 情報表示だけの grep は `echo "n: $(grep -c X f || true)"` の形にして exit code をチェーンに乗せない
- 長いデプロイチェーンは `&&` で繋がず、`;` + 明示 `if` にして「何が走ったか」を各段で echo する
- push 後の read-back verify は省かない(今回これだけが失敗を検出した) → [[feedback-clasp-push-from-live-overlay-when-worktree-shared]]
