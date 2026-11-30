# 佐藤さん秘書 × 営業アプリ 双方向同期

## 概要

`tools/satou-secretary-daily.mjs` と `tools/lib/sales-app-sync.mjs` が、佐藤さん案件台帳と営業自動化アプリ（Supabase）の間で双方向の同期計画を生成・実行する。

## ファイル構成

| ファイル | 役割 |
|---------|------|
| `tools/lib/sales-app-read.mjs` | 営業アプリ（Supabase）の読み取り専用クライアント。照合・名寄せ・食い違い検出 |
| `tools/lib/sales-app-sync.mjs` | 同期計画の生成（`generateSyncPlan`）、書き込み（`applySyncPlan`）、取り消し（`undoSync`） |
| `tools/lib/sales-app-read.test.mjs` | 読み取り側のテスト |
| `tools/lib/sales-app-sync.test.mjs` | 同期側のテスト |
| `tools/satou-secretary-daily.mjs` | 日次バッチ。営業アプリ読み取り → 同期計画 → 台帳更新 → 日報生成・送信 |

## 同期の流れ

```
台帳案件一覧 ──→ reconcileSalesAppWithLedger ──→ generateSyncPlan ──→ applySyncPlan
                     ↓                                ↓
                 食い違い・未登録・未掲載           toApp / toLedger / conflicts
```

1. **reconcileSalesAppWithLedger**: 台帳案件とアプリの deal を照合（案件コード・会社名・リンク etc.）
2. **generateSyncPlan**: 照合結果から同期計画を生成（dry-run 既定）
3. **applySyncPlan**: 実際に Supabase へ POST/PATCH（`--apply-sync` フラグで明示）

## 安全機構

### 二重登録防止（第2段）

`generateSyncPlan` で toApp（台帳→アプリ追加）の対象を判定する際、次の3条件いずれかに該当すれば追加しない：

- **(a)** 同じ baseDealCode の deal がアプリに既にある
- **(b)** 正規化会社名が一致する customer に、`archived_at` が空（有効）の deal が1件以上ある
- **(c)** reconcile 行の照合結果（`matchMethod`）が「一致なし」以外（何かの deal に照合済み）

特に **(b)** は、`deal_code` が空で登録された既存 deal（例：TOKIUM・医療法人阡周会）による二重登録を防ぐ。

除外された案件は計画の `skipped` 配列に理由（`["a"]` / `["b"]` / `["c"]`）とともに記録される。

### product_type 必須チェック

- 各 deal には必ず `product_type` を設定する
- `resolveProductType()` が顧客ごとの最頻値 → 佐藤担当全体の最頻値 → デフォルト"イベント" の順で解決
- 生成時点で値が決まらない場合は POST を実行せず、errors に記録する

### undoSync の種類別処理

undo ファイルの各行の `action` フィールドに応じて処理を変える：

| action | 処理 |
|--------|------|
| `"insert"` | deal → `archived_at` 設定（論理削除）、customer → `status: churned` |
| `"patch"` | `before` の `status` / `progress` を PATCH で書き戻し |
| 無し・不明 | errors に記録してスキップ |

## 使い方

```bash
# dry-run（既定。計画を保存するだけ）
node tools/satou-secretary-daily.mjs

# 実際に書き込む
node tools/satou-secretary-daily.mjs --apply-sync

# その日の同期を取り消す
node tools/satou-secretary-daily.mjs --undo-sync 2026-11-30
```

## テスト

```bash
node --test tools/lib/sales-app-read.test.mjs tools/lib/sales-app-sync.test.mjs tools/satou-secretary-daily.test.mjs
```