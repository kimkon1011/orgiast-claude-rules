---
count: 2
name: feedback-html-doc-verification
description: 静的HTMLドキュメントの変更もNodeタグ整合+Chromium実描画の2段で自分で検証する。assertの期待値が外れたら期待値側を先に疑う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 79293918-af59-4133-8734-9b7a4dc2f1b7
  modified: 2026-09-22T15:40:17.062Z
---

`docs/*.html` / `.steering/*/design.html` のような静的HTMLドキュメントの変更でも「人間が見て確認してください」で渡さない。実測で有効だった2段検証:

1. **Layer 1（Node・依存なし）**: ①主要タグ（section/table/ul/tr/td/p/h2/h3/main…）の開閉数一致 ②TOC の `href="#..."` が本文 `id` に全解決するか ③要求定義の必須反映事項を文字列出現回数で assert ④旧表記の残存チェック（例: 表記統一前の「新規／対応中…」が消えたか）⑤ `h2` の節番号連番
2. **Layer 2（Chromium 実描画）**: `pageerror` 0・`h2` 数・対象アンカー要素の可視・TOC リンクのクリックで URL がアンカーへ遷移・期待文言が描画されているか・`main` 本文文字数

実例（2026-09-23, assign-app 求人掲載の design.html）: 上記で構造破壊・アンカー切れ・改訂要求の反映漏れを人手ゼロで検出できた。

**Why:** HTML はタグ1つの閉じ忘れでレイアウトが崩れるが、`typecheck` や lint は無い。docs は「承認待ちで人に見せる成果物」なので、渡す前に Claude 側で壊れていないことの機械的保証が要る（[[feedback-execute-verify-before-done]] と同じ原則）。また Playwright は既に各リポジトリに入っているので追加コストがない。

**How to apply:**
- `package.json` のあるリポジトリの外に置いた CJS から叩くときは `createRequire('<repo>/package.json')` で `@playwright/test` を解決すると、リポジトリを汚さずに実描画できる。
- ローカルファイルは `pathToFileURL()` で開く（日本語パスも安全）。
- **assert の期待値が外れたら、まず期待値側を疑う**。今回 `#trace` の行数を「12.3 は表」と誤想定して 28 と書いたが実測 21（12.3 は `<ul>`）で、文書ではなく期待値が誤りだった。FAIL を見て即「文書が壊れている」と決めつけず、セレクタと期待値を実測と突き合わせてから直す。
- 関連: [[feedback-e2e-no-mutate-prod-shared-state]]（本番共有状態を書き換えない）、[[feedback-user-effort-over-claude-efficiency]]

## 索引の要約
- 静的HTMLドキュメントもNodeタグ整合+Chromium実描画の2段で検証。assert期待値が外れたら期待値側を先に疑う