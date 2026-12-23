---
name: project-compromised-password-triage
description: Chrome のパスワードチェックアップで漏洩301件（2026-11-04）。仕分けスクリプト pw-triage.mjs と進め方（Claude が仕分け・削除、重要分だけ kim が変更、保存先は 1Password）
metadata:
  node_type: memory
  type: project
  originSessionId: e7adb535-d0fe-4415-86d4-147f79e8c740
  modified: 2026-11-09T21:54:24.502Z
---

2026-11-04 kim 依頼「漏洩パスワード301件を全部変更して 1Password か Chrome に登録し直して」。

- 一覧は Chrome「チェックアップ→不正使用されたパスワード」（仕事用プロフィール）。多くは `192.168.x.x` などの社内機器の管理画面（初期PW の admin/root が漏洩一覧に載っているだけ）。
- 進め方: kim が Chrome でパスワードを書き出す（Windows の PIN で本人確認。Claude は代われない物理操作）→ `node ~/.claude/night-briefs/pw-triage.mjs` が最新CSVを読み、`~/.claude/night-briefs/pw-triage-out/triage.csv` に host/url/username/分類/使い回し数を書く（パスワード本体は出力しない。ダミーCSVで動作確認済み）→ Claude が削除候補の一覧を出し kim の OK を得てから削除 → 重要分（すぐ変更）だけ kim が2段階認証つきで変更 → 1Password へ取り込み → 書き出したCSVは消す。
- **2026-11-04 kim「Chrome の変更ボタンを押して変更するところを代わりにやって」→ 変更作業も Claude が代行に方針変更**。道具 = `~/.claude/night-briefs/pw-agent/`（SPEC.md、Codex 実装）。CDP で専用プロファイル Chrome を操作し、パスワードは fill-current/fill-new でスクリプトが入力（LLM は値を見ない）。新値は入力前に secrets/new.json へ保存→最後に 1Password 取り込み。kim が要るのは SMS/認証アプリの2段階認証コードだけ（メールのコードは Claude が Gmail で読む）。
- **2026-11-04 kim が Chrome→1Password に全件取り込み済み**（書き出しCSVは無し）。正本 = 1Password 金庫 Employee（1,974件、op vault list で確認）。漏洩判定は HIBP k-匿名 API、現PW入力は fill-current-op、新PW保存は commit-op（SPEC-op.md）。op はデスクトップ連携で通った（2026-11-04 実測）。
- （旧方針）全部を自動で変更しない理由: サイトごとに2段階認証・画像認証が出るうえ、連続して変更するとロックや締め出しのおそれがある。
- **2026-11-09 実測: 裏の非表示プロセスから op を呼ぶと Windows Hello の許可画面が前面に出ず、kim が承認できない**（09:34〜10:01 に20回以上期限切れ）。見えるウィンドウから `Start-Process node.exe <pw-agent>/op-wait-then-triage.mjs 25 -WindowStyle Normal` で起動すると 10:02 に承認が通った。さらに lib.mjs op() が windowsHide:true だと子の op が承認を引き継げず失敗 → windowsHide:false・timeout 180s に修正（テスト18件合格）。「connecting to desktop app timed out」はロック中だけでなく解除中にも断続的に出る。
- **2026-11-10 毎時チェックは停止**（kim の合図が無いと進まず費用だけかかるため）。kim-inbox に ask ki-20261109215253-821a（再開手順入り）。kim の「解除した」を受けたセッションが上の起動コマンドを実行し、triage.csv → 件数報告 → 削除候補OK → 3サイト試行へ進む。
- 保存先は 1Password（[[project-orgiast-security-handbook]] の 11/04「全部一本化」決定）。op CLI は PATH に無いため実体 `%LOCALAPPDATA%\Microsoft\WinGet\Packages\AgileBits.1Password.CLI_Microsoft.Winget.Source_8wekyb3d8bbwe\op.exe`（2.41.1）を使う。
