---
name: feedback_handoff_file_bloats_by_append
description: /session-close が next-session.md を上書きせず追記し、引き継ぎ票が3枚重なって40KBに肥大した。静的なCLAUDE.mdより毎回書き換わる注入ファイルの方がコスト影響が大きい
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 5d7df699-d7eb-438f-b7e1-1167aecf8a5b
  modified: 2026-08-31T08:59:55.934Z
---

2026-08-31 実測。セッション毎に注入される固定文脈のサイズ:

```
CLAUDE.md          19,383 B   静的 → キャッシュに乗る（安い）
next-session.md    40,790 B   CLAUDE.md の2倍・毎回書き換わる（高い）
ai-news-digest.md   8,563 B   毎日書き換わる
MEMORY.md           3,040 B
```

`next-session.md` を診断すると **引き継ぎ票が3枚積み重なっていた**（`---` 区切りで
`<!-- NEXT-SESSION v1 -->` が3つ）。症状:

- 「次の1目的」が **3回**出現 → 1セッション=1目的が実質破れ、次セッションが拾う目的が曖昧になる
- 「残TODO」が **4ブロック**、「触る前に読む memory」が **3回**（同じ TODO が別番号で重複）
- 混在日付 08-11 / 08-21 / 08-25 / 08-28 / 08-30 / 08-31
- 40KB のうち約 2/3 が **既に ✅ / ~~取り消し線~~ が付いた完了済みの残骸**

**Why:** [[session-close]] の手順6 は「まだ着手していない残TODO を消さずに引き継ぐ（上書きで失わない）」と
書いてあり、これを**票ごと丸append**で満たしてしまう実装が定着した。TODO を失わない意図は正しいが、
結果として完了済みまで積もる。さらに悪いのは置き場所で、**毎セッション内容が変わる 40KB が
プロンプト頭に注入される**＝確定でキャッシュミスを生む。静的な CLAUDE.md（キャッシュに乗る）とは
コスト構造が違う。

**How to apply:**

- **「憲法ダイエット」の効き所を間違えない。** 静的な CLAUDE.md を削るのは効果が薄い（既にキャッシュ済み）。
  効くのは**毎回書き換わる注入ファイル**。削る前に必ず「そのファイルは静的か可変か」を先に見る。
- `/session-close` では票を append せず、**1枚に統合して上書きする**。手順は
  ①既存の全ブロックを読む ②✅ / `~~取り消し線~~` の項目を落とす ③残りを重複排除して1つの残TODO へ
  ④`<!-- NEXT-SESSION v1 -->` は常に1つだけ。「消さない」は**完了済みまで残すことではない**。
- 長い決着記録（「蒸し返さないこと」系）は票に貼らず memory へ移し、票からは `[[…]]` 1行で参照する。
- 票の肥大は品質問題も伴う。サイズが CLAUDE.md を超えたら、コストより先に
  「次セッションが目的を1件に決められるか」を疑う。

[[feedback_cost_is_input_context_not_output]] [[feedback_make_handoff_permanent_first]]
[[feedback_split_sessions_per_task]] [[feedback_memory_index_is_byte_capped]]
