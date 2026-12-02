---
name: project-orgiast-staff-departures-202608
description: 2026年8月の退職者情報（竹市/大坂/岩本/氏家）。aujust・master両方とも百瀬かなうへの再割当完了済み(2026-08-19時点)
metadata: 
  node_type: memory
  type: project
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
  modified: 2026-08-20T09:33:53.371Z
---

**2026-08-11 kim報告**: 竹市・大坂・岩本の3名は退職済み。氏家は退職希望を受理（退職手続き進行中）。

**2026-08-12 調査結果（[[project-aujust-sales-automation]]）**: 週次分析BOTのDiscord報告に退職者名が出ていた根本原因は、`staff_members`マスタが退職処理未反映だったことに加え、実際の`deals.sales_owner`（案件の担当者フィールド）に本人名が入った未クローズ案件が多数残っていたこと。

- **確定した本人**: 竹市匠吾(アシスタント)・岩本里音(アシスタント)・氏家香夏(社員)・大坂優輝(アシスタント)。同じ「竹市」「岩本」を含む名前の他の`staff_members`行（岩本遥香/岩本玖瑠実/岩本拓洋/岩本多美子/岩本真美/岩本　弘子/竹市彩乃 等）は別人（現役）で、いずれも今回のdeals突合には出現しなかった＝無関係と確認済み。
- **staff_members側**: 上記4名は`is_active=false`に更新済み（2026-08-12実施、`scripts/deactivate-departed-staff.ts`）。新規案件の担当者プルダウンには出なくなる。
- **2026-08-16 完了済み**: kimが付け替え先を「百瀬」と指示 → 百瀬かなう(社員、稼働中)を確認の上、`scripts/reassign-departed-deals-to-momose.ts`で`deals.sales_owner`が岩本里音/竹市匠吾/竹市/氏家香夏の未クローズ案件(合計221件、"-"1件・"氏家　香夏"表記1件は対象外)を百瀬かなうへ一括付け替え。read-back確認済み(4名とも残存0件)。**aujust側のowner付け替えはこれで完了**。
  - 残存注意点: `deals.sales_owner_sub`(サブ担当者欄)には竹市匠吾の名前が十数件残っている(主担当ではないため今回のスコープ外、未対応)。

**How to apply**: 次にこの4名の名前が報告物に出てきたら、①aujust(sales_owner)は完了済み ②master「正式：reブースタスク進捗管理表」も2026-08-19に別セッションで百瀬かなうへ統一済み(20ブロック、下記) ③sales_owner_subの残存分は未対応、の3点を踏まえて確認する。

**2026-08-19 実施(別セッション)**: master「正式：reブースタスク進捗管理表」task シート8行目(担当制作プロデューサー)の退職者担当 **20ブロックを kim 指示で `百瀬かなう` へ一括置換**（岩本里音14/大坂優輝3/氏家香夏2/竹市系2）。独立 read-back で退職者名0件を確認、制作D(隣列)は不変。手段はブース制作アプリGASの `_admin_replaceMasterProducers`（[[project-booth-production-app]]）。**この時点でaujust側は既に完了していたため、現時点でmasterとaujustは両方とも百瀬かなうに揃っている**(このメモの前半に記載の2026-08-16作業が反映されていなかったための行き違い、今回訂正)。

## 索引の要約
- 再割当完了、sales_owner_sub未対応
