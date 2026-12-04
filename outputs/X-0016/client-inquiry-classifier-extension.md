# X-0016: クライアント問合せ分類モデルの拡張

## 現状

X-0011 信頼度ベース分類器は展示会ブースへの問合せ専用（3次元: リード資格・緊急度・種別）。
データソースも `data/booth-projects.json`（3案件）のみ。

## 課題

オージャストのサービスはブース制作以外にもイベント企画・Web制作・コンサルティング・運営代行など
多岐にわたる。既存の分類器は展示会関連の問合せしか分類できず、それ以外のクライアント問合せが
未分類のまま取りこぼされる。

## 拡張計画

### 1. 分類次元の追加（5次元）

| 次元 | 役割 | 値 |
|------|------|-----|
| service_category | どのサービスの問合せか | booth_construction / event_planning / digital / consulting / operation / other |
| lead_qualified | 案件化する見込みのある問合せか（既存） | boolean |
| urgency | 緊急度（既存） | low / medium / high |
| inquiry_type | 問合せの種類 | estimate / information / collaboration / complaint / followup |
| complexity | 対応難易度見積もり | simple / medium / complex |

### 2. データソースの拡張

`data/client-projects.json` を新設。全サービスラインをカバーする6件以上の案件データを持つ。
- ブース制作（既存3件を流用・拡充）
- イベント企画（2件）
- Web/Digital（2件）
- コンサルティング（1件）
- 運営代行（1件）

### 3. サンプル生成の多様化

`generateSamples()` を拡張し、サービスの種類ごとに異なる問合せテンプレートを用意。
各サービスカテゴリから均等にサンプルを生成する。

### 4. 信頼度評価の次元別重み付け

次元によって許容信頼度を変える（例: lead_qualified は高信頼度必須、
service_categoryはやや低くても許容）。エスカレート判定も次元の重要度で
重み付けした総合信頼度で行う。

### 5. フェーズ分割

Phase 1: 設計・データ作成・テスト（本PR）
Phase 2: 分類器コードの拡張（次元追加）
Phase 3: 実データでの評価と閾値調整
Phase 4: 既存 X-0011 からの移行と旧データ非推奨化

## 評価目標

| 指標 | 目標値 |
|------|--------|
| service_category 精度 | 90%以上 |
| inquiry_type 精度 | 85%以上 |
| complexity 精度 | 80%以上 |
| 全体エスカレート率 | 25%以下 |
| $/1000件 | $1.20以下（既存$0.88の約1.4倍、次元増加を反映） |

## 既存コードとの互換性

- `tools/confidence-classifier.mjs` は後方互換を維持（`--mode` 引数で既存機能はそのまま）
- 新しい拡張機能は `--extended` フラグか `--dimensions` 指定で有効化
- 既存の `data/booth-projects.json` は維持