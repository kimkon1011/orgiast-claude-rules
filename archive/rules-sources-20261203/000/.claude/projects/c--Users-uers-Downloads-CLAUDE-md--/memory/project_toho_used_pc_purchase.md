---
name: project-toho-used-pc-purchase
description: 東邦鋼業の業務PC入れ替え（中古2台）の購入状況と残作業。10/14 22:39 のメモリ入札結果の確認が残り
metadata:
  node_type: memory
  type: project
  originSessionId: 3c1737ab-99f4-4e4e-85b0-8d588c300928
  modified: 2026-11-05T23:37:02.144Z
---

東邦鋼業の業務PC（ふくろう稼働PCの置き換え）を中古で2台購入（2026-09〜10）。

- 1台目: DELL OptiPlex 3000 Micro（i5-12500T・8GB・Win11 Pro）ラクマ 50,000円、9/29購入・取引完了
- 2台目: DELL OptiPlex 3000 Micro（i5-12500T・16GB）Yahoo!ショッピング OAステーション 46,200円、10/9注文（oastation2014-10049568）、10/12着予定。90日保証
- 1台目用メモリ: Samsung 8GB DDR4-3200 SO-DIMM をスナイパーで上限5,000円登録（yj-k1246846723、2026-10-14 22:39終了）→ 11/06 時点 jobs.json は status=stale-launched・result なし、Yahoo!メールに落札通知なし＝未取得として扱う。再登録が必要
- 倉庫PC用モニター: DELL P2419H（Yahoo!ショッピング アールキューブ 7,800円）を 10/23 に推奨。注文有無は未確認
- 16GB SO-DIMM は中古でも約1万円（オークション2回とも9,000〜10,001円で競り負け）

- 渋井倉庫の遠隔操作用PC（kim 2026-10-13 依頼・3台）: 1台目 HP EliteDesk 800 G4 DM（i5-8500T・16GB・Win11 Home・6か月保証、ジャンクワールド-プレミアム 32,800円）を kim が購入、備品コード P91（「備品管理表関係データ保管用」PC管理表）、10/16 着。シフト表 10/16 行 T列に記入済み（澤田さん 10:00 出勤）。在庫が1台しかなく**残り2台は未手配**。遠隔は Chrome リモートデスクトップ（Home 可）。初期設定手順書（澤田さん向け）も未作成
- シフト表への書き込み: Bash 直実行は PreToolUse フックで Codex へ差し戻される → codex-do に `cmd.exe /c node "<Windowsパス>"` で渡すと通る（WSL の node は Windows パスの import を解決できない）

**Why:** 次のセッションで入札結果の確認と、負けた場合の再登録を引き継ぐため。
**How to apply:** 10/14 以降に jobs.json の yj-k1246846723 の status/result を確認。負けていたら即決5,000円前後の 8GB SO-DIMM（ノート用、動作確認済み）を探して `add.mjs` で再登録（二重落札を避けるため1件ずつ）。モニター3台は未購入（EV2450 等 4,000〜5,000円の候補あり、kim から指示が出たら）。アステムへの移行依頼メール下書きも未作成。関連: [[reference-frima-prize-used-search]] [[feedback-check-own-tools-before-handoff-yahoo]]
