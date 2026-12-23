---
name: feedback_discord_group_dm_send_via_post_ps1
description: グループDMへの kim 名義送信は tools/discord-post.ps1（UIA貼付）で Claude が送る。コピペ手渡しは禁止。入力欄検出は「へメッセージ」で絞る
metadata:
  node_type: memory
  type: feedback
  originSessionId: b3fdca9b-ca73-4d11-9972-8a75c00bb3a9
  modified: 2026-10-30T03:06:02.164Z
---

グループDM（Bot 不可・user token 未設定）でも、`tools/discord-read-window.ps1 -Chat '<名前>'` で開いて `tools/discord-post.ps1 -Chat '<名前>' -BodyFile <file>` で kim 名義送信できる。2026-10-20 DEC案件で、これを調べずに「貼り付けて送って」と手渡した。

既知の不具合（2026-10-20 実測）: discord-post.ps1 の入力欄検出が `Name -match 'メッセージ'|チャット名` のため、画面全体の Document を拾い「input box not empty」で exit 9。`Name -match 'へメッセージ'`（例「○○へメッセージを送信」）に絞ると Edit を正しく拾う。kim が PC 操作中だと前面化に失敗して exit 8 になる。その場合はデスクトップのワンクリック（tools/make-desktop-launcher.mjs）で kim のダブルクリックから送る。

さらに2点（同日実測）: ①Discord は貼り付けた空行に U+FEFF を入れるため、`\s` だけで正規化すると本文が一致せず「Pasted body mismatch」で止まる → 比較前に `[﻿￼]` を除く。②送信後に discord-read-window.ps1 で読み直すと、空の入力欄で↑キー相当が効いて直前の投稿が編集モードになる → 読み直した後に Esc を送り、「Escキーでキャンセル」が消えたことを確認する。kim が操作中だと前面化に失敗するが、数秒おいて1回再試行すれば通ることが多い（デスクトップに渡す前に再試行する）。

**本体修正済み（2026-10-21 / PR #939）**: 上記3点は scratchpad 版だけでなく `tools/discord-post.ps1` / `tools/discord-read-window.ps1` 本体に反映した（入力欄は『へメッセージ』優先＋画面半分超の要素除外、比較前に U+FEFF/U+200B 除去、編集モード検出時に Esc＋解除確認）。マージ後の版では手作業の回避策は不要。なお `.ps1` は **UTF-8 BOM 付き**で保存しないと Windows PowerShell 5.1 が日本語リテラルを誤読する（BOM なしの検証スクリプトで実際に誤読した）。

**追補（2026-10-23 / PR #993）**: #939 は U+FFFC（10/20 に画面テキストで実測）を除去しておらず、テストも無かった。`Normalize-DiscordText` 関数（U+FEFF/200B/200C/200D/2060/FFFC 除去→空白圧縮）に統一し、`tools/discord-post.test.mjs`（pwsh で関数を実行する7件）を追加、CI 緑でマージ。**未検証のまま残っているもの: 送信後の編集モード自動解除**（実送信しないと再現できない）→ 次回実送信時に `EDITMODE: cleared` か、表示に「Escキーでキャンセル」が無いことを確認して、ここに結果を書く。「修正が入った」と「再発しないことをテストした」は分けて報告する。

**実送信確認（2026-10-26）**: 佐藤秘書チームの皆様へ orgiast-main 版 post.ps1 で送信→ BOX=Edit「…へメッセージを送信」を正しく検出、SENT、再読で本文1件・「Escキーでキャンセル」なし＝編集モード問題は再発せず。パスは `C:\Users\uers\orgiast-main\tools\`（CLAUDE.md配布 側には無い）。

**個別DMが開けない時（2026-10-29 実測）**: `-Chat '白川　絵美'` だけだと、名前を含むグループDM（澤山・白川・大平）のリンクが先に当たって exit 6 になる → `-Chat '<名前>' -Switch '@<名前>'` でクイックスイッチャーから開くと個別DMが開く。入力欄に kim の書きかけが残って exit 9 のときは、kim が不要と答えたら scratchpad の dc-clear.ps1 方式（中身が一致したときだけ Ctrl+A→Delete→空を確認）で Claude が消す。

**前面化リトライで kim の打鍵が混入（2026-10-30 実測）**: read-window の1回目が focus unavailable → 5秒後の再試行で前面化した瞬間に kim の打鍵「５」が DM 入力欄に入り、post.ps1 が exit 9。Claude 起因の文字なので確認不要で消してよい。IME 未確定扱いで Ctrl+A→Del では消えず、`{ESC}`→`{END}`→文字数分 `{BACKSPACE}` で消えた（中身が期待値と一致した時だけ実行）。

**Why:** user token / Bot が不可でも UIA 経路があるのに、MCP の失敗だけ見てコピペを頼んだ（手渡し後に自分で送れた＝後悔パターン）。
**How to apply:** Discord のグループDMへの送信を頼まれたら、最初に discord-post.ps1 を使う。関連: [[feedback_discord_reply_draft_confirm_send]] [[feedback_secretary_dispatch_via_individual_dm]]
