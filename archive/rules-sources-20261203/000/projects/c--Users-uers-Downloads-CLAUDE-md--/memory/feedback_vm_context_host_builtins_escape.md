---
name: feedback-vm-context-host-builtins-escape
description: node:vm のコンテキストへホスト realm の組み込み(Promise/Object/Array…)を渡すとサンドボックスから脱出できる。vm は自前の組み込みを持つので渡す必要が無い
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8fe7e421-df7a-4493-8167-1f3b10951cfd
  modified: 2026-08-27T08:30:48.785Z
---

LLM が生成したコードを `node:vm` で実行して採点する時、コンテキストに**ホストの組み込みを渡してはいけない**。

```js
// ダメ: これがあると脱出できる
vm.createContext({ Promise, Object, Array, JSON, Math, Error, setTimeout, console });
// 正: 偽 setTimeout とダミー console だけ。組み込みは vm 側の realm が自前で持っている
vm.createContext({ setTimeout, clearTimeout, console: { log() {}, error() {}, warn() {} } });
```

脱出の経路は**関数コンストラクタ**。渡した組み込みはホスト realm のオブジェクトなので、
`X.constructor` がホストの `Function` になる:

```js
Promise.constructor('return process')().env.X = '1'   // ホストの process = fs / child_process に到達
```

`Object` / `Array` / `Error` / `JSON` でも同じ。`require` / `process` を隠していても無意味。

**Why:** 「危険なものを渡さない」だけでは足りず、**渡した無害そうなものから危険なものへ辿れる**のが本質。
`vm.createContext({})` は空に見えて実は完全な realm（`Promise` も `Date` も `Map` も持つ）なので、
組み込みを渡すのは**そもそも不要**。渡した瞬間に realm が混ざって穴になる。

**How to apply:**
- vm へ渡すのは**自作の関数と偽物のホスト API だけ**にする。組み込みは一切渡さない
- `Function` は当然渡さない。渡さなくても上記経路で作れてしまうことを忘れない
- 同期実行は `vm.runInContext(code, ctx, { timeout: 2000 })`、非同期を含む全体は `Promise.race` で別途打ち切る
  （vm の timeout は同期実行しか止めない。無限ループは止まるが pending の Promise は止まらない）
- **回帰テストは「脱出できたら落ちる」形で書く**。ホストの `process.env` に書き込ませて、
  そこに値が入っていたら fail にするのが確実（実行後に `delete process.env.X` で後始末）
- **書いたテストが実際に落ちることを、脆弱な旧版に対して1回確かめる**。
  落ちないテストはただの飾り（2026-08-27 は旧版に戻して fail することを確認してから採用した）

**実例(2026-08-27)**: `tools/eval-exec-checks.mjs`（eval-harness の `expect.type:"exec_js"`）。
Codex の初版がホスト組み込みを渡しており、レビューで発見。旧版で `process.env` に書き込めることを実測してから塞いだ。

関連: [[feedback_codex_reviews_out_of_scope_changes]]（委譲した実装は diff を読む）
[[feedback_test_under_real_runtime_conditions]] [[project_cost_monitoring]]
