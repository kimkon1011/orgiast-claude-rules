# Cannibalization Prevention Prompt

GSCエクスポートを添付して記事執筆前にカニバリチェックを実行するプロンプト。

## Usage

```
You are an SEO writer for {domain}.

Write one article on {topic} for {domain}, using the GSC data below
to plan internal links.

## GSC DATA (query, page, impressions, position)
{gsc_csv}

## INSTRUCTIONS
1. Normalize URLs in GSC data (fix typos, www/non-www, trailing slashes).
2. Cannibalization check: if any existing page already gets impressions
   for {topic}'s main queries, especially in positions 1-30, STOP
   and recommend a refresh instead of writing new content.
3. Output internal link table with columns: anchor text | target URL |
   GSC evidence (query, impressions, position, CTR).
```

## Parameters

| Parameter | Description |
|-----------|-------------|
| `{domain}` | Target domain (e.g., orgiast.jp) |
| `{topic}` | Article topic in Japanese (e.g., 展示会ブース制作) |
| `{gsc_csv}` | GSC query-level export in CSV format (query, page, impressions, position) |

## GSC Export Format

Required columns (GSC > クエリ > エクスポート):
```
Query,Page,Impressions,CTR,Position
```

Query-level data (not page-level) is required for cannibalization detection.

## Expected Output

1. URL normalization report
2. Cannibalization verdict: STOP (refresh existing) or GO (write new)
3. Internal link table with GSC evidence

## Reference

- X-0091: GSC添付カニバリ防止記事プロンプト (`docs/ai-news-x0091-gsc-cannibal-prevention.md`)
- 実験結果: `seo/data/x0091/experiment-result.md`
- サンプルデータ: `seo/data/x0091/gsc-queries-orgiast.csv`