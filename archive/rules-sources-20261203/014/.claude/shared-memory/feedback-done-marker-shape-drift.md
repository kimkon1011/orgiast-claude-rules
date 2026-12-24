---
status: PROMOTE
count: 3
name: feedback-done-marker-shape-drift
description: 完了印の書き方が増えると生成側(next-session-rotate)と選択側(auto-session)の両方で認識漏れが起き、完了済みTODOが自動セッションに再採用されて1回分を消費する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9fd45c1d-5dd4-4c31-a4f4-6343f4f64776
  modified: 2026-09-27T18:30:57.842Z
---

`~/.claude/next-session.md` の完了印は **`~~本文~~ → ✅ <日付> 完了（PR #N）`** に統一すること。印の語形が増えると、認識側が知っている形だけが「完了」になり、**残りは永久にキューへ残って自動セッションの「次の1目的」に選ばれる**。

**実害（2回起票されている）**
- 2026-09-27 / PR #584: 見出し行（`### 触る前に読む memory`）が項目として混入 → 実作業ゼロの回を1回消費
- 2026-09-28 / PR #586: `[完了 2026-09-27 #584] …` 形の印が `~~…~~` と別物だったため、生成側 `next-session-rotate.mjs` が毎回の回転で次代へ持ち越し（41件中13件）、選択側 `auto-session.mjs` も素通りさせ、**起動時に渡された目的そのものが完了済み項目だった**（`auto-session/runs/2026-09-28-manifest.json` の `selectedTodos[0]` が実物）

**Why:** 認識側は「完了＝`~~…~~` / `[x]` / `✅`」と決め打ちしており、`[完了 …]` のような独自形式は素通りする。印を書くのは人や過去のセッションなので、語形は勝手に増える。**片側だけ直すと再発する**（#586 では生成側と選択側の両方にアンカー付きの判定を足し、`isTodoAlreadyDone` にも同形式を足して三重にした）。

**How to apply:**
- セッション終了で TODO を閉じるときは、必ず `~~…~~ → ✅ <日付> 完了（PR #N）` の形で書く（`[完了 …]` のような独自の接頭辞を新設しない）。
- 「完了済みの項目が次の1目的に選ばれた」兆候を見たら、**語形の認識漏れ**を最初に疑う。`todoExclusionReason`（選択側）と `next-session-rotate.mjs` の完了判定（生成側）の**両方**を直す。
- 除外判定は**行頭アンカー**に限定する。本文中の「完了」（例「完了報告の文面を直す」）を拾うと生きたTODOを落とす — これはテストで固定済み（`tools/auto-session.test.mjs`）。

関連: [[project-pc-exec-tree-vs-git-worktree]] [[feedback-new-condition-must-be-reachable]] [[feedback-verify-claimed-completion]]

## 索引の要約
- 印は `~~…~~ → ✅ <日付> 完了（PR #N）` に統一。`[完了 …]` 形は生成側/選択側の両方が素通りし、完了済みTODOが次の1目的に選ばれて1回分消費（#584 見出し / #586 印）
