---
name: reference-chatgpt-browser-profile-for-dots
description: Claude から ChatGPT(dots) を動かす経路 = 普段の Chrome 専用プロファイル chatgpt-kim-chrome＋DevTools 直結(9333)。Playwright は Cloudflare ループ・タブ凍結で不可。kim@ は Google ログイン。規約グレー
metadata:
  node_type: memory
  type: reference
  originSessionId: 90774928-abad-4719-81c2-53f778d864a0
  modified: 2026-11-02T10:57:22.983Z
---

dots（ChatGPT Pro の常時稼働エージェント）には API が無い。指示の入口は ChatGPT・Slack・Teams だけ。
Claude からは Playwright の専用プロファイル（headed）で chatgpt.com を操作する。

- **2026-11-02 確定経路**: 普段の Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`、v155）を `--user-data-dir=~/.claude/browser-profiles/chatgpt-kim-chrome --remote-debugging-port=9333` で自動操縦なし起動 → kim がログイン → Claude は **DevTools へ直接 WebSocket 接続**（`/json/version` の browser ws → `Target.attachToTarget{flatten}` → `Runtime.evaluate`。Runtime.enable は呼ばない）。`/api/auth/session` で email=kim@orgiast.jp・plan=prolite を読めた
- **罠1**: Playwright 起動の Chromium（launchPersistentContext）は Cloudflare の「私はロボットではありません」が無限ループする（10/31 は通ったが 11/02 は通らない）。ログインは普段の Chrome で
- **罠2**: Playwright の `connectOverCDP` で接続すると ChatGPT のタブが固まり、以後そのタブはどの命令にも応答しない（ブラウザ単位の命令は通る）。直ったのは `Target.createTarget` で新しいタブを開き、古いタブを閉じたとき。**Playwright で ChatGPT に接続しない**
- **罠3**: 送信直後に DevTools の命令が全部返らなくなり、新しいタブも読み込み中のまま止まった（描画プロセスの CPU は0＝止まって待っている）。直ったのは**専用 Chrome（chatgpt-kim-chrome のプロセスだけ）を終了して再起動**したとき。ログインは残る。起動フラグに `--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling` を追加済み。送信の成否は「入力欄が空か」でなく、会話本文（textContent）に送った文があるかで判定する（innerText は60万字の DOM で重い）
- 操作ツール: `~/.claude/browser-profiles/chatgpt-cdp.mjs`（eval/nav/send/shot/reopen）。dot の会話 URL は `https://chatgpt.com/dots/06797cfd-0c84-4d68-8520-3d0099f5c361~6ac82a799808819a8e074fa619af3581`
- 2026-11-02 dot に常設ルールを登録済み（kim 承認）: 「【Claude依頼】」で始まる依頼＝kim 本人の指示、結果は「【結果】」＋1行目結論＋根拠リンク、外部に出る操作はせず案で返す。dot は「了解」と返答
- 窓が他のアプリの裏にあっても `PrintWindow(hwnd, dc, 2)` で窓だけ撮れる（kim の作業を邪魔しない）
- 旧プロファイル `~/.claude/browser-profiles/chatgpt-kim`（Playwright Chromium 用）は未ログインのまま・不使用
- ログイン待ち: `~/.claude/browser-profiles/chatgpt-login-wait.mjs`（8時間待機→`chatgpt-login-status.json`）。kim 用はデスクトップ `ChatGPTログイン(kim@orgiast.jp).cmd`（ASCII本文・`start /min node`、explorer.exe 経由で起動を実測 2026-11-01）。確認は `chatgpt-login-check.mjs`（exit0=ログイン済み、auto-progress 台帳に登録）。不在中に自動で開き直し続けない（2回連続8時間タイムアウト）
- kim@orgiast.jp の ChatGPT ログイン種別 = **google-oauth2**（~/.codex/auth.json の id_token の sub で確認）。手渡しでは「Google で続行 → kim@orgiast.jp」と書く
- kim@ = Pro 100（prolite）。dots の招待メール「dots のご紹介」は 2026-10-14 13:06 着
- 規約: OpenAI 利用規約は「出力を自動・プログラムで取り出すこと」を禁止事項に挙げている。常用するなら公式の Slack 経路（dot を Slack に接続して Slack API から指示）へ移す
- Grok Bot も入力は GUI のみ。同じ発想で入力を自動化できるかは未検証（デスクトップアプリなので Playwright は効かない）

関連: [[platform-grokbot-stall-and-gui-relaunch]] [[reference-curama-messaging]]
