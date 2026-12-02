---
name: reference-chrome-profiles-and-link-routing
description: kim の PC の Chrome プロファイルとアカウント対応表。リンクは last_used プロファイルで開くため GitHub 等が 404 になる。kim 固定にする .reg をデスクトップに用意済み
metadata: 
  node_type: memory
  type: reference
  originSessionId: 78507331-bc33-4344-94d9-db8a1053de48
  modified: 2026-08-31T02:59:58.550Z
---

## プロファイル対応（`User Data/Local State` の `profile.info_cache` 実測 / 2026-08-31）

| プロファイル | アカウント | 表示名 |
|---|---|---|
| **Default** | **kim@orgiast.jp** | 金功勇 |
| Profile 2 | kimkongyong@gmail.com | 金功勇 |
| Profile 3 | cr@orgiast.jp | ドキュメントアップロード |
| Profile 10 | kaneko.sa@orgiast.jp | 西さくら |
| Profile 11 | atsuoast3@gmail.com | 野村篤男 |
| Profile 13 | seisaku-team@orgiast.jp | 制作チーム |
| Profile 14 | genbateam.toho@gmail.com | 東邦現場 |
| Profile 15 | keiri.orgiast@gmail.com | オージャスト経理 |

## 症状

Chrome は**最後に使ったプロファイル**でリンクを開く。seisaku-team 等をさわった直後に
GitHub のプライベートリポの PR リンクを押すと、そのアカウントで開いて **404** になる。
GitHub には Google の `authuser` に相当するアカウント指定パラメータが無いので、
URL 側では回避できない（[[feedback_workspace_url_authuser]] とは別の問題）。

## 対策（デスクトップに配置済み）

`C:\Users\uers\Desktop\リンクをkimで開く設定\` に `1_適用.reg` / `2_元に戻す.reg` / README。
中身は Chrome のリンク起動コマンドに `--profile-directory=Default` を足すだけ:

    HKEY_CURRENT_USER\Software\Classes\ChromeHTML\shell\open\command
    "C:\Program Files\Google\Chrome\Application\chrome.exe" --profile-directory=Default --single-argument %1

- HKCU 側に作るので**管理者権限不要**、Chrome の更新（HKLM を書き換える）でも消えない
- 適用前は HKCU に `ChromeHTML` が無く HKLM の既定を使っていた。undo はキーごと削除で確実に戻る
- **レジストリ書き込みは auto モードの classifier に止められる**ので、Claude が直接書くのではなく
  .reg を置いてダブルクリックしてもらう形にした

## Claude 側から特定プロファイルで開くとき

    & 'C:\Program Files\Google\Chrome\Application\chrome.exe' --profile-directory=Default '<URL>'

実測で動作確認済み。検証は `Local State` の `last_used` では**できない**（書き込みが遅延する）。
`User Data/<プロファイル>/Sessions/Tabs_*` の更新時刻を見るのが確実。
