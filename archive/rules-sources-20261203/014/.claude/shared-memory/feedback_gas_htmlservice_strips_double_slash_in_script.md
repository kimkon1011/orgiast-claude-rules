---
name: feedback-gas-htmlservice-strips-double-slash-in-script
description: GAS HtmlService は配信時に <script> 内の「//」以降を行末まで削る（文字列 "https://" や正規表現 \/\/ も巻き込む）。ページが SyntaxError で丸ごと動かなくなるので、テンプレート HTML の JS に // を一切書かない
metadata:
  type: feedback
---

# HtmlService は `<script>` の `//` を行コメントとして削る（文字列・正規表現の中でも）

2026-09-07 ブース制作アプリ「当日チェックリスト」管理画面で実測。ローカルの HTML は `node --check` を通るのに、
配信された iframe 内スクリプトは
- `/^https?:\/\//i.test(...)` → `/^https?:\/\` で行が切れ **"Invalid regular expression: missing /"**
- `u.indexOf("https://") === 0` → `u.indexOf("https:` で行が切れ **"Invalid or unexpected token"**
- `/** ... */` の JSDoc 行も全部消えていた（サイズ 6284→6127）
つまり HtmlService.evaluate() の出力段で JS コメント除去が走り、**文字列リテラルや正規表現の中の `//` も
コメント扱いで行末まで落とす**。ページの JS 全体が構文エラーになり、google.script.run が1つも動かない。
curl では外側ラッパーしか取れず気付けない。alert も出ない。

**Why**: GAS 側の実装依存（IFRAME サンドボックスのスクリプト前処理）。避ける以外に制御手段がない。

**How to apply**:
- HTML テンプレートの `<script>` 内に `//` を書かない: 行コメントは `/* */` も避けて JSDoc は削るか HTML コメント側へ。
  URL 判定は `u.indexOf("https:") === 0` のように `//` を含まない形にする。URL 文字列を JS に埋めるなら
  サーバ側から `<?= ?>` で渡すか `"https:" + "\u002f\u002f"` で組む。
- **検証は必ず iframe の中を見る**: Playwright で `page.frames()` から `googleusercontent.com` のフレームを取り
  `pageerror` を拾う（`~/…/scratchpad/verify_checklist.mjs` の型）。`--dump-dom` や curl では外側しか見えない。
- 実装レビュー時に `grep -n '//' src/ui/*.html` の `<script>` 部分がゼロであることを確認項目に入れる。
- 関連: [[feedback-gas-test-files-in-src-kill-whole-project]] [[feedback-green-tests-are-not-real-data-verification]]
