---
name: feedback-gas-test-files-in-src-kill-whole-project
description: GAS の rootDir(src) に *.test.js を置いて clasp push すると同名関数の再宣言で SyntaxError になり、Web アプリ・コマンドキュー・全トリガーがエラーも出さず全部止まる。.claspignore で除外が必須
metadata:
  type: feedback
---

# src/*.test.js を GAS に push すると「プロジェクト全体」が死ぬ

2026-09-06 に別セッションが `src/StaffDrivers.test.js` / `src/TruckExteriorSpec.test.js` を commit `80eb591` と一緒に
`clasp push` した。テストが実装と同じ関数名を再宣言するため、GAS は
`SyntaxError: Identifier 'StaffDrivers_resolveColumns' has already been declared` で**全ファイルの読み込みに失敗**。
結果: Web アプリ(HEAD)は「エラー」ページ、`processCommandQueue` 等の**全トリガーが黙って動かなくなった**
（[[feedback-booth-drive-cmdqueue-enables-live-verify]] の「キューが静かに止まる」の真因はこれ）。
版固定デプロイ(@14)だけ生き残っていたので不具合フォームは動き、誰も気付かなかった。

**Why**: Apps Script は全 .gs/.js を1つのグローバルスコープで読む。1ファイルでも構文エラーなら全部止まる。
node:test 用に `module.exports` ガードを付けても、トップレベルの `const`/`function` 重複は避けられない。

**How to apply**:
- テストは `test/*.test.mjs` に置く（ブース制作アプリの既存規約）。`src/` 直下に置くなら `.claspignore` に
  `**/*.test.js` `*.test.js` を入れる（ブース制作アプリは 2026-09-07 に追加済み）。
- `.claspignore` を追加しただけでは remote の既存ファイルは消えない場合がある。push 後に **Web アプリ URL を
  curl して SyntaxError が出ないこと**を確認する（`clasp push` は成功と出る）。
- 「キューが拾わない／トリガーが動かない」と見えたら、まず HEAD の Web アプリ URL(`/dev` か `?app=`) を開いて
  構文エラーを疑う。エラーは Web アプリのエラーページにだけ出る。
- clasp 3.x の `.claspignore` に `**/**` + `!src/**` の否定パターンを書くと全ファイルが無視され
  「Script is already up to date」しか出なくなる。除外パターンだけを書く。
