---
count: 2
name: feedback-booth-proposal-height-3m6-and-bright
description: ブース提案は3案とも高さ3.6m（会場上限）＋照明を必ず入れる。高さと明るさはオージャストの提案の柱（管理者 2026-10-27）
metadata:
  node_type: memory
  type: feedback
  originSessionId: c5f7f2c1-9928-486f-be9a-025f6f877e99
  modified: 2026-10-27T11:03:31.942Z
---

ブースの提案書・パース・見積りは、松竹梅の3案とも「高さは会場の装飾高さの上限（通常3.6m）まで」「照明あり（スポット・LED UP・光るロゴボックスのどれか）」にする。安い案でもトラス＋上部ロゴサインで高さを出す。見積りには3案ともトラスと高所作業の人件費を入れ、文面に「高さ3.6m」と数字で書く。上限は出展規定で確認する（隣の小間との境界の高さ制限も見る）。

**Why:** 2026-10-27、サポリス様の提案書（シンプル2.7m・スタンダードは壁の高さ指定なし・インパクト3.3m）を見て 管理者 が「高さが低い。過去のクライアントの事例だと3.6はありそう。高さと明るさはうちの提案のポイント、必ず外さないようにルール化して」。

**How to apply:**
- パースは `tools/booth-perse-gen.mjs` が全案に高さと明るさの指示を自動で足す（PR #1208、`--max-height` で会場上限を指定・既定3.6）。マージ前の PC では、ブリーフに自分で書く。
- 見積りの差分の実例は、サポリス様の3.6m版：シンプルとスタンダードにトラス90,000と人件費（159,600→239,400）を足した。関連 [[feedback-booth-proposal-chatgpt-perse-3plans]] [[project-sapolis-medical-japan-rebooth]] [[feedback-estimate-needs-president-or-yasue-check]]

## 索引の要約
- 高さと明るさは提案の柱・トラス＋上部サイン・見積に高所作業・PR #1208（管理者 10/27）
