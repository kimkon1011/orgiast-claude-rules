---
name: project-kessan-link-importer
description: 東邦鋼業・オージャストの決算書をGmail→Drive→決算推移シート自動取込するGAS。年次cron＋Googleタスク連携
metadata: 
  node_type: memory
  type: project
  originSessionId: 8c4aaaf4-1cdf-4df7-8d86-979482747e72
---

決算書リンク取込GAS（[[feedback-gas-command-queue]] 準拠）。Gmailの決算書PDF→Drive保存→共有リンク→決算推移シートに数値＋リンク書込み。年次チェックで未着なら税理士依頼をGoogleタスク化。

## 主要ID
- GASスクリプト「決算書リンク取込（kim）」: `1_NlCRicJ0Zd_xC58rr9MBpQLv8rSYW0llLLJI6ewGn5M7oMS3JC4tRQ2`（master `1eTpKFyck2T6IHmeSd3PymmVLEks0amRAQyHY8H_XNws` にバインド）。ローカル `Downloads/CLAUDE.md配布/kessan-link-importer/`
- コマンドキューフォルダ: `1grKtdl1DFcrQZLm766rgV079_IzLjav7`（cmd_*.json投入→1分で実行→result_*.txt）
- master `1eTpKF…` = 2社の決算推移シートへのリンク索引＋自動生成タブ「決算書リンク」「_取込ログ」

## シート構造（数値書込み先）
- 東邦鋼業 決算推移: sheet `1tuMA0PEHpt9YrrM2M-ZhhmUJtkFgWV7R6Gc3O1qdt_U` / gid `1990230443`。期=A列(行=ki−35)、期間=B、数値C〜T(売上/商品/加工/スクラップ/家賃/値引/原価/粗利/販管費/営業/経常/当期純/負債O/資産T)、自己資本比率P(数式)、決算書リンク=U列。**3月期** ki=year−1973
- オージャスト 業績推移: sheet `18srWStnsVaLswsQxLjTJb0lYw95LK8WVMCFp-u7rCNY` / gid `929611730`。期=A列(行=ki+2)、決算書URL=H列、数値I〜U(売上/原価/総利益/販管費/営業/経常/当期純/資産P/流動Q/固定R/負債S/純資産T/現金U)、率V〜Y(数式)。**9月期** ki=year−2005

## 決算書フォルダ・送信元
- 東邦: フラット決算書フォルダ `1nbZb6US_SG1FpFTZObpUs5V8Vu_UlUvz`。税理士=杉村会計 岡田 `sugimura-okada@email.plala.or.jp`
- オ: 期別フォルダ（親 `0B4U7jwDkjHb_cXE4empCZENKZDA` 配下に「第N期：…」）。経理=木下 `keiri2@orgiast.jp`（信用調査会社へ毎年12月送付、kim CC）

## 自動化
- `annualKessanCheck`（毎日9:00トリガー）: 6/10=東邦・12/10=オで当年期の決算書有無をGmail検索→無=「税理士から取り寄せ」/有=「Claudeで数字取込」をGoogleタスクリスト**「決算書チェック」**に作成
- COMMANDS(キュー実行可): importAndInspect, writeIntoSourceTables, dumpFigures, writeFigures(company,ki,figs,force), annualKessanCheck, checkCompanyDecit
- 数値検算: dumpFigures現値↔PDF再抽出(サブエージェント)で照合。財務数字は**自動上書きせず差異報告**、上書きはforce=true＋ユーザー承認時のみ

## 秘書PCタスク表示（②・完了）
- 方式: GAS `pushTasksToSecretary`(毎時トリガー) が全Googleタスクを読み、Tailscale Funnel公開URLにPOST → 秘書PC `/api/tasks/ingest`(共有シークレット認証) がローカル `~/.claude/secretary-state/tasks-cache.json` に保存 → `TasksWidget` が `/secretary/api/tasks` で表示。GCP/SA不要。
- **Funnel URL正しい実態**: `https://claude-pc.tailc5d751.ts.net`(443、**:8443ではない**) → localhost:**3939(claude-mobile)** が `/secretary/*` を **3940(secretary-pc)** へプロキシ。ingest URL=`https://claude-pc.tailc5d751.ts.net/secretary/api/tasks/ingest`。[[project-secretary-pc]]メモの:8443は旧値
- 秘密鍵: GAS Script Property `SECRETARY_INGEST_SECRET`(手貼り、Drive非経由)＝secretary-pc `.env.local` の `TASKS_INGEST_SECRET` と一致
- 秘書PCは `next start`(本番)。新ルート反映は `npx next build` → pid kill → 再起動が必要
- 検証済: 4リスト99タスクがダッシュに表示

## 運用上の注意（2026-06-11 追記）
- **決算推移シートの決算書リンクはプレーンURLで統一**（`=HYPERLINK(...)`数式にしない）。既存U列/H列が全てプレーンURLのため。`writeIntoSourceTables`/`writeFigures` はプレーンURL書込みに修正済（東邦U列の52/53期は`delinkTohoKessan`で数式→URLに正規化済）。master「決算書リンク」タブのみHYPERLINK可
- **決算書の「リンクを知っている全員(公開)」共有はClaude側ガードレールで自動化不可**（財務諸表の公開=data exfiltration判定でpush/実行ともブロック）。kim が Drive UI で手動設定する。orgiast Workspace ポリシーは外部リンク共有を許可済(管理コンソールで確認)だが、`DriveApp.setSharing(ANYONE_WITH_LINK)` は `Access denied` を返した（DLP/ラベルの可能性）。社外配布は宛先指定の個別共有が現実的

## 状態（2026-06-11 完了）
- 直近3期 取込・数値検算 済（東51期は当期純利益36,372,185・負債418,310,876にPDF優先で上書、オ18-20現金補完）
- ① 年次トリガー＋Googleタスク 稼働（kim が `setupCommandQueue` 実行で承認済、tasks+external_request+scriptapp）
- ② 秘書PCタスク表示コーナー 稼働（上記）
- 以降の運用は全てキュー(cmd_*.json)で手作業0。新期の数値取込は dumpFigures→照合→writeFigures

## 索引の要約
- 東6/10・オ12/10
