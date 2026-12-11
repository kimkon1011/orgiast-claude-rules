# X-0126: Google 2026年12月スパムアップデート — 20分トリアージ手順

観測日: 2026-12-11
出典: 前段 X-0127（spam audit）の継続タスク
参照: https://www.liorpesoa.com/library/spam-audit

---

## 1. 概要

Google 2026年12月スパムアップデート（12/8米国時間実施、約1日で完了）を受け、**ページ改修前に Search Console データで影響をトリアージする**。クリック減の上位ページを「私たちにしか書けないものは何か」で keep / rebuild / merge の3山に振り分け、修正方針を確定する。

### 前提

- X-0127（dec2026-spam-audit）で Creative ポートフォリオ（/creative/*）の薄いコンテンツが RISK 判定済み
- サイト全体（約1,388ページ）のテンプレートグループ評価は X-0127 で完了
- 本トリアージは **実 GSC データに基づく検証** が核心。数値は推測しない

---

## 2. トリアージ手順

### Step 1: Search Console データ取得（所要: 5分）

Google Search Console API から以下をエクスポートする:

| 項目 | 詳細 |
|------|------|
| 期間比較 | 更新前（11/24〜12/7） vs 更新後（12/8〜12/21） |
| ディメンション | query + page |
| 対象サイト | sc-domain:orgiast.jp（全サブドメイン含む） |

**ツール**: `node seo/export-search-console.mjs --site "sc-domain:orgiast.jp" --days 28`
**出力**: `seo/Queries.csv`, `seo/Pages.csv`

**ブロッカー**: Google Service Account 鍵（sheets-sa.json）がこのPCに存在しない。
- 配置パス: `~/Downloads/CLAUDE.md配布/aujust-sales-automation/.gcp/sheets-sa.json`
- 配置後に `--key <path>` で再実行可能

### Step 2: クリック減上位10ページの抽出（所要: 2分）

1. Pages.csv を 更新前→更新後 のクリック差分で降順ソート
2. クリック減が大きい上位10ページを抽出
3. 各ページのクリック減・表示減・順位変動を記録

### Step 3: keep/rebuild/merge 判定（所要: 10分）

各ページを以下の基準で3山に分類:

| 判定 | 基準 | 該当しやすいパターン（X-0127より） |
|------|------|-----------------------------------|
| **keep** | 施工写真・寸法・会期・会場制約など、オージャストにしか書けない固有情報がある | /event/* 事例、施工写真豊富な /topics/* |
| **rebuild** | テーマは良いが内容が薄い／古い／汎用的すぎる → 実績数値を追加して再構成 | /creative/* の薄いポートフォリオ、本文が短い /event/* |
| **merge** | 「展示会のコツ」系の汎用記事で独自性が薄い → 関連ページへ統合し301 | 汎用ノウハウ系 /topics/*、テンプレート量産に近いもの |

**判定の問いかけ**:
> このページのうち、「オージャストにしか書けない」部分を全部消したら、何が残りますか？
> 残ったものが業界の一般的な情報だけなら rebuild/merge 候補。
> 施工写真・寸法・会期・会場・顧客名・金額などの固有データがあるなら keep。

### Step 4: 記録・次アクション（所要: 3分）

```
日付: 2026-12-11
対象: スパム更新後トリアージ（X-0126）

| ページ | クリック減 | 判定 | 変更内容 |
|--------|-----------|------|---------|
| ...    | ...       | ...  | ...     |

次アクション:
- keep: 現状維持（モニタリング継続）
- rebuild: 実績数値を追加して再構成 → PR作成
- merge: 統合先を決定して301設定 → 統合PR
```

---

## 3. Search Console データ取得ブロッカー

**問題**: Google Service Account 鍵（sheets-sa.json）がこのPCに存在しない。
**出口**: `node seo/export-search-console.mjs --site "sc-domain:orgiast.jp" --days 28` が exit 75 で終了する。

### 解消手順

1. kim が sheets-sa.json をこのPCに配置（既定パス or --key で指定）
2. SAに Search Console の owner/reader 権限が付与されていることを確認
3. 再実行: `node seo/export-search-console.mjs --site "sc-domain:orgiast.jp" --days 28`
4. 出力された Queries.csv, Pages.csv を使って Step 2〜4 を実行

### 代替策（SA鍵がない場合）

GSC 管理者がブラウザからデータをエクスポートし、CSV を Google Drive 上の `gb-reports` へ配置 → 標準ポーラーが検出して自動処理する。

---

## 4. プロンプト（既存AIへの依頼文）

Search Console 書き出しと一緒に以下のプロンプトを既存AIへ渡す:

```
以下のSearch Consoleデータをもとに、2026年12月のGoogleスパムアップデート（12/8実施）による影響をトリアージしてください。

## 条件
- 数値は推測せず、与えられたデータのみを使う
- 各ページを keep / rebuild / merge の3つに分類する
- 判定基準：「オージャストにしか書けない固有情報（施工写真・寸法・会期・会場制約・顧客名・金額）がある」= keep、「内容が薄いがテーマは良い」= rebuild、「汎用情報のみ」= merge

## 入力データ
{Search Console Pages.csv の内容をここに貼る}

## 出力形式
| ページURL | クリック減 | 判定 | 変更内容（案） |
|-----------|-----------|------|----------------|
```

---

## 5. 補足: オージャストのトリアージ方針

- **keep を優先**: 施工写真・寸法・会期・会場制約があるブース事例は保持する
- **rebuild/merge 候補**: 汎用「展示会のコツ」系、テンプレートが強い Creative ポートフォリオ
- **やらないこと**: 300ページ削除、日付だけ更新、町名差し替え量産、被リンク買い、100本新規での挽回
- **X-0127 からの差分**: 本トリアージは実データ（クリック減）で判断する点が異なる

---

## 6. 初回トリアージ結果

**Search Console データ未取得のため未実施**。
SA鍵配置後に再実行し、以下のファイルを生成する:
- `research/ai-news-x0126-dec2026-spam-triage-results.md` — トリアージ結果（keep/rebuild/merge）
- `research/ai-news-x0126-dec2026-spam-triage-prompt.md` — 既存AIへ渡すプロンプト（実データ入り）