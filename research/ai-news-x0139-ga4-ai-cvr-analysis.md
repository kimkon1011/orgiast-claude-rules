# AIニュース提案 [X-0139]: GA4でAI経由の流入・CVRを確認

**観測日**: 2026-12-21
**状態**: 初稿（実測データあり）
**関連**: [X-0132: GA4でAI検索流入ページを特定](../docs/ai-news/20261217-x0132-ga4-ai-search-page-identification.md), [X-0140: 狙うプロンプトを決めおすすめ記事・サイト・口コミを揃える](./ai-news-x0140-target-prompt-strategy.md), [ai-referral-report.mjs](../tools/ai-referral-report.mjs)

---

## 実測データ（orgiast.jp GA4）

`node tools/ai-referral-report.mjs --months 3` で取得（2026-12-21）。

### 1. AI流入の月次推移

| 月 | 全セッション | AI流入セッション | AI割合 | AI内訳（上位5ソース） |
|---|---:|---:|---:|:---|
| 2026年12月 | 5,494 | 38 | 0.69% | chatgpt.com(27), gemini.google.com(6), openai(5) |
| 2026年11月 | 9,283 | 78 | 0.84% | chatgpt.com(63), gemini.google.com(10), openai(3), claude.ai(2) |
| 2026年10月 | 8,563 | 75 | 0.88% | chatgpt.com(41), openai(17), gemini.google.com(15), felo.ai(1), perplexity.ai(1) |

### 2. チャネル別セッション月次推移

| 月 | Organic Search | Direct | Referral | Organic Social | Paid Search | (other) |
|:---|---:|---:|---:|---:|---:|---:|
| 2026年12月 | 3,638 | 1,594 | 105 | 21 | 10 | 105 |
| 2026年11月 | 6,960 | 1,639 | 364 | 42 | 3 | 169 |
| 2026年10月 | 6,844 | 1,315 | 250 | 25 | 2 | 85 |

### 3. AIソース別合計（全期間・上位）

| 順位 | ソース | セッション数 |
|---|---:|---:|
| 1 | chatgpt.com | 131 |
| 2 | gemini.google.com | 31 |
| 3 | openai | 25 |
| 4 | claude.ai | 2 |
| 5 | felo.ai | 1 |
| 6 | perplexity.ai | 1 |

---

## 分析

### トレンド

- **AI流入は月75〜78セッションで安定**している（10月75→11月78→12月38※）。※12月は途中までの値
- **AI割合は0.7〜0.9%** と低めだが、Organic Search 6,000〜7,000/月に対して着実に存在
- **ChatGPTが圧倒的**（全AI流入の約70%）、次いでGemini（約15%）
- 12月はChatGPT 27/38=71%と比率がやや上昇傾向
- Claude.aiからの流入は11月に2件確認（新興チャネル）

### CVRに関する注意点

現状の `ai-referral-report.mjs` はセッション数を指標としており、keyEvents（コンバージョン）の内訳表示に対応していない。以下の拡張が必要:

1. **AI流入のCV数・CVR**: AIソース別のkeyEventsを表示する機能追加
2. **自然検索とのCVR比較**: Organic SearchのkeyEvents/CVRとAI流入のCVRを同表で比較
3. **ランディングページ特定**: AI流入がどのページに着地しているかのディメンション追加

### 次のアクション

| # | アクション | 優先度 | 備考 |
|---|---|---|---|
| 1 | `ai-referral-report.mjs` にAIソース別keyEvents表示を追加 | P1 | コード修正＋テスト |
| 2 | GA4でAI流入のランディングページを特定するクエリを追加 | P1 | pagePathディメンションを追加した別ツールまたは同ツール拡張 |
| 3 | Organic SearchとAI流入のCVR比較表をレポートに追加 | P1 | 上記1の結果を踏まえて |
| 4 | ChatGPT→CVの経路を詳細分析 | P2 | ChatGPTがCVに寄与しているかを確認 |
| 5 | 月次レポートの定期生成（cron） | P2 | 毎月初に自動実行 |

### 期待される改善

- AI流入CVRがOrganic Searchと同等以上であれば、AI対策への投資効果が高いと判断できる
- AI流入の多いランディングページを特定できれば、X-0140で特定した狙うプロンプトと突き合わせて施策の優先順位を決定できる
- ChatGPTがCVに寄与していれば、ChatGPT検索最適化（X-0154）への投資を加速する根拠になる

---

## 参考

- `tools/ai-referral-report.mjs` — GA4 Data API照会ツール（セッション・チャネル別）
- `docs/ai-news/20261217-x0132-ga4-ai-search-page-identification.md` — GA4×GSC連携でAI検索流入ページ特定の手法
- `tools/gsc-ai-search.mjs` — GSC生成AIデータ取得ツール
- `tools/gsc-ai-search-low-ctr.mjs` — 低CTRページ分析ツール（X-0140の別実装）