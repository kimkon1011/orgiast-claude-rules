---
name: project-booth-100mm-inset-rule
description: ブース造作は小間実寸から四方100mm内側が社内ルール。依頼文とチェックの両方に組み込み済み
metadata: 
  node_type: memory
  type: project
  originSessionId: 086367f6-c11a-446c-aa7c-60f6f241dc6b
  modified: 2026-10-01T11:59:59.060Z
---

展示会ブースの造作は **小間（コマ）の実寸から四方それぞれ 100mm 内側** に収める（隣接小間・柱・パンチカーペットとの干渉回避）。kim 指示で 2026-09-02 にブース制作アプリへ実装済み。

- 依頼側: `Phase1_DesignerBrief.js` — 依頼文に必ず「四方100mm内側」と算出済みの有効範囲（例 小間 6000×2700 → W5800mm × D2500mm）を書かせる。クリアランス値は `_PHASE1_BOOTH_INSET_MM = 100` の1箇所。W×D が読めない表記（"3小間"/"9㎡"）では文言だけ入る＝**案件一覧のブースサイズ欄が空だと寸法が出ない**。
- 検証側: `Phase_ProofCheck.js`（実行パネル「📝 もらった資料をチェックする (誤字脱字・寸法)」）と `Phase3_NyukoCheck.js` が、上がってきた図面で逃げが取れているかを判定する。**寸法入りの平面図が無いと「判定不能・要確認」になる**（実測: C0035 Trip.com）。そのため依頼文に「平面図は全体寸法をmmで明記して提出」を必須記載として入れた（2026-09-11）。

- **小間サイズの正本は主催資料（2026-10-01 追加）**: 社内/デザイナーが 6m×6m 前提、主催・電気工事会社は 5.4m×6m で事故寸前になった。案件一覧のブースサイズ自体が誤り得る。`Case_collectCaseMaterials` は主催者資料・申込書を**除外する**ので、主催資料と照合したい機能は `CaseManualPdf_find(c, {includeSubmission:true})` で別途読ませる。ProofCheck は観点0「小間サイズの正本突合」で不一致・確認不能を high にする（commit d1874a6、実案件での動作は未確認）。

社内マニュアルの誤字脱字/クオリティチェック項目は ProofCheck が実行時に `ManualLoader_findPages` で読むので、マニュアル更新がそのまま反映される。関連: [[project-booth-case-materials-intake]]
