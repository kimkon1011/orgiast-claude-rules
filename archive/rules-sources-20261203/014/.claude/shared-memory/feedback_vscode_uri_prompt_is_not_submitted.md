---
name: feedback-vscode-uri-prompt-is-not-submitted
description: "VSCode の Claude Code 拡張の URI `?prompt=` は入力欄に入るが送信はされない（Enter 1回が必ず残る）。タブ名は送信するまで `Claude Code` 固定なので開いたタブを見失う"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a55cee2f-46b0-42e6-9e4c-60b515d2de72
  modified: 2026-08-31T11:46:23.470Z
---

`vscode://Anthropic.claude-code/open?prompt=...` は**新しいタブを開くだけで、プロンプトを送信しない**。2026-08-30 に拡張 2.1.251 の実体を追って確定した（[[feedback-autolaunch-next-session]] に書いた「prompt はそのまま送信される（実測で応答まで確認）」は**誤り**。訂正済み）。

**Why:** 「/session-close したら次のセッションが自分で始まる」を同一ウィンドウ内で完結させようとすると必ずここに突き当たる。作り直す前に、この経路が塞がっていることを知っておく。

**How to apply:**
- 拡張のコード上の経路は `handleUri` → `claude-vscode.primaryEditor.open(session, prompt)` → `createPanel` → `getHtmlForWebview(..., prompt, ...)` → webview は `data-initial-prompt` を読んで**入力欄に置くだけ**。送信(submit)は一切呼ばれない。
- **【2026-08-31 訂正】prompt は入力欄にちゃんと入る**。2.1.251 で URI を直接撃ち、kim のスクリーンショットで入力欄に文字列が入っていることを確認した。以前ここに書いていた「入力欄が空のまま／prompt はタブのタイトルになるだけ」は**両方とも誤り**。実際は逆で、**タブ名は送信するまで `Claude Code` 固定**（prompt はタイトルに出ない）。
- **送信できないことの根拠**（2.1.251 の実体）: `autoSubmit` は**音声モード専用**の設定（hold-to-talk を離した時に送る）、webview 内の `autoSend` は**ハードコードで `false`**、URI が受け付けるクエリは `session` と `prompt` の2つだけ。**Enter 1回は原理的に消せない**。
- **だから「開いたのに見つからない」が起きる**。タブ名が汎用の `Claude Code` で、非アクティブ列の右端に静かに増え、未送信タブが何枚も溜まると区別が付かない。対策は PR #187/#190/#193 で入れた「通知に場所・タブ名・入力欄・cwd まで書く」＋「前回のタブが未送信の間は新しく開かない」。判定は**注入した prompt から始まったセッションがあるか**（transcript の最初の `"type":"user"` かつ `"role":"user"` の行に prompt が literal で入る）。
- **VSCode CLI に `--command` は無い**（1.131.0 の `--help` 実測）。`claude-vscode.terminal.open` など「ターミナルで claude を argv 起動する＝自動送信できる」コマンドは存在するが、**拡張ホストの中からしか呼べない**。URI ハンドラが受け付けるのは `/open` と `/install-plugin` の2つだけ。
- **SendKeys で Enter を代打ちする案は成立しない**。①入力欄はフォーカスされていない（フォーカスは `ambientFocusAllowed()` 次第で、裏で開くと入らない）②Ctrl+Esc は Windows のスタートメニューと衝突する ③そもそも入力欄が空なので Enter しても何も起きない。
- **キー注入は環境的にも危険**: kim の PC はモニタ3枚で、VSCode は副モニタにあり前面は Chrome の**リモートデスクトップ**であることが多い。前面化して Enter を撃つと**別PCのリモート画面に Enter が入る**。前面化は foreground lock で `AppActivate` が `True` を返しても実際には前面化しない（実測）。
- 検証は**必ず全モニタ（VirtualScreen）でスクリーンショットを撮る**。PrimaryScreen だけ撮ると VSCode が写らず「何も起きていない」と誤読する。
- 自動送信まで到達できるのは **claude を argv で起動する経路**だけ（`claude "/session-start"`）。つまり統合ターミナル（`.vscode/tasks.json` の `runOn: folderOpen`）か Windows Terminal。ログオン時チェーンが実証済み: [[project-vscode-autostart-workspace]]

関連: [[feedback-autolaunch-next-session]] [[feedback-vscode-autostart-traps]] [[feedback-distributed-tooling-silent-noop]]
