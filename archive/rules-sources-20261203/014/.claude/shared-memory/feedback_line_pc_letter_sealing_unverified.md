---
name: feedback_line_pc_letter_sealing_unverified
description: PC版LINEの「暗号化を解除しています…」は Letter Sealing の本人確認未完了。未確認期間の受信分は後から復号できないのでスマホで読む
metadata:
  type: feedback
---

PC版 LINE でメッセージが「暗号化を解除しています…」のまま止まるのは通信不良でも同期遅延でもなく、
**その PC が Letter Sealing（E2E 暗号化）の本人確認を通しておらず復号鍵を持っていない**ため。画面下部に
「PC版LINEでLetter Sealingを利用するには、本人確認が必要です」＋青文字の `本人確認` が出ていればこれ。
待っても直らない。

**Why:** Letter Sealing の鍵は端末ごと。未確認の PC は鍵を受け取れないので、暗号化されて届いたメッセージ・
ファイルを一生復号できない。2026-09-02 に kim の PC 版 LINE（ラハイナPJ 等の業務トークルーム）で発生。

**2026-09-05 に kim の環境で実測解決済み**。下の手順で「暗号化を解除しています」は消えた。

**How to apply:**
- 直し方(実証済み): ①スマホ 設定 → アカウント → **ログイン許可 を ON**（OFF だと確認画面がそもそも出ない）
  ②PC版 LINE のトーク下部の帯にある青文字 `本人確認` をクリック → PC に **6桁の数字**
  ③その6桁をスマホ LINE 側に入力して承認 ④PC版 LINE を**完全終了して再起動**。
- ④の「タスクトレイから終了」は **kim にクリックさせない**。LINE は同じ PC で動いているので Claude が代行できる:
  `Stop-Process -Name LINE -Force; Start-Sleep -Seconds 3; Start-Process "C:\Users\uers\AppData\Local\LINE\bin\current\LINE.exe"`
  （実行パスは `Get-Process -Name LINE | Select Path` で確認）。**残る手作業は③の6桁承認だけ** —— ここは
  本人同意そのものなので代行しない（§1.1 の🛑上限）。[[feedback_max_automation_minimum_handoff]]
- **本人確認より前に届いた分は復号されないまま残る**。取りこぼしを防ぐには Galaxy の LINE で読む
  （[[user_smartphone]]）。送信ファイルは有効期限があるのでスマホ側で先に保存させる。
- Letter Sealing を OFF にすれば表示は消えるが E2E 暗号化が無効になるので提案しない。
