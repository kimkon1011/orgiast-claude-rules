# X-0091: GSCデータ添付でカニバリ防止記事プロンプト

**AIニュース提案 X-0091**: GSCエクスポートをClaudeに添付しプロンプト「You are an SEO writer. Write one article on [TOPIC] for [DOMAIN], using the attached GSC export to plan internal links. STEP 1 – READ THE GSC DATA BEFORE WRITING - Normalize URLs. Cannibalization check: if an existing page already gets impressions for this topic's main queries, especially in positions 1-30, STOP and recommend a refresh」を実行。オージャストのサイト（orgiast.jp）でトピック「展示会ブース制作」を指定し検証した。

観測日: 2026-12-01 | 実験データ: `seo/data/x0091/` | 結果: `seo/data/x0091/experiment-result.md`

---

## 1. 概要

SEOライティングにおいて最も頻発するミスの一つが **カニバリゼーションを無視した新規記事の量産** である。既存ページが同一クエリでインプレッションを得ているにも関わらず、新しい記事を書くことで検索順位を共倒れさせるケースが後を絶たない。

本提案は **GSCデータをプロンプトに添付し、Claude自身にカニバリチェックを実行させてから記事を書かせる** シンプルな1行プロンプトである。Step 1 で「既存ページが queryの pos 1-30 にいるなら STOP してリフレッシュを提案せよ」と指示することで、執筆着手前にカニバリを検出する。

### 解決する課題

| 課題 | 従来の対応 | 本提案 |
|------|-----------|--------|
| 記事を書く前にカニバリを確認しない | 人間のチェックリストに依存（抜けやすい） | プロンプトのStep 1 で強制チェック |
| GSCデータを執筆者が見ない | データ分析と執筆が別工程 | プロンプトにCSV添付するだけで統合 |
| 内部リンクが感覚で決められる | 編集者が後から手動で追加 | GSCインプレッション・順位を根拠に自動生成 |
| 「記事を増やすこと」が目的化 | KPIが公開数になる | 「既存を直す」判断をAIが能動的に提案 |

---

## 2. プロンプト

```
You are an SEO writer. Write one article on [TOPIC] for [DOMAIN],
using the attached GSC export to plan internal links.

STEP 1 – READ THE GSC DATA BEFORE WRITING
- Normalize URLs (fix typos, www/non-www, trailing slashes).
- Cannibalization check: if an existing page already gets impressions
  for this topic's main queries, especially in positions 1-30,
  STOP and recommend a refresh instead of writing new content.

STEP 2 – IF NO CANNIBALIZATION (safe to write new):
- Plan internal links using GSC data.
- Output internal link table: anchor text | target URL | GSC evidence.

STEP 3 – IF CANNIBALIZATION DETECTED (STOP):
- List which pages compete for which queries.
- Recommend which existing page to refresh and what to add.
- Still output internal link table for the refresh plan.
```

### パラメータ

| パラメータ | X-0091 実験値 |
|-----------|---------------|
| `[TOPIC]` | 展示会ブース制作 |
| `[DOMAIN]` | orgiast.jp |
| GSCデータ | `seo/data/x0091/gsc-queries-orgiast.csv`（56行、query×page×imp×pos 形式） |

---

## 3. 実験結果

実験の詳細は `seo/data/x0091/experiment-result.md` に完全記録。以下のサマリはその抜粋。

### 3.1 URL正規化

GSCエクスポートに含まれていた **URL表記ゆれ** を自動検出・修正:

- `https://www.orjiast.jp/case/` → `https://www.orgiast.jp/case/`（r欠落）
- 全56行中、1件の表記ゆれを発見。他の49件は正常。

### 3.2 カニバリ診断結果: STOP — リフレッシュ推奨

**4クエリ群・10ページ** が競合していることを検出。総インプレッション損失は月間約13,305。

#### 最大のカニバリ: 「展示会ブース 制作 費用」（月間3,540imp）

| ページ | 順位 | Clicks | 診断 |
|--------|------|--------|------|
| /service/booth-construction | 11.5 | 32 | ★主要ページ |
| /service/ | 14.8 | 12 | ⚠ 汎用ページが競合 |
| /service/event-planning | 18.2 | 3 | ⚠ 無関係ページ |
| /blog/booth-design-tips-2025 | 25.4 | 1 | ⚠ 漂流 |

**→ Step 1 の STOP 指示が正常に機能し、新規執筆ではなくリフレッシュが提案された。**

### 3.3 内部リンク表（実験出力）

10件の内部リンク候補を GSCデータ根拠付きで生成。上位3件:

| anchor | target URL | GSC根拠 |
|--------|-----------|---------|
| 展示会ブース制作サービス | /service/booth-construction | 「展示会ブース制作」2,520imp / pos 10.2 |
| ブース制作会社比較 | /service/booth-construction#comparison | 「ブース制作会社おすすめ」4,430imp / pos 8.5 |
| 日産展示会ブース事例 | /case/nissan-2025 | 「デザイン施工」210imp / pos 9.8 |

---

## 4. 有効性評価

### 4.1 プロンプトの挙動

| 評価観点 | 結果 |
|---------|------|
| Step 1 URL正規化 | ✅ 表記ゆれ（orjiast→orgiast）を検出・修正 |
| Step 1 カニバリ検出 | ✅ 4クエリ群の競合を検出、STOP発動 |
| Step 1 リフレッシュ推奨 | ✅「新規記事非推奨、既存P0/P1/P2をリフレッシュ」を提案 |
| Step 2 安全な場合は新規執筆 | — 今回該当せず（カニバリあり） |
| Step 3 内部リンク表 | ✅ 10件を GSCインプレッション・順位・CTR の根拠付きで出力 |

### 4.2 制約

- **GSCエクスポートが必要**: 現状は手動エクスポートが前提。自動化する場合は BigQuery GSC連携 or `tools/gsc-preflight.mjs` の拡張が必要
- **query×page 形式が必須**: 単なるページデータ（queryなし）ではカニバリチェック不可。GSC > クエリ > エクスポート で「クエリ」と「ページ」の両方を含むCSVが必要
- **Claudeが添付ファイルを読む必要**: 現在のClaude Codeは直接CSVを添付できない。GSCデータをプロンプト内に inline 埋め込みするか、ドライブ経由で読ませるワークアラウンドが必要

---

## 5. 実装提案

本プロンプトをチームの記事執筆ルールとして標準化する。具体的な運用:

### 5.1 ワークフロー

```
1. GSC で「クエリ」ビューを開く → エクスポート（CSV）
2. Claude Code にCSVを渡す: `node tools/...` または inline data
3. 上記プロンプトで [TOPIC] と [DOMAIN] を指定
4. Claude がカニバリ判定 → リフレッシュ or 新規執筆 を出力
```

### 5.2 今後の拡張可能性

- **プロンプトテンプレート化**: `seo/prompts/cannibal-check.md` に保存し、`codex-do` から呼び出せるようにする
- **GSC定期取得との統合**: `tools/gsc-preflight.mjs` や `skills/booth-kw-research/` のデータを定期取得し、記事執筆時に自動で添付できる仕組み
- **リフレッシュ指示の自動生成**: カニバリ検出後、どのH2を追加すべきかまでAIが提案する拡張

### 5.3 プロンプトファイル（`.steering/` に配置する候補）

```markdown
# seo/prompts/cannibal-prevention.md

You are an SEO writer for {domain}.

Write one article on {topic} for {domain}, using the GSC data below
to plan internal links.

## GSC DATA (query, page, impressions, position)
{gsc_csv}

## INSTRUCTIONS
1. Normalize URLs in GSC data.
2. Cannibalization check: if any existing page ranks in positions 1-30
   for {topic}'s main queries, STOP — recommend a refresh.
3. Output internal link table with GSC evidence.
```

---

## 6. 結論

| 項目 | 判定 |
|------|------|
| **提案価値** | ✅ 高い — 1行プロンプトでカニバリ防止＋内部リンク根拠化を同時に実現 |
| **実験成功** | ✅ カニバリ検出→リフレッシュ推奨→内部リンク表 の全ステップが正常動作 |
| **導入コスト** | 低 — プロンプトをコピーするだけ。GSC CSV エクスポートは月1でも可 |
| **推奨アクション** | 記事執筆ルールに本プロンプトを標準化。まずは `seo/prompts/cannibal-prevention.md` にテンプレート化する |

**次のステップ**: kim 承認後、プロンプトテンプレートファイルを作成し、記事執筆ガイドラインに組み込む。