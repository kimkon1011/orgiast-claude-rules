---
name: project-aujust-estimate-sheet-clone-traps
description: aujust の見積シートを複製して新案件の見積を作るときの罠（分割請求行で案件名に_前金が付く・G17予算項目で行が隠れる・booth app Phase1 は共有設定を変える）
metadata:
  node_type: memory
  type: project
  originSessionId: 5f50e7ff-1a06-46ef-869a-fb85a1f889bf
  modified: 2026-10-15T09:13:11.418Z
---

見積シート（「管理画面（正式）※シート名変更禁止」）を前回シートから複製して新しい案件の見積を作るときの罠。2026-10-13 に3社の見積代行で実測。

- **分割請求の外し方**: 前回が前金・残金に分かれていると、H2 は直書き、3行目は残金の数式になっている。
  - H2 を `=SUM($L$16:$L$1021)+SUM($L$1037:$L$1066)` にし、D3:E3 を空にするだけでは足りない。H3 が "" になり、C2 の案件名に「_前金」が付く（C2 は `if(H3=0, …)` で判定している）。
  - **H3 に 0 を直書きする**と直る。A3 に前回のコード（例 261125PEL）が直書きで残るので、それも消す。
- **G17「予算項目」**（アプローチリスト/確定/失注/Aヨミ/納品完了）は「アプローチリスト」以外にするとその行が非表示になる。案件一覧に載っていない新しいシートでは触らない。ヨミは deals.forecast_yomi と案件一覧の B列で管理する。
- **ブース制作アプリの Phase1_Estimate_generate は使えない場合がある**。処理の中で CaseSharing_ensureEditor が見積シートと案件フォルダを DOMAIN_WITH_LINK(EDIT) に変え、フォルダ・実施計画書の新規作成や Claude API での明細生成もする。「共有を変えない」条件のときは、複製＋明細書き換え（L列は `=if(F="","",PRODUCT(F,H,J)*E)`、M/R/S の ARRAYFORMULA 列は触らない）で作る。
- 単価の正本は Drive「制作物価格表テンプレート」（18Z6KHgEKNq1Okqx-fvoFmTgMVIBcmmMajhExk7csBWI）。Reブース初回価格表・基礎コマプラン・備品レンタルのタブを使う。
- 案件一覧に同じ見積 URL が複数行あるときは、sync-deal-routes が先頭行の B列を使う。

関連: [[project_aujust_estimate_amount_source]] [[project_aujust_yomi_forecast]]
