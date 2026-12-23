---
name: feedback-esm-main-guard-symlink
description: "ESM の main ガードは argv[1] と import.meta.url を realpath して比較する。素の比較だとシンボリックリンク経由の起動で main が呼ばれず無言 exit 0 になる"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9f364223-a627-47b3-b98f-99b46da3df15
  modified: 2026-08-30T00:07:50.459Z
---

Node の ESM スクリプトで「直接実行されたときだけ main を走らせる」ガードを書くとき、
**両側を `fs.realpathSync` してから比較する**こと。

```js
// ❌ シンボリックリンク経由だと一致しない
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { ... }

// ✅
export function isMainModule(argv1, metaUrl) {
  if (!argv1) return false;
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  return real(argv1) === real(fileURLToPath(metaUrl));
}
```

**Why:**
- シンボリックリンク経由で起動すると `argv[1]` は**リンクのパス**、`import.meta.url` は
  Node が解決した**実体のパス**になる。素の比較では一致せず、`main()` が一度も呼ばれないまま
  **exit 0 で無言終了**する。
- **エラーにならないのが最悪**。「成功したが結果が空」に見えるため、呼び出し側（Claude 含む）は
  「該当なし」と誤解して先に進む。配布物では特に危険。
- 2026-08-28 実害: `tools/growi-manual.mjs` を skill に
  `node ~/orgiast-claude-rules/tools/growi-manual.mjs` と書いて配布したが、この PC では
  `~/orgiast-claude-rules` が `Downloads/orgiast-claude-rules` へのシンボリックリンクで、
  `status` も `search` も無言 exit 0 だった。実体パス直指定では正常に動くため、
  **実体パスでだけ検証していたら見逃していた**。

**How to apply:**
- 配布するスクリプトは「skill / ドキュメントに書いたコマンド文字列そのまま」で1回動かして検証する。
  実体パスや `cd <repo> && node tools/x.mjs` での確認は**検証にならない**（呼ばれ方が違う）。
- Windows ではシンボリックリンク作成に権限が要り、テストが skip されることがある。
  skip 条件を入れたうえで CI の posix ジョブに実検証させる。
- 「exit 0 なのに出力が空」を見たら、まずこのガードを疑う。

**2026-08-30: 夜間バッチが「毎晩 ok」と記録しながら数日間 何もしていなかった**（実害・PR #131 で修正）。
`nightly-batch.ps1` の `$repos` は `$HOME/orgiast-claude-rules`（＝junction）を**先頭に置いて最初にヒットした方を使う**ため、
定期実行は**必ず junction 経由**になる。素のガードを持つ 10 ファイルが全て無言 no-op で、
`feedback-to-issues.mjs` は社内アプリのフォーム報告 6 件（実ユーザーの不具合報告2件を含む）を
数日間 Issue 化せず放置していた。`line-digest` の `error:状態不明` も同一原因。
呼び出し側は `$LASTEXITCODE -ne 0` しか見ないので **exit 0 の沈黙は「ok」として記録される**。

- **「定期実行されているツールが実際に仕事をしたか」は、ログの ok ではなく成果物（Issue/PR/行数）で確認する。**
  ログが ok なのに成果物がゼロの日が続いていたら、まずこのガードを疑う。
- 恒久対策として `tools/is-entry.test.mjs` を追加済み。素の main ガードを書くと CI が落ちる。
  `*.test.mjs` は禁止パターンを文字列で持つ（`cloud-ledger-logic.test.mjs`）ので対象外にしてある。
- このテストは**書いた本人が見落とした 10 個目**（`hardware-spec.mjs`、`fileURLToPath(import.meta.url) === process.argv[1]` という別の書き方）
  を検出した。パターンは1種類だと思わないこと。

関連: [[feedback-distributed-script-cache-and-versioning]] [[feedback-delegation-paths-fail-silently]]
[[project-growi-manual-cli]] [[feedback-codex-tests-can-hide-broken-feature]]
[[feedback_exit_zero_hides_nightly_batch_failure]] [[project_feedback_intake_relay_loop]]
