---
name: project-secretary-trip-booking-pending
description: 2026-10-12 kim依頼「秘書アプリに出張交通手配（Growiマニュアル実行・Discordで日時確認・予約・カレンダー登録）」。週次リミット回復（2026-10-15 00:00 JST）後の夜間に着手。HANDOFF は secretary-pc/docs/handoff/trip-booking.md
metadata:
  node_type: memory
  type: project
  originSessionId: 5573d1dd-f62b-4883-a91d-831c52160731
  modified: 2026-10-22T14:46:03.073Z
---

2026-10-12 kim 依頼。**週次リミットのリセット（2026-10-14T15:00Z = 10/15 00:00 JST、`claude-plan-usage.mjs` 実測）後の夜間に着手**（kim 指示）。

- 依頼: 秘書アプリ（`C:\Users\uers\Downloads\secretary-pc`）に出張交通手配機能。Growi「出張交通手配」(ID 626d6a3ba6214d036d8793ff) のマニュアルを実行し、Discord で kim に連絡→kim が実際の日時を返信→交通手配→カレンダー登録。
- 仕様票（HANDOFF、Codex へファイル渡し）: `C:\Users\uers\Downloads\secretary-pc\docs\handoff\trip-booking.md`。マニュアル要約・優先順位（ANAとく旅→WILLER リボーン→UA マイル→ANA マイル→高速バスネット）・HUMAN_GATE（決済承認／SMS・セキュリティコード／DWD calendar 書き込みスコープ追加）・DONE_CRITERIA 7 行表を記載済み。
- マニュアル正本: Drive Doc「社内マニュアル_NotebookLM連携_Part04」fileId `1bhH1kOVmwGvH03HaMFeuAeOELxUDsjDuPfUF7rZoiSQ`（さんふらわあ=Part11、新幹線ノルネット=Part10）。Doc に予約サイトの ID/PW が書かれているので転記しない。
- 未確定: 予約サイト操作を Playwright か Grok Bot レーンのどちらで行うか（API 無し）。keyserve に予約サイト認証情報があるか未確認。

**2026-10-22 追記:** 10/15 夜に未実行。原因は autopilot-tick の handoff が next-session.md を全文上書きし、残TODO 5 番が消えたこと（夜間 run・launcher.log・archive/next-session-202610.md に痕跡なし、Discord claude-code channel にもテスト投稿なし）。再登録: next-session.md 残TODO 2 番＋タスク台帳 taskId=secretary-trip-booking-v1（row 40）。夜間起票は next-session.md だけに頼らず台帳にも入れる。

**Why:** kim の秘書業務（出張手配）を Claude が代行する。リミット逼迫中のため着手を夜間へ回した。
**How to apply:** 夜間に着手するときは HANDOFF を読み、Codex へ `node tools/codex-do.mjs --prompt-file <HANDOFF> --cwd C:\Users\uers\Downloads\secretary-pc` で渡す。完了したらこのファイルを消し [[project_secretary_app]] に v1.x として追記。
