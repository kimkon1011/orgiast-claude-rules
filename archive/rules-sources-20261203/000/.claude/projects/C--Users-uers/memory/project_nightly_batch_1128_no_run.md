---
name: project_nightly_batch_1128_no_run
description: 夜間バッチ 11/28 不実行の原因確定＝00:00 Windows Update 自動再起動→04:18 まで未ログオン（対話型のみ）。11/29 は正常。再発防止は kim 判断待ち
metadata:
  node_type: memory
  type: project
  originSessionId: 70c66512-963d-493f-9cde-e011e4656438
  modified: 2026-11-28T19:22:27.721Z
---

2026-11-29 04:2x 確定（System イベントログ）: 11/28 00:00:16 MoUsoCoreWorker・00:08:24 TrustedInstaller が再起動要求、00:00:46 ログオフ、起動完了 00:26、Winlogon 7001 ログオンは 04:18:20。タスクは InteractiveToken（対話型のみ）なので 03:00 に起動不能。StartWhenAvailable=true でも「起動失敗」は実行漏れ扱いにならず追いつき実行されない。WU アクティブ時間は 5:00〜23:00（0〜5時の再起動が許可状態）。11/29 03:00:18 は正常起動を schtasks で確認。

**Why:** 再発防止（ログオン時追いつきトリガー／アクティブ時間 23〜17／何もしない）は PC 設定変更なので kim 判断。kim-inbox ki-20261127222122-b942 に統合済み。
**How to apply:** 再調査不要。Git Bash で wevtutil を使うときは `MSYS_NO_PATHCONV=1` を付ける（/q: がパス変換されて exit 87）。無人でも wevtutil・schtasks /query・reg query の読み取りは通った。kim が「はい」なら Codex（12/2 05:27 以降）で追いつき実行の条件を実装。
