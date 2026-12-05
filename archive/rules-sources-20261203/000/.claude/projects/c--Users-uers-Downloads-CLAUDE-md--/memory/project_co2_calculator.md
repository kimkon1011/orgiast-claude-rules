---
name: project-co2-calculator
description: ブース制作CO2排出量算出ツール。ISO 14067 + 環境省CFP準拠で大手顧客のScope 3組み込みと公的機関提出の両方対応を目指す
metadata: 
  node_type: memory
  type: project
  originSessionId: e15415c2-f1d3-440f-9619-1cfa49a2a957
---

# ブース制作CO2排出量算出ツール

オージャスト本業（展示ブース制作）のCO2排出量を算定するツール群。1案件単位で算定し、(1) 顧客（大手企業）のScope 3 Cat.1に組み込めるCSV、(2) 公的機関提出可能なPDFレポート、の2系統を出力する。最終的にPR/プレスリリースで対外発信するが、品質優先のため初期はPRより精度に集中。

## Why（経営的位置づけ）
- Reブース（鋼板パネル+アルミトラス、再利用可能）が従来の使い捨て木工ブースに対して桁違いのCO2削減を実現している前提が揃っている。これを定量化することでオージャストの差別化を確固たるものにする。
- 大手顧客が自社のCDP/TCFD/SBTi報告に組み込めるレベルの算定品質が必要。

## How to apply
- 関連シート操作・GAS開発・データ整備依頼が来たら、本メモの決定事項に従う。
- 算定方式の再議論を求められたら、本メモの決定根拠を確認してから判断。

## フェーズ1で確定した算定方式

| 項目 | 決定内容 |
|---|---|
| 準拠規格 | ISO 14067:2018 + 環境省CFPガイドライン併用、Scope 3 Cat.1組み込み用にGHG Protocol Product Standard従属参照 |
| 機能単位 | kg-CO2e/(㎡・日)、補助単位 kg-CO2e/案件 |
| システム境界 | Cradle-to-Grave、再利用品は「原材料CO2 ÷ 想定耐用回数」で1案件分按分。来場者移動は除外（責任分界） |
| 含めるLC段階 | 原材料調達・上流製造・輸送(倉庫⇄会場往復)・施工時電力・会期中電力・廃棄/リサイクル |
| 原単位DB | 環境省「サプライチェーン排出量算定用排出原単位DB」物量ベース優先。金額ベースは封印フラグ付きで隔離。**material_id は IDEA v3 品目コード体系で先回りタグ付け** → 将来IDEA v3 (有償) への差し替え可能設計 |
| 輸送算定 | 環境省「ロジスティクス分野におけるCO2排出量算定方法」トンキロ法 |
| 電力係数 | 「電気事業者別排出係数」を会場所在地ベースで適用 |
| 第三者検証 | 初期はなし（後日 SGS/JQA 等で取得可能性は残す） |
| ベースライン | 自社過去木工案件1件で実証算定。同一顧客の前後ペア（木工→Re）が取れれば最強 |
| 初期対象範囲 | Reブース（SDGsブース）案件のみで v1。全ブース案件対応は v2 以降 |
| 想定耐用 | **アルミトラス・展示台(鋼板)** 20年×30回/年=600回 / **展示パネル本体(ガルバ鋼板)・布類/印刷物全般** 10回(2026-05-26 user指示で細分化) / ロゴボックス/アクリル 10年 / 電子機器 5-10年 / 消耗品 1回。**Why:** 展示パネルは構造材自体は20年もつが表面磁石シートの貼り替え/エッジ磨耗で実用10回。布(LEDUP白布・ターポリン・ラミネート等)は素材劣化で10回。アルミトラスは構造体のみで表面消耗なし → 600回維持 |

## 差し替え可能設計の4ルール（重要）
1. 活動量（kg, kWh, t-km）と排出原単位を物理的に分離。`activity × factor` 単純積に統一
2. material_id は IDEA v3 粒度で最初から付ける（環境省カテゴリへは many-to-one マッピング）
3. 算定結果に factor_source / factor_id / factor_value のスナップショットを焼き付け
4. 金額ベース原単位は data_quality="spend-based" フラグで隔離

## MVP 算定結果（2026-05-26 達成）

サンプル「3小間/3日間/東京ビッグサイト」での比較:

| 指標 | Reブース (RE-002) | 木工ブース (BASELINE-WOOD-3KOMA) |
|---|---|---|
| 合計 kg-CO2e/案件 | 91.68 | 396.72 |
| 機能単位 kg-CO2e/(m²・日) | 1.70 | 7.35 |
| 内訳: 原材料 | 57.41 | 148.75 |
| 内訳: 輸送 | 12.22 | 2.26 |
| 内訳: 廃棄 | 0 | 223.66 |
| 内訳: 電力 | 22.05 | 22.05 |

**削減率 76.9%（約4.3倍少ない）**。木工ブースの最大要因は廃棄CO2(56%)、Reブースは廃棄ゼロ設計でこれを消す。

**生成済みアウトプット** (CO2マスター内のシート):
- `case_result_RE-002` / `case_result_BASELINE-WOOD-3KOMA` 詳細内訳
- `comparison_RE-002_vs_BASELINE-WOOD-3KOMA` 比較表（PR用数字源）
- `case_scope3_csv_RE-002` 顧客 Scope 3 Cat.1 組み込み用 CSV (ISO 14067 + supplier-specific data)
- `case_public_report_RE-002` ISO 14067 / 環境省CFP 公的提出用レポート

**精度・限界**:
- ベースライン BOM は業界推計値（ユーザー過去案件BOM未共有のため）→ 過去案件 BOM 共有で精度上昇
- シルバートラス重量はレントオール広島 代理販社実測（±0.4-0.7kg、メーカー公式重量非公開）
- 第三者検証なし（初期版、SGS/JQA 取得は将来）
- 機能単位 ±15% 程度の不確実性

## 実装リソース（2026-05-25 作成）

- **CO2マスター（新規）**: Sheet `1xoMHeisGh5mZ-Y99ElRYGqo4FsKdxlVJOghyXyRQRI0` https://docs.google.com/spreadsheets/d/1xoMHeisGh5mZ-Y99ElRYGqo4FsKdxlVJOghyXyRQRI0/edit
  - シート構成: `items`（Reブース備品のCO2拡張データ）/ `_README`（メタ情報・カテゴリ既定値）
  - 結合キー: 備品コード（備品マスターと1:1）
- **GASプロジェクト**: ScriptId `1sKAp18FQDMDODXcfLNYj8n71m-WgccdzJ9k4ipMjhRn1oc7rnX88l0NA` https://script.google.com/d/1sKAp18FQDMDODXcfLNYj8n71m-WgccdzJ9k4ipMjhRn1oc7rnX88l0NA/edit
  - bound to CO2マスター
  - ローカル: `c:\Users\uers\Downloads\co2-calculator\`（clasp）
  - 主要関数: `fullSetup()`（bootstrap+seed）/ `bootstrap()` / `scanBihinMasterReBooth()` / `seedItemsFromMaster()` / `listBihinMasterSheets()`

- **コマンドキューフォルダ**: `1eGCjHuvdi6wggit8PF4AVdPl5Pe6Glr0` (claude-co2-calculator-cmds)。`setupCommandQueue` の1分トリガー稼働中、以降のGAS関数実行は cmd_*.json 投入で完結 (手作業ゼロ)
- **GASファイル構成**:
  - `Code.gs` — bootstrap/seed/scan/setItemFields/applyPrintedMaterialWeights/applyLifecycleRules
  - `SlideSpecs.gs` — Slide由来94件マッチング・適用
  - `Factors.gs` — 環境省DB v3.4 原単位 (material 24 + transport 3 + electricity 4)
  - `CalculateCase.gs` — 任意案件CO2算定 (`calculateCase(caseDef)`)
  - `BaselineAndReports.gs` — 木工ブース業界推計算定 + 比較 + Scope3 CSV + 公的レポート
  - `CommandQueue.gs` — Drive 経由ディスパッチャ + ホワイトリスト

## データソース

- **備品マスター**: Sheet `1QCW86DIri6nryqheFKw8Cr6e9Ce0YRV6FvFFW0zqBnc` / gid=935442052（35列、約3000レコード）。重量/材質/電力/耐用回数はほぼ未入力（最大ボトルネック）
- **案件アイテムリスト雛形**: Sheet `1aQZTd4bHc86KjgU66GZdFEeO7DvR4kb5BEXJxpqtfq0` / gid=921772567。結合キー＝備品コード
- **案件カレンダー**: 備品マスター内別タブ
- **マスター機材スライド**: Slides `1GPaySeZy7wyMIIHLQ3cY2yyJv44PwKClgcMSIJGm2go`（Reブース備品の詳細仕様・寸法・材質情報あり）
- 倉庫拠点: 埼玉渋井・埼玉西遊馬・南大阪・大阪事務所 の4拠点（輸送距離計算に必要）

## 主要備品の電力機材（Wattデータ要収集）
BIG LEDUP、モニター・TV天吊り42-75"、PAセット、USBライト、投光器、PC・タブレット

## 関連
- [[user-role]] オージャスト経営者・100億円計画の一環として、本業強化レバーに位置付け
- ベースライン算定は自社過去案件依存のため、案件選定が次のクリティカルパス
