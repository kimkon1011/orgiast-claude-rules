---
count: 2
name: feedback-file-url-strip-posix-break
description: 手組みの file:// 剥がし (startsWith+slice) は POSIX で先頭スラッシュを削りパスが二重化する。Windows では緑・Linux CI だけ赤になるので必ず fileURLToPath を使う
metadata:
  node_type: memory
  type: feedback
  originSessionId: 86e6bb98-79a0-4583-bdfb-552bf6b02eb0
  modified: 2026-10-14T18:18:05.493Z
---

`import.meta.url` からパスを取るときに、`fileURLToPath` を使わず手で剥がすと
**Windows では動くが POSIX で壊れる**。

```js
// ❌ NG: Windows では C:/ が残るので動くが、POSIX では先頭 / が消える
let self = import.meta.url;
if (self.startsWith('file:///')) self = self.slice('file:///'.length); // 'home/runner/...' ← 相対化
self = decodeURIComponent(self).replace(/^\/([A-Za-z]:)/, '$1');
path.resolve(self);   // ← cwd 相対で解決され、base パスが前置されて二重化
```

```js
// ✅ OK
import { fileURLToPath } from 'node:url';
const self = fileURLToPath(import.meta.url);   // 両プラットフォームで絶対パス
```

**症状の出方**:
- テストのヘルパで使っていた → Linux CI だけ `Error: Cannot find module '<repo>/<repo>/tools/x.mjs'`（base が二重）
- `isMainModule()` 判定で使っていた → Linux で **常に false** → CLI が exit 0 のまま**無言で何も出力しない**（テストでは拾えず、実運用で機能しない）

**Why**: この fleet の Node ツールは Windows(著者PC) で書かれ Linux CI / auto-session runner で走る。
「Windows で緑」は「動く」の証拠にならない。`fileURLToPath` は path / fileURL 相互変換の正規 API で、
win32 / posix 双方の実装を持つ。手組みは片方でしか正しくならない。

**How to apply**:
- `import.meta.url` のパス化は必ず `fileURLToPath`。リポジトリで `startsWith('file://'` を grep して手組みが残っていたら置換する。
- 回帰ガードは「求めたパスが絶対パスかつ実在し、`process.chdir()` しても変わらない」を assert（POSIX でのみ落ちるが、Windows では無害）。
- 修正時はテストだけでなく **本体も grep する**（同型コードが本体側に残ると、CI が緑でも実運用で無言故障する）。

関連: [[feedback-nightly-repo-worktree-force-reset]]（`tools/rescue-review-scan.mjs` は同じ環境で作ったツール）