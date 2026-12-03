---
name: feedback-orgiast-bound-scripts-clasp
description: オージャスト既存 bound script（見積/実施計画作成等）も clasp で Claude 側管理。Downloads/orgiast-bound-scripts/ にローカル保管
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f4748d69-fba3-4ec3-8b97-c9c513a5987f
---

# オージャスト既存 bound script は clasp で Claude 側管理

**ルール**: 既存運用中のオージャスト bound script（見積/実施計画作成/ストックテンプレ等）も clasp clone 済み、`c:\Users\uers\Downloads\orgiast-bound-scripts/` 配下で管理する。Claude が修正・追加機能 push 可能。

**Why**: 2026-05-26 にブース制作アプリから legacy MakeZissiSS / CopyMitumoriSS を起動したいが、両関数は ui.alert 等で UI 前提のため scripts.run 不可。ユーザー要望「今後スクリプトは Claude code で修正したり管理できるようにしてほしい」を受け、bound script 自体に headless wrapper を追加する方針で進める。

**How to apply**:
- bound script clone 先: `c:\Users\uers\Downloads\orgiast-bound-scripts/`
  - `zissi/` — Script ID `14rDBGxVmN6V3KKpzI8JiLoQNPpdRITp4OTa-asro49mZ6iN4wbonFBvW`。**実際の bound 先**は `1ko_pkAWs-KqYkLjlO-tLbpr471G7GzLs9gH4b2Dv05s`（テンプレのコピー＝stockプール instance, 2026-05-25 kim作成）
  - `stock/` — Script ID `1vUBTHWCrxEGnhj8qxKKuz0m5JVoBqW5atGnmh9fFmsZMxaMvSGK93Ca1`。**実際の bound 先はマスター見積テンプレ本体** `1K1fntQFEhIu9XBKAD0Zwedn8HZv_D6yLM0iTccFY9Tg`（御見積書 テンプレート、owner nishi）。つまり stock/ こそが本家テンプレ。新規コピーはここから継承される
  - bound 先確認法: Apps Script API `GET https://script.googleapis.com/v1/projects/{scriptId}` の `parentId`（~/.clasprc.json の refresh_token で access_token 取得、scope は script のみ＝Sheets APIは403）
  - 両者は **コード同一**、manifest だけ若干差。修正時は両方に push（本家テンプレ=stock と コピー=zissi の同期維持）
- 既存関数を**書き換える時は最小限**。新規 headless wrapper は追加する側でリスク低い
- `MyFunctions` library に依存（libraryId `1Gn8sAxDCqmKxu_B_RjTuJxQ4yM5B-zSl87vX2oSnNq9Xxsm6vae-smav` v29）。advanced service: Drive v2
- 主要関数定義 (`コード.js`):
  - `MakeZissiSS()` (line 407) — 実施計画書 + 提出フォーマット作成。ui.alert 確認あり
  - `CopyMitumoriSS()` (line ~1084) — プロジェクトフォルダ作成 + 見積コピー
  - `CopyMitumoriSS_Stock()` (line ~1170) — ストックプール補充
  - 案件一覧 master URL は global var `案件マスタURL[DEV]` 経由
  - `RegisterKoKyakuListSS()` (line ~152) — 解説シートの【登録】ボタン本体。顧客DB `1F5xJGm…`(client シート)へ B,C列+E〜R列の16項目を登録。2026-06-29 に重複防止を追加: 16項目が完全一致する既存行があれば登録スキップ／メール一致は上書き更新。列D(コード重複チェック)は登録対象外。`ここに追加/この行は消さないでください。` はセンチネル行
  - `dedupeCustomerDB(opts)` / `applyDedupeCustomerDB()` / `analyzeCustomerDBDup()` (line ~250〜) — 2026-06-29 追加の顧客DB重複統合。実行前に自動でDB複製バックアップ→残行(充填最多)へ空欄を他重複行の非空値で補完→冗長行を下から削除。dryRun既定true。clasp run不可(API executable未デプロイ/Workspace制限)のためエディタ▶実行 or command-queue経由
- 主要グローバル定数 (line 1-40):
  - `実施計画URL[0]` = `1gtViI90jp32cnd93x-_x0USBVq6Ym72ZQyeUha6vIgI`
  - `ご提出フォーマットURL[0]` = `1eVsrADlRFwxyoHzlgwqXUqDx3jwwrgNaHP-k5hi_h2U`
  - `プロジェクトフォルダコピー用FOLDER_V2[]` — カテゴリ別プロジェクトフォルダテンプレ
  - `アプローチリストFOLDER[]` — プロジェクトフォルダ配置先

**Related**:
- [[project-booth-production-app]] — ブース制作アプリの Phase1_Estimate から呼び出す
- [[feedback-gas-clasp-unified]] — clasp 統一ルール（既存全 bound script もこの方式へ）
- [[feedback-gas-claude-execution]] — clasp run で Claude 側完結（headless wrapper があれば scripts.run 経由で起動可能）
