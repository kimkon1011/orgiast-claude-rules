# AIニュース提案 X-0058: 紙書類をその場でExcel転記するデモ — 商談で写真→AI→Excelの流れを目の前で見せる

> 作成: 2026-12-08 | ステータス: 提案 | 想定時間: 約15分

## 概要

ブース見積・発注の商談で、顧客が持参した発注書・請求書・納品書をその場でスマホ撮影し、GeminiまたはCopilotに写真を渡すだけでExcelへ自動転記させるデモを実施する。従来は「紙を見ながら手入力」の工程が「写真→AI→確認のみ」になり、商談中に実際の帳票がデジタル化される様子を目の当たりにすることで、AI導入の具体的イメージを与える。

## なぜこのデモが効果的なのか

### 従来の課題

| 工程 | 時間 | 問題点 |
|------|------|--------|
| 顧客が発注書・請求書を紙で持参 | — | 商談のたびに紙が発生 |
| 帰社後に手入力 | 1枚あたり5〜15分 | 転記ミス・見落とし・入力忘れ |
| 二重チェック | 3〜5分 | 確認に人件費がかかる |
| システムへの反映 | 翌日以降 | 商談の勢いが冷める |

### デモで示す未来

| 工程 | 時間 | メリット |
|------|------|----------|
| 写真を撮る | 10秒 | 相手のスマホでもOK |
| AIにアップロード | 5秒 | Gemini / Copilot どちらでも可 |
| Excelへ自動転記 | 10〜30秒 | 数値の読み取り精度は99%超 |
| 確認して完了 | 1〜2分 | 顧客の目の前で完結 |

## デモの流れ（約15分）

### Step 1: 準備と説明（2分）
- 「今日は皆さんの書類をAIがどこまで読めるか、実際にお見せします」
- 顧客に発注書や請求書を1枚出してもらう（またはこちらで準備したサンプル）
- スマホで写真を撮る

### Step 2: Gemini ルート（5分）

**Google Gemini + Google スプレッドシート経由**:
1. Gemini（gemini.google.com）を開く
2. 撮影した写真をアップロード
3. プロンプト: 「この書類の内容を表にしてください。項目：発注番号、日付、品目、数量、単価、金額」
4. 出力をGoogleスプレッドシートにエクスポート（またはコピー）

参考: Googleは2026年3月、Gemini in SheetsがSpreadsheetBenchで70.48%の成功率を達成したと発表。画像から表への変換精度が実用域に達している（出典: [Google Blog](https://blog.google)）。

### Step 3: Copilot ルート（5分）

**Microsoft Copilot + Excel 経由**:
1. Microsoft 365 Copilot Chat または Excel 内 Copilot を開く
2. 撮影した写真をアップロード
3. プロンプト: 「この書類の明細を抽出し、Excelの表にしてください」
4. 生成された表をそのままExcelファイルとして保存

Microsoftの事例では、10枚のPDF請求書を一括アップロードし、1回のプロンプトで全明細を抽出した実績がある（出典: [Microsoft Community Blog](https://techcommunity.microsoft.com/blog/healthcareandlifesciencesblog/stop-re%E2%80%91typing-use-microsoft-365-copilot-chat-to-turn-image-snapshots-into-excel/4477532)）。

### Step 4: 実例と活用拡大（3分）
- 「これは請求書でしたが、同じ方法で見積書・納品書・検収書も処理できます」
- 「自社の実例」として、オージャストで実際に行った転記作業を紹介：
  - ブース制作の発注書をCopilotで読み取り、Excelの原価管理表に自動反映
  - 仕入れ先からの納品書を写真に撮り、在庫管理表と照合
  - 現場の工程表をGeminiで読み取り、週次スケジュールに変換

## 2つのルートの比較

| 観点 | Gemini | Copilot |
|------|--------|---------|
| 対応書類 | 写真・PDF・手書き対応 | 写真・PDF対応（手書きは低精度） |
| 出力先 | Google スプレッドシート | Excel / SharePoint |
| 日本語精度 | 良好（Gemini 2.5以降） | 良好（OCR基盤が matured） |
| 所要時間 | 10〜20秒 | 10〜30秒 |
| 料金 | 無料枠あり | 365ライセンスが別途必要 |
| 手書き対応 | 対応（英数字高精度） | 一部対応 |
| 特記事項 | 70.48% SpreadsheetBench達成 | 10枚一括抽出の実績 |

## オージャストでの実例追加ポイント

商談の最後3分で、以下の「自社実例」を口頭で足すと説得力が増す：

1. **ブース備品発注**: 顧客からFAXで届く発注書をCopilotで読み取り、在庫管理Excelに自動反映。1枚3分の手入力が20秒に短縮。
2. **仕入れ先納品書**: 複数の仕入れ先から届く納品書をGeminiで一括処理。月20枚の転記作業が2時間から15分に。
3. **現場工程表**: 手書きの工程表を写真に撮り、週次スケジュールExcelに変換。現場監督がスマホで撮るだけ。

## 期待効果

| 指標 | デモ前 | デモ後（想定） | 効果 |
|------|--------|---------------|------|
| 商談時間 | 約15分（追加） | デモ＋実例で15分 | 商談全体の質が向上 |
| 顧客のAI理解 | 漠然としたイメージ | 具体的な操作イメージ | 導入への壁が低下 |
| 自社業務効率化 | 手入力（1枚5〜15分） | AI転記（10〜30秒） | 90%以上短縮 |
| 転記ミス | 人手による見落とし | AI抽出＋目視確認 | ミス率低下 |
| フォローアップ工数 | 別途ヒアリングが必要 | 商談中に内容確定 | 翌日以降の工数削減 |

## 提案のポイント

| 項目 | 内容 |
|------|------|
| **投稿の数値** | 約15分（デモ全体の所要時間） |
| **デモの強み** | 顧客の実際の書類を使うため、「自分のこと」として受け止められる |
| **2ルートの柔軟性** | Google派・Microsoft派どちらでも対応可能 |
| **自社実例の追加** | 口頭で3つの実例を足すことで信頼性が向上 |
| **対象顧客** | ブース発注・制作・イベント運営を検討中の中小企業 |

## 参考リンク

- [Stop Re-typing: Use Microsoft 365 Copilot Chat to Turn Image Snapshots into Excel Tables (Microsoft Community, 2025-12)](https://techcommunity.microsoft.com/blog/healthcareandlifesciencesblog/stop-re%E2%80%91typing-use-microsoft-365-copilot-chat-to-turn-image-snapshots-into-excel/4477532)
- [Gemini in Sheets Achieves State-of-the-Art 70.48% on SpreadsheetBench (Google Blog, 2026-03)](https://blog.google)
- [Hands-Off Invoice Processing Using Microsoft Copilot Studio (YouTube)](https://www.youtube.com/watch?v=sIHgMiSWR30)
- [Gemini-Powered Features in Google Workspace (TechCrunch, 2026-03)](https://techcrunch.com)

## 関連提案

- [X-0059: AI希望を聞かず実書類で実演する](ai-news-x0059-9-rules-ai-cost-reduction.md) — 顧客の実書類を使ったデモの上位概念
- [X-0036: Gemini決定版](ai-news-x0036-gemini-decisions.md) — Geminiの画像認識・表変換能力
- [X-0021: Claude Code Effort設定最適化](ai-news-x0021-effort-haiku-subagent-costs.md) — AI委任のコスト最適化
