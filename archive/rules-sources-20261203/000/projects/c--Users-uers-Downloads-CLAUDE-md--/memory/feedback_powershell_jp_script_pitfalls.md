---
name: feedback-powershell-jp-script-pitfalls
description: PowerShell 5.1 で日本語を扱う .ps1 の罠 - BOM必須・param default不可・&&禁止・Body化け・wscript hidden起動でOutputEncodingがOEMコードページに落ち子プロセスUTF-8出力が化ける
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 33fcfaf4-121c-40f8-95d1-3204eec636b6
  modified: 2026-09-01T16:37:17.297Z
---

# PowerShell 5.1 で日本語入り .ps1 を作る時の 2 大罠

**ルール:** Windows PowerShell 5.1 をターゲットにする `.ps1` で日本語を扱う時は、必ず以下を守る：

1. **BOM 付き UTF-8 で保存する** (`[Text.UTF8Encoding]::new($true)`)
2. **`param()` の default 値に `$PSScriptRoot` を使わない**。default は無指定にして、body で `if (-not $X) { $X = Join-Path $PSScriptRoot ... }` で代入する

**Why:**
1. BOM 無し UTF-8 .ps1 を PowerShell 5.1 が読むと、システムコードページ (日本語 Windows なら CP932 = Shift-JIS) として解釈する。スクリプト内に直接書いた日本語リテラルが Discord 等の出力で `綱・ぅ繧ｸ繧励Ξ繧、` 等の文字化けを起こす。BOM があれば UTF-8 として読まれる。Write tool / `Set-Content -Encoding UTF8` のデフォルトは BOM 無しなので明示が必須。
2. PS 5.1 では `param([string]$X = (Join-Path $PSScriptRoot 'foo.json'))` のように param default で `$PSScriptRoot` を使うと、稀に空文字列で評価されて `Join-Path` がバインドエラーになる。`& powershell.exe -File <script>` 経由で呼ばれた時の特定環境で再現する。kim PC (uers) では再現せず、T3 PC (kimko) で再現した実例あり (Display Monitor プロジェクト 2026-06-03)。

**How to apply:**
- 全プロジェクトの新規 `.ps1` 作成時：日本語リテラルがあれば BOM 付き UTF-8 で書く。Write tool 利用後に `[byte[]](@(0xEF,0xBB,0xBF) + [IO.File]::ReadAllBytes($f))` で先頭に BOM を付ける処理を入れる
- `param()` の default 値からは `$PSScriptRoot` を排除し、body 先頭で `if (-not $X) { $X = Join-Path $PSScriptRoot '...' }` に書き換える
- 既存スクリプトで文字化け or `Join-Path` 空エラーが出たら、まずこの 2 つを疑う
- ASCII のみのスクリプトでも BOM 付きで統一する方がトラブルが少ない (PS 5.1 互換と PS 7 互換を両立できる)

## 3つ目の罠: user に渡すコマンドで `&&` を使わない（2026-08-04 追加）

kim・社内PC のターミナル既定は **Windows PowerShell 5.1**（pwsh 7 ではない）。`cd "パス" && node script.mjs` を渡すと `トークン '&&' は、このバージョンでは有効なステートメント区切りではありません`（ParserError / InvalidEndOfLine）で**必ず失敗する**。

- ✅ `Set-Location "パス"; node script.mjs`
- 空白・日本語を含むパス（`CLAUDE.md配布` / `学会協賛メディア`）は必ず `"` で囲む
- Unix コマンド（`head` / `tail` / `which` / `touch` / `wc -l`）も無い

2026-08-04 に実際に `&&` 入りコマンドを kim に渡して失敗させた。**Claude 自身の PowerShell tool は pwsh 7 なので `&&` が通る**が、user の端末は PS5.1 なので同じ書き方を渡してはいけない。ONBOARDING §1.1 と rules-extracted/automation-first-checklist.md §1.1.3.2 に反映済（PR #5）。

## 4つ目の罠: `Invoke-RestMethod -Body` に「文字列」を渡すと非ASCIIが `?` になる（2026-08-19 追加）

ファイルを BOM 付き UTF-8 で正しく保存しても、**送信時**に化ける別経路がある。PS 5.1 は
`-Body` が文字列だと ContentType の charset を見ずに非Unicodeへ落とし、日本語が全部 `?` になる。

```powershell
# ❌ 日次設定チェック: OK 26 / NG 2 … NG: settings.json 破損
#    → ???????: OK 26 / NG 2 . NG: settings.json ??
Invoke-RestMethod -Uri $wh -Method Post -ContentType 'application/json' -Body (@{ content = $msg } | ConvertTo-Json)

# ✅ 必ず UTF-8 バイト列にしてから送る
$payload = @{ content = $msg } | ConvertTo-Json -Compress
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
Invoke-RestMethod -Uri $wh -Method Post -ContentType 'application/json; charset=utf-8' -Body $bytes
```

**気付き方**: 同じ内容を送る Node 実装(`fleet-poller.mjs`)経由の Mac 2台だけ正常で、**.ps1 経由の Windows 8台が全滅**した。
「一部の環境だけ化ける」時は、ファイルの保存エンコーディングではなく**送信経路の実装差**を見る。
`ð¨`（🚨 が UTF-8→Latin-1 で崩れた形）のような別パターンの化けは、また別の層（読み側の解釈）を疑う。

**How to apply**: Discord/Slack/任意の Webhook へ日本語を POST する .ps1 を書く・直す時は、必ず
`[System.Text.Encoding]::UTF8.GetBytes()` + `charset=utf-8` にする。リポジトリ内に正しい先例があれば
それに揃える（orgiast-claude-rules では `tools/audit.ps1` が正、`tools/fleet-poller.ps1` が誤だった）。
**送ったら必ず読み戻して実物を見る**まで完了と言わない（[[feedback_delivery_verify_real_render]]）。

## 日本語クエリで API を検証する時は Git Bash の curl を信用しない（2026-08-19 実測）

Git Bash(Bash tool) から `curl -G --data-urlencode "q=<日本語>"` を叩くと、コンソールが CP932 のため**日本語が非UTF-8で送られ、サーバーが正しくても 0 件が返る**。これを鵜呑みにして「相手のAPIが壊れている」と3件バグ報告しかけた（2件は誤り）。**日本語を含む API 検証は Node の `URLSearchParams`（自動でUTF-8%エンコード）か、%エンコード済みの文字列を自分で書いて叩く**。結果が「0件」「該当なし」の時は、結論を出す前に**同じクエリを別経路（Node）で1回再現する**。ASCII だけのクエリは通るので、日本語だけ落ちるのに気付きにくい。

**関連:** [[feedback_powershell_hook_stdin_utf8]] (hook stdin の方は別の UTF-8 問題)、[[project_display_monitor]] (実例)、[[feedback_user_handoff_step_detail]] (手渡し5要素)、[[feedback_credential_injection_classifier_block]] (Bash tool で通らない処理を PowerShell tool で通した実例)

## .cmd / .bat に日本語を書くと「ダブルクリックしても何も起こらない」(2026-08-20 実測)

kim に「ダブルクリックするだけ」の起動用ファイルを渡す時、**`.cmd` の中身とファイル名は ASCII のみにする**。

- cmd.exe はバッチを **OEM コードページ**(日本語 Windows は **932 = Shift-JIS**)で読む。
  Write tool の既定は UTF-8(BOM無し)なので、`.cmd` に書いた日本語が化ける。
- 特に致命的なのは**日本語ファイル名を `.cmd` の中で参照した時**。
  `powershell.exe -File "%~dp0<日本語>.ps1"` のパスが壊れて PowerShell が起動直後に失敗し、
  黒い画面が一瞬で閉じる = **user には「何も起こらない」としか見えない**（エラーも読めない）。
- 切り分けの決め手: `cmd.exe /c "if exist "<日本語パス>" (echo FOUND) else (echo NOT-FOUND)"`。
  ファイルが実在するのに **NOT-FOUND** ならこれが原因（実測でそうなった）。
- 正しい形: **ファイル名も `.cmd` の中身も ASCII**（例 `fix-pagefile.cmd` → `fix-pagefile.ps1`）。
  日本語メッセージは `.ps1` 側だけに書き、その `.ps1` は **BOM 付き UTF-8** で保存する（上記の罠と同じ理由）。
  `.ps1` 側に `[Console]::OutputEncoding = [Text.Encoding]::UTF8` も入れておく。
- **`.ps1` をダブルクリックしても実行されない**（既定の関連付けは「メモ帳で開く」）。
  「ダブルクリックで」と案内するなら必ず `.cmd` を用意する。
- 検証は**ダブルクリックと同じ経路**(`cmd.exe /c "…​.cmd"`)で実走して、日本語が化けず exit 0 になるまで確認する。
  読み取り専用の `-Check` スイッチを付けておくと、UAC を出さずにこの検証ができる。
- 併せて: user 手作業を減らすなら、ファイルを探させずに `Start-Process -Verb RunAs` で
  **こちらから UAC を出す**方が速い（クリック1回で済む）。

## PowerShell のエスケープはバックスラッシュではない — `\"` が配布インストーラを全PCで殺した（2026-08-28 実害）

`install-orgiast.ps1` に **JS/bash の癖で `\"` を書いた**行が入り、**全メンバーPCでインストーラが起動直後にパースエラーで死んだ**。

```powershell
# ❌ PowerShell の "..." 内で \ はただの文字。続く " で文字列がそこで終わり、
#    残りがコードとして解釈されて 14個のパースエラーになる
if ($line -match "^export\s+...['\"]?([^'`"`r`n]+?)['`"]?$") {

# ✅ 引用符を含む正規表現は単引用符文字列で書く（内部の ' は '' で重ねる）
if ($line -match '^export\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*[''"]?([^''"\r\n]+?)[''"]?$') {
```

エスケープは**バッククォート**(`` `" ``)。`\` は文字列終端を防がない。正規表現の `\r\n` は
「正規表現のエスケープ」なので単引用符文字列の中にそのまま書けて、PowerShell 側の
バッククォート地獄を丸ごと回避できる。**引用符を含む正規表現は常に単引用符文字列**が定石。

### なぜ CI をすり抜けたか（本質はこっち）

CI は `.mjs` を `node --check` していたが、**`.ps1` は一度も構文チェックしていなかった**。
JS のテストが全部緑のまま、**構文エラーのインストーラが raw URL から全PCへ配られた**。
検出したのは CI ではなく、kim がリモートPCで実機テストした時。

**恒久対策**（`tools/pscheck.ps1` + `test.yml` の Windows ジョブ / PR #96）:
- 全 `.ps1` をパースし、日本語を含むファイルの BOM を検査して exit 1 で落とす
- **`shell: powershell` で Windows PowerShell 5.1 を明示する**のが要点。
  GitHub `windows-latest` の既定シェルは **pwsh(PS7)** で、**PS7 は BOM なし UTF-8 を正しく読む**ため、
  PS7 で検査すると上記 BOM の罠を**検出できない**。メンバーPCの実体は 5.1 なので 5.1 で検査する。
  （実際 `audit.ps1` が BOM 落ちで壊れていたのを、この指定があったから拾えた）

**How to apply:**
- 「その言語のリンタが CI に無い」= その言語のファイルは**無検査で配布されている**。
  リポジトリに複数言語が同居している時、緑のテストは**チェックしている言語についてしか何も言っていない**。
- 配布物を直したら、**メンバーが実際に踏むその URL を curl して実物をパースする**まで「配布可」と言わない
  （[[feedback_distributed_script_cache_and_versioning]]）。
- 検査器を書いたら**故障注入で落ちるまで確認する**（壊れたエスケープ / BOM 欠落 / 正常ファイルの3種を実測）。
  沈黙して緑になる検査器は無いのと同じ（[[feedback_test_upgrade_path_not_just_fresh_install]]）。
- CI に足したステップは、**ログでそのステップが実際に走ったか**を見る。前ステップ失敗時の
  silent skip を防ぐため `if: !cancelled()` を付ける（[[feedback_gha_step_silent_skip_on_prior_failure]]）。

## 5つ目の罠: wscript hidden起動は `[Console]::OutputEncoding` がOEMコードページに落ち、子プロセスのUTF-8出力が化ける（2026-09-02 実測）

`.ps1` ファイル自体はBOM付きUTF-8で正しくても、**実行時に別の場所で文字化けする**経路がある。
`run-hidden.vbs`（`wscript.exe` 経由でコンソールを一切割り当てないhidden起動）から呼ばれた `.ps1` は、
コンソール未割り当てのため PowerShell 5.1 の `[Console]::OutputEncoding` が**システムのOEMコードページ**
（日本語Windowsは932=Shift-JIS）にフォールバックする。この状態で `@(& node script.mjs)` のように
UTF-8で日本語を出す子プロセスの stdout を捕捉すると、CP932として誤デコードされ文字化けする
（`ok:0件処理` → `ok:0件処琁E`）。以降その文字列に対する正規表現マッチは**常に不一致**になる。

実例（`tools/nightly-batch.ps1` の `line-digest` ステップ、PR #207）: `line-digest.mjs` は正常終了して
`ok:N件処理` を出しているのに、捕捉側の正規表現が化けた文字列と一致せず **3晩連続 `error:状態不明`**
と誤報し続けた（[[feedback_exit_zero_hides_nightly_batch_failure]] [[feedback_unknown_is_not_absent]] と同型:
「成功」を「原因不明の失敗」に誤変換する）。

**気付き方**: 手元のインタラクティブ端末（Windows Terminal 等）では `chcp` が既に65001になっていて
再現しないことが多い。**実際の起動経路そのもの**（`wscript.exe //nologo run-hidden.vbs powershell.exe
-File <script>`）で再現しないと見えない。`reg query HKLM\SYSTEM\CurrentControlSet\Control\Nls\CodePage`
の `ACP`/`OEMCP` がそのマシンの真のフォールバック先。

**How to apply:**
- 子プロセスのUTF-8日本語出力を `.ps1` 側で捕捉・正規表現マッチする設計は、hidden/非対話起動が
  絡む限り常にこの罠を踏む。`cost-loop.ps1` / `fleet-poller.ps1` が既にやっているように、
  **スクリプト先頭で `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)` を必ず設定する**。
- 可能なら「子プロセスのstdout文字列を正規表現で判定する」設計自体を避け、`batch-run.mjs` の
  ステータス判定（PowerShell側でファイルの行数差分を数える等）のように**エンコーディングに依存しない
  判定**に寄せる方が根本的に頑丈。
- 修正の検証は `wscript.exe //nologo run-hidden.vbs <exe> <args...>` を直接叩いて実際の起動経路を
  再現すること。`node --test` のグリーンだけでは検知できない（.ps1側の問題のため）。

## 索引の要約
- **.cmdはASCII必須**(CP932で化け無反応/.ps1は関連付け要確認)
- **wscript hidden起動は`[Console]::OutputEncoding`がOEMコードページに落ちる**(子プロセスUTF-8出力の捕捉・正規表現判定が常に不一致になる/スクリプト先頭でUTF8明示が必須)
