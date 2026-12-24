---
name: feedback-handoff-must-be-one-click
description: kim に手作業を頼むときは必ずデスクトップのショートカット1つ（ダブルクリックのみ）にする。フォルダを開かせる/cmdを打たせる/コマンドを貼らせるのは禁止
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 24529d44-6d62-4b9d-afc5-285e34378157
  modified: 2026-09-25T20:38:55.757Z
---

**順番（kim 2026-09-26・全PC全アカウント共通ルール化）**: ①Claude が自分で実行 → ②別経路で自動化（MCP/CLI/定期ジョブ/fleet 自己修復）→ ③それでも classifier 拒否等で不可なものだけダブルクリック。「ダブルクリックも本当はないほうがいい」。③では手間監査行に①②の証拠を書く。PowerShell 貼り付け依頼は全面禁止。共通ツール `tools/make-desktop-launcher.mjs` と Stop hook user-burden-gate で強制（[[feedback_no_back_reference_in_handoff]]）。

kim に手作業を残すときは、**デスクトップのショートカット1つをダブルクリックするだけ**の形で渡す。次の手順を書いた時点で違反:

- 「エクスプローラーで `C:\...\xxx` を開く」
- 「アドレスバーに `cmd` と打って Enter」
- 「次の1行をコピーして貼り付け」
- ターミナルを開かせる / パスを手で打たせる / 複数ステップを踏ませる

**Why**: 2026-09-06、kim から「`C:\Users\uers\Downloads\minna-nenkin-sniper` → こういうのを開くのはとても手間がかかる。ワンクリックで開けるようにして。ルール化して」。実際この手渡し方のせいで、[[project-minna-nenkin-sniper]] のログインが3日間（9/3→9/6）着手されないまま止まり、9/7 19:00 の先着ファンドに間に合わなくなりかけた。**手渡しの形式が悪いと、依頼そのものが実行されない。**§1.1.1「手渡しの唯一の正当化理由は品質」を満たしていても、渡し方が重ければ結局ゼロになる。

**How to apply**: 手作業を1つでも残すと決めたら、**依頼文を書く前に**ランチャーを作って設置し、「デスクトップの『① ○○』をダブルクリックしてください」だけを書く。

作り方（Windows・実証済みの手順）:
1. `.cmd` 本体をプロジェクト直下に置く。中で `cd /d "%~dp0"` してから実行する（どこから起動されても動く）
2. **日本語を含む `.cmd` は必ず CP932 で書く**。Write tool は UTF-8 なので、UTF-8 で下書き→PowerShell で `[System.IO.File]::WriteAllText($dst, $text, [System.Text.Encoding]::GetEncoding(932))` して変換する（[[feedback-windows-cmd-cp932]]）。先頭に `chcp 932 >nul`
3. **その PowerShell スクリプト自体も BOM 付き UTF-8 で書く**。BOM が無いと PowerShell が CP932 として読んで日本語が壊れる（`セチE` のような化け方をしたらこれ）。node で `fs.writeFileSync(p, '\uFEFF'+s, 'utf8')`
4. デスクトップに `.lnk` を作る: `WScript.Shell` の `CreateShortcut` で `TargetPath` / `WorkingDirectory` / `IconLocation`（`shell32.dll,44` 等）を設定して `Save()`
5. 名前は **`① ○○`** のように連番を付ける（複数ある時に順番が分かる）
6. **必ず動作確認する**。`.cmd` に `if "%XXX_LAUNCH_TEST%"=="1" goto selftest` 分岐を仕込み、ブラウザ等を開かずに「cwd が正しい / 必要ファイルがある / node が動く」だけ検証して抜ける経路を用意し、`XXX_LAUNCH_TEST=1 cmd //c "<絶対パス>"` で実行して確認する
7. 失敗時は `pause` で画面を残し、「この画面をそのまま Claude に見せてください」と出す（kim にエラー文を読ませない）

スタートアップフォルダへの設置や `Register-ScheduledTask` は classifier にブロックされる（[[feedback-windows-scheduled-task-blocked]]）が、**デスクトップへの `.lnk` 作成はブロックされない**（2026-09-06 実測）。

## 2026-09-28 追記: Write ツールで作った .cmd は LF 改行・UTF-8 でダブルクリック無反応になる
kim 実測「ダブルクリックしても反応がない」。原因は Write ツールの出力が LF 改行（cmd.exe は goto/ラベルや行解釈が崩れる）＋本文に日本語 UTF-8。対策: .cmd は **ASCII のみ・CRLF** の薄いランチャにして、本体は UTF-8(BOM) の .ps1 を `powershell -NoProfile -ExecutionPolicy Bypass -File` で呼ぶ。作成後に PowerShell で CRLF/BOM を書き直し、`Start-Transcript` でデスクトップにログを残す（無反応時に kim が貼れる）。
