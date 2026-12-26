---
name: reference-heteml-control-panel-automation
description: heteml コントロールパネル（admin.heteml.jp）の PHP 版切替を Playwright で自動化した実測手順。ログイン→ /web/php/ → 行の select[name=version] → 「変更する」→ confirm ダイアログ accept
metadata:
  type: reference
  originSessionId: fa52dad7-5739-42dc-ac51-e66c12fdafb7
  modified: 2026-10-23T05:26:10.207Z
---

- スクリプト: `C:\Users\uers\.claude\launchers\heteml-php.mjs`（`list` / `set <domain> "<版>"`）。playwright-core は `~/.claude/nightly-repo/node_modules`、Chromium は `%LOCALAPPDATA%\ms-playwright\chromium-1243\chrome-win64\chrome.exe`（`CHROME_EXE` で指定。`chrome-win` ではなく `chrome-win64`）
- 認証: Drive「サーバー情報」Doc の「第一サーバー ID／パス」。JSON `{id,pw}` を `HETEML_CREDS_JSON` で渡す（ファイルは scratchpad に置き、コミット・貼り付けしない）。ログインフォームは `input[type=text]` + `input[type=password]` + Enter で通った（2FA・CAPTCHA なし、2026-10-23 実測）
- PHP 設定: `https://admin.heteml.jp/web/php/`。ドメインごとに `<tr>` に `select[name="version"]`（選択肢: 8.3 モジュール版 / 8.5〜5.6 CGI版）と「変更する」。クリックで `confirm("PHPの設定を実行してよろしいですか？")` が出るので `page.on('dialog')` で accept。パネルの表示は即時に変わるが、**実サイトの X-Powered-By が切り替わるまで数分かかる**（hoiku100.jp: 8.3 に設定後 3 分以上 7.4.33 のまま）
- トップページのリンク探索は不安定（ニュース記事の「PHP」に吸われる）。URL 直打ちで行く

**How to apply:** heteml 上の WordPress を PHP 8.x へ上げる時は `set` → `until curl -sI | grep x-powered-by: php/8` を background で待つ → 本文に fatal error/warning が無いか grep → 問題なら同じ手順で 7.4 に戻す。[[reference-heteml-servers-and-renewal]] [[reference-vulnerability-ledger-2026-10]]
