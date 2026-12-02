---
name: feedback_unmappable_queue_item_retries_forever
description: 中継キューの「解決できない1件」は毎晩リトライされ続ける。ID の完全一致だけで宛先を決めず、壊れにくい第2キーへフォールバックする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 46239515-ccfe-4130-ac8b-12c93547e5e5
  modified: 2026-08-31T16:52:14.115Z
---

不具合フォーム中継（`orgiast-claude-rules/tools/feedback-to-issues.mjs`）は、`app_name` の**完全一致**だけで
GitHub リポジトリを決めていた。2026-08-28 に投入された1件は `app_name` が文字化けしていて
（[[feedback_japanese_argv_mangled_by_git_bash]] の CP932→UTF-8 化け・U+FFFD 混じりで復元不可能）、
`resolveRepo()` が永久に `null` を返し、**2日間毎晩「未マッピングなのでスキップ」を出し続けていた**。
同じアイテムの `source_url` は健全（`https://purchasing-management-app.vercel.app/`）だった。

**Why:** 「宛先が決まらない」は失敗ではなく**スキップ**として扱われるので、exit 0 で毎晩静かに再試行される。
1件が詰まっても誰も気付かず、キューの残件数だけが増える。宛先解決を単一キーの完全一致に賭けると、
そのキーが壊れた瞬間にアイテムが永久に宙に浮く（[[feedback_exit_zero_hides_nightly_batch_failure]] と同じ形）。

**How to apply:**
- **宛先解決には壊れにくい第2キーを用意する**。人が入力した名前より、システムが生成した URL / ホスト名 /
  ID のほうが化けにくい。今回は `app_name` → だめなら `source_url` のホスト名、の順にした（PR #154）。
- **フォールバックは許可リスト方式にする**。URL から未知のリポジトリを推測せず、
  **既にマッピング表にある値**にしか解決しない。でないと無関係なリポに Issue を立てる事故になる。
- **どの経路で解決したかを必ずログに出す**。無言で別経路を使うと、後から「なぜこの宛先か」が追えない。
- **解決不能で残ったアイテムには「対象外にする」出口を用意する**。今回は本文を復元して
  疎通テスト（`対応不要。`）だと確定し、Issue を作らず ack だけして外した。
  Issue 化しか出口が無いと、読めないタイトルの Issue を本番リポに残すか、永久に詰まらせるかの二択になる。
  → 2026-09-01 に `node tools/feedback-to-issues.mjs --dismiss <message_id>` として実装した（PR #197）。
  Issue を作らず ack だけ呼ぶ。`--dry` 併用で「対象外予定」の表示のみに留められる。
- 検証はスタブでなく**実キューに `--dry` を当てて**行う（[[feedback_codex_tests_can_hide_broken_feature]]）。
  テストが緑でも、実データの1件が通る保証にはならない。
