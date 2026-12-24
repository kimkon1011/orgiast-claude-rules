---
name: discord-group-dm-read-via-uia
description: Bot が入れない Discord グループDM の履歴は tools/discord-read-window.ps1（Windows UI Automation）で kim の操作ゼロで全件読める。スクショ依頼・ユーザートークンは不要
metadata:
  node_type: memory
  type: project
  originSessionId: e59203df-6bb6-4311-862a-1dde9bdab6c1
  modified: 2026-11-02T05:55:46.864Z
---

Discord の **グループDM（Bot 参加不可・MCP `read_dm` はユーザートークン必須で不可）** の履歴は、
`C:\Users\uers\orgiast-main\tools\discord-read-window.ps1` で読む。Discord デスクトップのアクセシビリティツリー
（スクリーンリーダーと同じ Windows UI Automation 経路）を辿るので **トークン不要・規約問題なし・読み取り専用**。

実行（pwsh 7 で。Windows PowerShell 5.1 だと BOM 無し UTF-8 を CP932 で読んで日本語リテラルがパースエラーになる。ファイルは BOM 付きで保存済み）:
```
pwsh -NoProfile -ExecutionPolicy Bypass -File C:\Users\uers\orgiast-main\tools\discord-read-window.ps1 -Chat 'W2様' -Out <出力.md> -MaxRounds 40
```
- `-Chat` は DM 一覧のリンク名の正規表現。UIA Invoke で自動的にそのチャットへ切り替える（kim がクリックする必要なし）
- 画面外の過去分は ScrollPattern / PageUp で自動スクロールし、新規 0 件が 3 回続いたら停止。1 行 1 メッセージ `- 発言者 [が X に返信中] , 本文 , 時刻` で時系列出力
- 前提は「Discord デスクトップが起動している」だけ（最小化でも可、ロック画面では不可）。初回は Chromium がツリーを作るまで数秒待つ（スクリプト内で warm-up 済み）
- 2026-10-04 実測: 「W2様　内部グループ」35 件（9/29〜当日）を 1 回で取得
- 2026-10-08: DM 一覧は仮想化リストで、古いグループは画面外になりリンクが見つからない（exit 4）。Ctrl+K クイックスイッチャー＋クリップボード貼付のフォールバックを追加。切替後にリスト名が `-Chat` と一致しなければ exit 6 で止まる
- **未コミットのまま置くと sync-orgiast-main が消す**（10/4 作成→10/8 消失、退避コミット 8e79144 から復元）。PR #653（kimkon1011/orgiast-claude-rules）でコミット済み。消えていたら `git log --all -- tools/discord-read-window.ps1` で探し、`git show <sha>:<path> > <path>` を bash で復元する（PowerShell パイプだと文字化けする）

- **2026-10-15: 投稿も同経路で可**（kim 依頼「グループに投稿して」）。手順: read-window で `-Chat` を開く（`×` 等を含む長い名は Ctrl+K で誤チャットに飛ぶ→短い部分文字列で指定し exit 6 で検証）→ 開いているリスト名を再検証 → 名前がチャット名の `Document` に SetFocus → クリップボード貼付 → Enter → read-window で再読して本文1件を確認。「倉庫澤田さん×プロデューサー社員」に kim 名義で1件投稿・実測確認済み。スクリプト雛形は当日 scratchpad の discord-post.ps1（当時未コミット→ 2026-10-17 に #840 でコミット済み、下記）
- **2026-10-17: read-window・post とも PR #840（6338c15, origin/main 到達済み）で tools/ コミット済み**。`discord-post.ps1`（投稿）と `discord-read-window.ps1` 改良版のほか、kim向けDM返信案を Claude Code に提示する仕組み（`discord-dm-drafts.mjs` / `discord-dm-state.ps1` / `hooks/discord-drafts-context.mjs`）も同梱。「orgiast-main にスクリプトが無い」ように見えたら、まず `git -C C:\Users\uers\orgiast-main branch -a --contains 6338c15`（ローカルが rescue ブランチ等の古いチェックアウトの可能性）。手動で複写すると未追跡ファイルが sync に消されるので、converge で origin/main から降るのを待つ
- **2026-10-15: 1対1DMは `-Switch '@名前'` で開く**（scratchpad 版に追加した引数。Ctrl+K に `@` 付きで貼る＝ユーザーDM限定）。`-Chat '辻有香'` だけだと「白川　絵美, 辻有香(グループメッセージ)」を先に開き、正規表現 `^辻有香$` でも Ctrl+K 経由で同じグループに飛ぶ（exit 6）。`-Chat '^辻有香$' -Switch '@辻有香'` で 1:1 を取得できた。古い依頼の元メッセージは `-StableRounds 12` で遡る
- **スマホ画面の「#辻有香 › 💬」はスレッドではなく DM 内メッセージへのリンク**（DM相手名がチャンネル名として表示される）。サーバーを探したり Bot 招待を頼んだりしない（10/15 に誤って招待を頼んだ）
- 「Bot はグループDM不可」は API 経路の話。**kim 本人名義なら UIA で送れる**ので、貼り付けを kim に頼む前にこちらを試す
- **2026-10-18 実測: 多忙なグループDMで数日前まで遡るには `-StableRounds` を上げる**。既定 `-StableRounds 3` だと「倉庫澤田さん×プロデューサー社員」は最新30件（約2日分）で停止し、10/15 の投稿に届かなかった。`-StableRounds 15 -MaxRounds 60` で 10/03〜10/18 の 234 件を取得できた。読み込みは数ラウンドおきに段階的に増える（30→50→70→…）ので、0件が続いても数回待つ必要がある
- **2026-10-18: PDF 添付つき投稿も成功**（バッジ PDF 2件をグループ DM へ）。`pwsh -STA` で `[System.Windows.Forms.Clipboard]::SetFileDropList` → Ctrl+V で添付、続けて本文を貼って Enter。罠3つ: ①discord-post.ps1 の入力欄探索は**画面全体の Document（名前＝チャット名）を先に拾い**「入力欄が空でない」で止まる → `Edit` かつ名前 `<チャット名>へメッセージを送信` で探す ②空行に U+FEFF が入るので照合前に除去 ③read-window の `-Chat` は**完全一致比較**（正規表現の `^…$` を付けると exit 6）で、失敗すると **Ctrl+K スイッチャーが開いたまま残り次の Enter を吸う** → 送信後は入力欄が空になったかを読み返して判定。雛形は当日 scratchpad の discord-post-files.ps1 / discord-send-pending.ps1
- **2026-11-02 実測: 最新側を読むなら「遡る前」に `-Recent N` で先に取る**。`-MaxRounds 220` で澤山DMを最古(2025/06)まで遡った後は、別チャット経由で開き直しても表示が最上部のまま復元され、`-Recent` も最古80件しか返さない（メッセージ List は ScrollPattern 非対応で SetScrollPercent が効かない）。下へ戻すには Discord の前面化＋End キーが要るが、kim が別アプリ使用中だと `Discord focus unavailable` で止まる。また初回の開き直しでは最新(11/02)ではなく 2026/08/20 付近から上向きに読まれ、8/20〜最新が欠けた
- 金・澤山・百瀬の3人グループ DM の正確な名前は `百瀬　12月末までお休み, 澤山　貴俊`（全角スペース）

**Why:** kim が「Discord のスクショを何枚も撮るのが手間、LINE のトーク履歴共有みたいにしたい」(2026-10-04)。ユーザートークンはセルフボット扱いで垢BAN リスクがあり使えない（[[feedback-secretary-dispatch-via-individual-dm]]）。
**How to apply:** 「Discord の○○グループを読んで」と言われたら、スクショを頼まず **まずこのスクリプトを実行**する。サーバーチャンネルは従来どおり MCP `list_messages` が第一経路。関連: [[discord-mcp-connector]]
