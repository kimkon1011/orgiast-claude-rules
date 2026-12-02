---
name: feedback_close_session_wrong_id
description: close-session.mjs の実際の挙動（--session 必須・一回限り・会話継続で復活・常駐ウォッチャーは無い）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4d2912b2-19de-4dfd-98ae-d903cebf1f3c
  modified: 2026-08-28T02:34:37.148Z
---

`/session-close` の最後に走る `~/.claude/hooks/close-session.mjs` は、スキルの説明文どおりには動かない。
**実測した挙動は次のとおり**（2026-08-26〜28 に3回外した）。

## 1. 引数なしで実行してはいけない

`~/.claude/current-session.json` から ID を読むが、これは**最後にフックが発火したセッションで上書きされる**。
並行セッションがあると**別のセッションを閉じてしまう**。必ず自分のIDを明示する:

    node "C:/Users/uers/.claude/hooks/close-session.mjs" --session <このセッションのID>

自分のIDは scratchpad のパス（`.../<sessionId>/scratchpad`）から取れる。
実行後は**出力の `closed: <id>` が自分のIDと一致しているか**を必ず読む（1回目はここを見落として別セッションを閉じた）。

## 2. 「45秒で消える」は嘘。消える条件は3つ揃った時だけ

1. `~/.claude/closed-sessions.json` の `ids` に自分のIDが入っている
2. **そのセッションで会話していない**（1通でも送ると jsonl が作り直されて復活する）
3. **別のセッションが動いてフックが発火する** — 常駐ウォッチャーのプロセスは存在せず、
   他セッションのフック実行に相乗りして処理される（`Get-CimInstance Win32_Process` で node を全部見ても該当プロセスは無い）

## 3. 台帳のIDは移動後に削除される＝一回限り

一度移動されると `ids` は空に戻る。その後に会話を続けて jsonl が復活すると、
**IDが台帳に無いので二度と移動されず、永久に一覧へ残る**。復活させたら再登録が必要。

## How to apply

- `/session-close` の締めで「45秒で消えます」と**断言しない**。
  「この画面でこれ以上送らず、タブを閉じて別セッションに移れば消えます」と**条件付きで**伝える。
- kim にお願いする操作は「**タブの × を押して閉じ、`+ New session` で新しいセッションに移る**」の1点だけ。
- 「消えていない」と言われたら、まず `cat ~/.claude/closed-sessions.json` で **ids が空でないか**を見る。
  空なら一回限りの移動が済んで復活した状態なので、`--session` で再登録する。

**Why:** 完了判定を実測せず、スキルの説明文をそのまま user に伝えたのが原因。
出力にも台帳にも答えが出ていたのに突き合わせなかった。
関連: [[feedback_execute_verify_before_done]]（表示や説明文を完了判定にしない）
[[feedback_concurrent_sessions_share_worktree]]（並行セッション前提で考える）

## 索引の要約
- 引数なしだと別セッションを閉じる。出力の closed:<id> を自分と突き合わせる
