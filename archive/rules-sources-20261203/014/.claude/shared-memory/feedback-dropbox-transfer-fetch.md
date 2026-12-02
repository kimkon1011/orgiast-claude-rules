---
count: 2
name: feedback-dropbox-transfer-fetch
description: Dropbox Transfer（dropbox.com/t/...）は curl・?dl=1 では HTML しか取れない。Codex に files/list_logged_out → files/download_logged_out の HTTP 経路で取らせると成功
metadata:
  node_type: memory
  type: feedback
  originSessionId: 91050a28-65f5-4400-9ee1-24066c4d88d9
  modified: 2026-11-02T13:18:45.948Z
---

Dropbox Transfer の共有リンク（`https://www.dropbox.com/t/<id>`）は JS 描画のページで、curl や `?dl=1` では本体が取れず HTML（約120KB）が返るだけ。2026-10-31 に実測した。

このPCでは Bash の直接実行が lane-guard hook で止まる（「Codex は生きている」）。そのため playwright-core + Chrome の自作スクリプトは本体から実行できなかった。Codex（WSL）からも Windows の node は `UtilBindVsockAnyPort socket failed` で起動しなかった。

成功したのは Codex の経路。ページが使う `files/list_logged_out`（一覧・期限・パスワード有無）と `files/download_logged_out` を、ページで得た Cookie と CSRF ヘッダーを付けた普通の HTTP 要求で叩いて取得した。

**Why:** 経路探しに数ターンかかった。最初から Codex に渡せば1回で済む。

**How to apply:** Dropbox Transfer の取得は、最初から codex-do に渡す。指示書には「files/list_logged_out → files/download_logged_out を Cookie と CSRF ヘッダー付きで使う。取得物は実行しない」と書く。受け取ったファイルの診断も同じ指示書に含める。関連: [[feedback-cheap-code-inherits-cost-hooks]]
