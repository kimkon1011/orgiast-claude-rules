---
name: project-nf-minpaku-occupancy-history
description: NF民泊の稼働率履歴タブ（民泊価格自動化Sheet）とDiscord週次報告の期間制約・DWD書き込みsubject
metadata: 
  node_type: memory
  type: project
  originSessionId: a95a044e-38ea-4fae-92a8-d471c878cb49
  modified: 2026-08-10T04:54:52.174Z
---

NEXTForward民泊の月次稼働率は「新【NF】民泊価格自動化」Sheet（`1YLBuZmKN-GScupQj7LSviMiQIgyQoZtAWLhcKV2-Hdg`）の **「稼働率履歴」タブ**（2026-08-10 新設、sheetId 1980125731）に集約。列= 年月 / メルシ稼働率 / 区分 / 根拠報告日 / TRIANGLE稼働率 / 区分 / 根拠報告日。[[project-nextforward-minpaku]]

**一次ソースの期間制約（再調査しないこと）**
- Discord `#民泊` ch `1382816160411549796` の**最古メッセージが 2025-06-13**（ch作成日）。よって稼働率は**2025年5月分が最古**、2025年1〜4月は Discord に存在しない。
- **TRIANGLE の稼働率は2026年3月分から**。それ以前の週次報告は TRIANGLE が収入/支出/利益のみ（kimが2026-04-19に記載依頼→2026-04-26報告から追加）。
- 報告は週次スナップショット（当月＋先4ヶ月の見込み）。**確定値＝当月終了後に届いた最新報告の値**。
- 既知のノイズ: ①2025年5・6月がともに99.2%/246泊で同値（当時の集計式バグ疑い）②2026-05-03報告の TRIANGLE 最終行ラベルが「2026/3月」だが実体は8月（行ラベル誤記）。パーサは月が巻き戻る行を破棄して対処。

**Why:** Sheetに書く前に「Discordに何年何月から在るか」を毎回grepし直すと高コスト。かつ欠損を勝手に補完すると出所の違う値が混ざる。

**How to apply:** 更新は `aujust-sales-automation/scratch/nf-occ-*.mjs`（parse→write→verify）を再実行。**書き込みSAのimpersonate subjectは `seisaku-team@orgiast.jp`**——このSheetはseisaku-team所有でkimは閲覧権限のみのため `subject=kim@orgiast.jp` だと Sheets API が 403 PERMISSION_DENIED を返す。[[feedback-sa-drive-dwd-pattern]]
