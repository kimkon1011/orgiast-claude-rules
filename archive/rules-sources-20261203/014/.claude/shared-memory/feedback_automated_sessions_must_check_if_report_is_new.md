---
name: feedback-automated-sessions-must-check-if-report-is-new
description: 自動セッションは着手前に「この報告は本当に新しいか」を一次ソースで確認する。Issue 本文の作成日時・更新有無と既存 Issue 一覧を見ずに「本日も再提出されました」と書くと、同じ Issue を10回処理して結論を繰り返す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6a62e765-3511-4c8a-8171-eb0ad3a341bc
  modified: 2026-09-20T18:22:28.377Z
---

# 自動セッションは「報告が新しいか」を最初に確認する

**事象（2026-09-21、purchasing-management-app Issue #7）**: 領収書アップロード失敗の報告に対し、
09-01〜09-09 の毎日の自動セッションが「本日も同一内容で再提出されました」とコメントし続け、
**9回とも同じ結論（コード修正不要・当時の Supabase 障害は PR #11 で解消済み）** で終わっていた。

ところが一次ソースを確認すると:
- `gh issue view 7 --json createdAt` → **2026-08-29 から一度も変わっていない**（本文もコメント以外も不変）
- `gh issue list --state all` 全40件 → **領収書アップロードに関する Issue は #7 のみ**。09-09 以降の新規は #13 だけ

つまり「毎日再提出されている」という前提そのものが検証されていなかった。
再提出の仕組み（同じ Discord メッセージ `1543166431523381250` が再投入されている疑い）は**未確認**。

**Why:**
- 「同一内容の再報告」を前提にすると、調査対象が毎日同じ1点に固定され、
  **新しい角度の調査（＝別の再現可能な不具合を探す）が一度も行われない**。
  実際、10回目で初めて調査したところ、現行コードに別の再現可能な不具合
  （Vercel の 4.5MB body 上限 → 非 JSON 413 → `res.json()` が SyntaxError → 画面に `Unexpected token '<'`）が見つかり、
  その日のうちに PR #16 まで到達した。
- 1セッションあたりの消費は小さくない。10セッション分が丸ごと無駄になる。

**How to apply:**
1. 自動セッションは着手前に必ず次を実行する:
   - `gh issue view <n> -R <repo> --json createdAt,updatedAt,body` で**本文が変わっていないか**
   - `gh issue list -R <repo> --state all --limit 40 --json number,title,createdAt` で**同種の新規 Issue が無いか**
   - 入力の Discord メッセージ ID / 提出元 URL が**過去セッションのコメントと同一か**
2. これらが「新しくない」を示したら、**「再提出された」と書かない**。
   「本文は 2026-08-29 から不変。新規 Issue も無し。よって本セッションの入力は前回と同じものである」と事実で書く。
3. 新しくないと分かった場合は**同じ結論の再掲をやめ、別角度の調査に予算を振る**
   （例: 実際にその機能が今も失敗する経路をコード上で再現する、上限値・タイムアウト・権限など別の故障モードを潰す）。
4. 取り込み側の不具合が疑われるなら、**その pipeline を所管するリポジトリ（orgiast-main 等）を直す**。
   対象リポジトリの Issue に「再提出が続いています」と書いても根本は直らない。

関連: [[feedback-absence-in-claude-logs-is-not-absence]] [[feedback-prove-necessity-before-asking-user]]
[[feedback-handoff-regret-root-cause-every-time]] [[feedback-concurrent-sessions-share-worktree]]
