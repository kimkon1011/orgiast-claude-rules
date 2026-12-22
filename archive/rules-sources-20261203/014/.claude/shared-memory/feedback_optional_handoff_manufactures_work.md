---
name: feedback-optional-handoff-manufactures-work
description: 手渡しを書く前に (1) Claude に実行可能かを機械的に確認 (2) 目的に必須かを判定 の2段を踏む。任意作業を『次に kim がすること』に載せると user の手間を不必要に製造する違反（2026-09-20 handoff-regret-gate 実測）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: fb3d0c4a-05c6-4f2f-8b60-215b365556d2
  modified: 2026-09-19T18:37:19.984Z
---

# 「Claude にできないこと」と「いま必要なこと」は別判定（2026-09-20）

自動セッションで「GTM を読む場合のみ kim の1アクション（Admin Console で DWD に `tagmanager.readonly` 追加）」と最終報告に書き、`handoff-regret-gate` が発火した。

**Why:**
- 手渡しの妥当性は **2つの独立した問い**の積で決まる。①Claude に実行可能か ②目的に必須か。
  片方しか見ないと、**必須でない作業を user の TODO に載せる**＝[[feedback-minimize-user-work-absolute]] 違反を自分で作る。
- 今回 ①は正しかった（人が必要）: `admin/directory_v1` の discovery を実測すると resources に delegation が無く、**DWD のスコープ一覧を変更する公開 API は存在しない**（`isDelegatedAdmin` は管理者ロールの話で別物）。つまり Admin Console は本当に人にしかできない。
- しかし ②が抜けていた: 当該作業は「GTM を読む予定があれば」の**任意**項目で、GA4 / Search Console は委任済み＝目的は既に達成していた。**やらなくてよい作業を「次に kim がすること」に書いた**。
- 「条件付きなので実害は小さい」は免罪符にならない。締めの3行は user が次に動く台本なので、そこに載った時点で手間が発生する。

**How to apply:**
1. 手渡しを書く前に **①実行可能性を機械的に確認**: vendor の Discovery/API 一覧・公式 CLI の有無を実際に照会する（今回は Discovery を fetch して resource 不在を確認）。ここを飛ばして「たぶん人しかできない」で書かない。
2. 次に **②必須性を判定**: 「これが無いと目的が達成できないか」を自問する。**No なら手渡しリストに載せない**（docs / memory に「必要になったら」として残すだけにする）。
3. ①②どちらも Yes のときだけ、締めの「次に kim がすること」に書く。手順は [[feedback-nontechnical-full-procedure]] に従う。
4. 共有台帳 `tools/handoff-audit-knowledge.json` に「DWD 委任スコープの追加」を *API 不可・任意なら載せない* として記録済み（他PCの自動セッションも読む）。

関連: [[feedback-minimize-user-work-absolute]] [[feedback-never-handoff-doable-work]] [[feedback-prove-necessity-before-asking-user]] [[feedback-handoff-regret-root-cause-every-time]]
