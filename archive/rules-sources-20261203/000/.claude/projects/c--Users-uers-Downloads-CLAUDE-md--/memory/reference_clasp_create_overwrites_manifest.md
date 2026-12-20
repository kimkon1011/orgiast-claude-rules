---
name: reference-clasp-create-overwrites-manifest
description: clasp create は既存の appsscript.json を既定版で上書きする。clasp pull は .gs を .js に複製する。どちらも先にコミットして防ぐ
metadata: 
  node_type: memory
  type: reference
  originSessionId: c94f4190-1ddd-48d9-af61-064516acdb73
  modified: 2026-09-02T11:05:45.461Z
---

clasp（v3.3.0 で実測・2026-09-02）の破壊的な挙動2つ。**先に git commit しておけば両方無害になる。**

**1. `clasp create` は既存の `appsscript.json` を既定版で上書きする**
リモートの空プロジェクトのマニフェストを clone してくるため、ローカルで用意した `appsscript.json` が
`{"timeZone":"America/New_York","dependencies":{},"exceptionLogging":"STACKDRIVER","runtimeVersion":"V8"}`
に置き換わる。出力は `└─ appsscript.json / Cloned one file..` と出るだけで、上書きの警告は出ない。
2026-09-02 に Codex が書いたマニフェスト（`addOns.flows` 一式）を未コミットのまま `clasp create` して実際に失った。

**2. `clasp pull` は `.gs` を `.js` として落とす**
`AnkenStep.gs` があるディレクトリで pull すると `AnkenStep.js` が増える。両方残したまま `clasp push` すると
**同じ関数が二重定義されて壊れる**。pull は read-back verify に使いたいので、使うたびに掃除が必要。

**How to apply**:
- **`clasp create` の前に必ず `git add -A && git commit`**。上書きされても `git checkout` で戻せる
- `clasp pull` の直後は `diff` で内容一致を確認してから複製を削除する:
  `diff -q <(tr -d '\r' < X.js) <(tr -d '\r' < X.gs) && rm X.js`
  （CRLF 差があるので `tr -d '\r'` を挟む。Windows では必須）
- `.gitignore` に `.clasp.json` を入れる（scriptId は環境ごとに違う）
- read-back verify は「pull して差分ゼロ」ではなく「pull した内容を grep して新機能マーカーが居るか」で見るほうが後片付けが軽い

関連: [[feedback-gas-clasp-unified]] [[feedback-verify-before-done]]
