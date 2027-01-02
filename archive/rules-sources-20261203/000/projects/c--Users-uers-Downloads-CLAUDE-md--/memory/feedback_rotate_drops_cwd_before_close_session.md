---
name: feedback-rotate-drops-cwd-before-close-session
description: next-session-rotate.mjs は cwd コメントを落とす。その直後に close-session すると次セッションが memory フォルダで起動する(2026-09-26 実害)
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1fd22665-98e7-4e80-803a-ed8423297fd0
  modified: 2026-09-25T21:53:08.840Z
---

`/session-close` の手順どおり `next-session-rotate.mjs` を実行すると、
**ヘッダの `<!-- 前セッション: … / cwd: … -->` コメントが削られ `<!-- rotated queue v1 -->` に置き換わる**。

その状態で `close-session.mjs` を呼ぶと cwd の解決に失敗し、

```
[next-session] 注意: handoff の cwd() が存在しないため C:\Users\uers\.claude\projects\<id>\memory を使います
```

と出て、**次セッションが memory フォルダを作業ディレクトリにして起動する**（2026-09-26 実害）。
memory フォルダは `.claude` 配下なので、そこで git 操作をすると設定リポジトリを触りかねない。

**Why**: `/session-close` の手順は「6. next-session.md を書く」→「rotate」→「7. close-session」の順で、
rotate が cwd を落とすことに触れていない。手順どおりやると必ず踏む。

**How to apply**:
1. `next-session-rotate.mjs` の**後**に `head -3 ~/.claude/next-session.md` で cwd コメントの有無を確認する。
2. 消えていたら2行目に復元してから `close-session.mjs` を呼ぶ。

```
<!-- NEXT-SESSION v1 -->
<!-- 前セッション: <sessionId> / 更新: <YYYY-MM-DD> / cwd: <作業ディレクトリ> / model: opus -->
<!-- rotated queue v1 -->
```

3. 誤った cwd で起動してしまったら `next-session-launch.mjs --cwd "<正しいパス>"` で開き直す。
   直後は「120秒以内に起動済みなので二重起動を防ぎます」で弾かれる。`--force-launch` はこの抑止に効かない。
   120秒待つか、別の引数（`--help` など未対応オプション）を付けると通常起動に落ちて起動する。
   **タブが2枚開くので、どちらを使うかを kim に1行で伝える**（cwd は後から変えられない）。

関連: [[feedback-execute-verify-before-done]]
