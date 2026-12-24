---
name: project-orgiast-setup-mac
description: 社内配布のClaudeセットアップのmacOS版。install-orgiast.sh + フック4本を.mjs化。2026-08-18 実機パイロット合格(OK23/NG0)で本番投入可。配布Doc ID 1WOdzxS5…TuJ4
metadata: 
  node_type: memory
  type: project
  originSessionId: 17b59ff0-896c-40f9-8c33-e203558a90a3
  modified: 2026-08-17T08:40:07.080Z
---

社内配布インストーラが Windows(PowerShell)専用だったため、Mac ユーザー(古川未歩・佐藤優奈)の要望を受けて **2026-08-17 に macOS 対応を新設**(commit c6bae6d / main)。[[project-orgiast-onboarding-guide]]

**配布Doc(Mac専用・Windows版とは別物)**: [【Mac版】オージャストAI設定のお願い](https://docs.google.com/a/orgiast.jp/document/d/1WOdzxS5mlQDUJYpPKXb9u8f8QOZjUhFcALwUW6qTuJ4/edit) — Windows版 [1LbkbWZ…IvNyw](https://docs.google.com/a/orgiast.jp/document/d/1LbkbWZKsbzjucjAG1kzdDnmeYjz1BWgZiLeTWSIvNyw/edit) と同じ親フォルダ。キー埋め込み済み・1行貼るだけ。

**構成**:
- `tools/install-orgiast.sh` — **sudo を一切要求しない**設計。Node が無ければ nodejs.org 公式 tarball を `~/.orgiast/node` へ(Homebrew に依存しない=brew導入自体が sudo とビルドを要求するため)。リポは curl+unzip(git を使わない=Xcode CLT の GUI ダイアログを避ける)。定時実行は launchd ユーザーエージェント。**Ollama は Mac 未対応でスキップ**(dmg の GUI ドラッグが無人化できない)。npm prefix は**書き込み可能なら**尊重し、不可なら `~/.orgiast/npm` へ切替(下記の実機バグ参照)。
- `tools/{onboarding-sync,cost-loop,pretooluse-delegation-warn,verify-before-done-detector}.mjs` — .ps1 フック4本の移植。**.mjs なのでクロスプラットフォーム**＝将来 Windows 側もこれに寄せられる。
- `tools/register-hooks.mjs` — settings.json / .claude.json の編集を node で行う(**macOS に jq は無い**、sed での JSON 編集は事故のもと)。冪等・バックアップ・無関係キー保持。
- `tools/selftest-install.sh` / `docs/SETUP-MAC.md`。
- `.gitattributes` で `.sh`/`.mjs` を **LF 固定**。CR が1文字混ざると macOS の bash は全行 `command not found` で全滅する。このリポは autocrlf=true で .gitattributes が無かった。

**2026-08-17 実機パイロット(百瀬さん MacBook Air / node v24.15.0 公式pkg導入済)= OK 20 / NG 3**。全体は成功、Codex CLI だけ `EACCES: permission denied, mkdir '/usr/local/lib/node_modules/@openai'` で失敗 → 修正して push 済(再実行で解消見込み)。
- **真因＝`npm config get prefix` は未設定でも既定値 `/usr/local` を返す**。「既に prefix が設定済みなら尊重する」という条件が**常に真**になり、書けない `/usr/local` のまま `npm i -g` していた。**判定は「設定されているか」でなく「書き込めるか」(`lib/node_modules` が存在して `-w`)**。Node を公式 .pkg で入れた Mac(=大多数)で必ず踏む。同種の「既定値が返るので"未設定"を判定できない」罠は他の CLI 設定でも起きるので、以後は必ず**能力(書けるか/使えるか)で判定**する。
- ついでに `tools/fleet-poller.mjs` を移植(Mac だけ日次自己チェック報告が欠けていたため)。非Windowsでは `selftest-install.sh` を叩く。ホワイトリスト方式は維持。
- 仕様どおりのスキップを selftest が `[NG]` と数えて利用者に「壊れている」と誤認させていたので `[注意]` に変更(NG件数から除外)。

**2026-08-18 再実行で パイロット合格 = OK 23 / NG 0**(百瀬さん MacBook Air)。Codex CLI 導入・ログイン・launchd 2件(03:00 夜間バッチ / 03:15 フリート点検)すべて成立。**Mac 配布は本番投入可**。→ 古川未歩さん・佐藤優奈さんへ展開可。
- 実行ログの `[注意] Kimiキー未指定` は**対応不要**。鍵は Doc 埋め込みをやめ [[project-orgiast-keyserve]] から自動配布に移行済で、`onboarding-sync.mjs` の `provisionKeys()` が日次で `~/.claude/` に**存在しないファイルだけ**作る。Mac 版にもこれが入っている(配布URLの実物で確認)。**今後 Doc に鍵を書き足さないこと**。

**検証済み(隔離HOMEで実行・実PCの設定は不変)**: フック登録の冪等性/既存設定保持、cost-loop が単一行の妥当な SessionStart JSON を出すこと、onboarding-sync がマーカー間だけ置換し前後の個人ルールを保持すること、配布URLの実物が LF かつ `bash -n` OK。
**実機で確認済(2026-08-18 パイロット)**: launchd 2件、Node 検出、`scutil` ラベル、ブラウザ経由の codex login。当初は kim 環境に Mac が無く机上のままだったため1人目をパイロットにした = この進め方は正解だった([[feedback-test-under-real-runtime-conditions]])。

**How to apply**:
1. **マーカー判定は .ps1 の 104-108 行が正**: 行を trim して `'<!-- BEGIN: オージャスト共通ルール'` で**始まり** `'-->'` で**終わる**行を BEGIN とする。Codex が「日付形式必須の正規表現」に厳格化した結果、`v1` 等の BEGIN 行を持つ CLAUDE.md で**マーカー無しと誤判定→末尾に二重追記**するバグを出した(隔離環境で検出・修正済)。厳しすぎる一致も、緩すぎる部分一致([[feedback-onboarding-marker-false-match]])も、どちらも実ファイルを壊す。
2. context を注入するフック(cost-loop)に `async:true` を付けない(黙殺される)。
3. Mac 版を触ったら **Windows の .ps1 は変更しない**(既存メンバーの環境を壊さないため、当面2系統を併存させる)。

## 索引の要約
- 2026-08-18 パイロット合格
