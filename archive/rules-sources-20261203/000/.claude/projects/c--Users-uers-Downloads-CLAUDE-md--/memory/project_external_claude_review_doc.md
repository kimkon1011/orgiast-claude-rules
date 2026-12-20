---
name: project-external-claude-review-doc
description: 社外の Claude Code 導入支援者（川村さん紹介・note ruku_odoriba）に体制レビューを依頼するための Google Doc を 2026-10-14 に作成。共有は未実施
metadata:
  node_type: memory
  type: project
  originSessionId: 3b238f51-8cc2-4826-afc2-724c1d3b8f68
  modified: 2026-10-21T07:53:40.401Z
---

2026-10-14、川村勇気さん（LINE）が紹介した Claude Code 導入支援者（note: ruku_odoriba）に、自社の Claude Code 体制を評価してもらうため外部向け資料を作成した。

- Doc: 「オージャスト Claude Code 活用体制（外部レビュー用）2026-10」 ID 1dBaTLOCgKfBCTi39AR7THdn12U-KGWnOpGDPQr_3sEM（所有 kim@orgiast.jp、非公開）
- 構成: 規模/役割分担/配布/hook/無人運転/PC間連携/計測/適用領域/課題の数字/論点6つ。秘密値・個人名・PC名は除外
- 推測で書いた3点（利用者内訳・保守が実質1人・社員の個人差）は kim 未確認

**Why:** 外部の視点で、体制の複雑さ（hook 142件・ルール20万字）や社員の自走化への改善提案をもらうため。
**How to apply:** 相手の Gmail が分かったら、閲覧のみで共有する。更新するときは新規作成せず同じ Doc を編集する。数値はその時点の cost directive で更新する。


**2026-10-25 実測（自動進行の再開）:** Drive permissions API で確認 → 共有先は owner(kim@orgiast.jp) と anyoneWithLink のみ。相手の名指し共有は未実施（10/21以降の全セッションに相手アカウントの記述なし）。anyoneWithLink が **writer（誰でも編集可）** になっていたため **reader に修正**（allowFileDiscovery=false のまま、PATCH 200 → 再取得で reader を確認）。本文は export で 3,739 文字・欠落なしを確認。相手アカウント不要で渡すなら「リンクを知っている人＝閲覧のみ」で送付可。
