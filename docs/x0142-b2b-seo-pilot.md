# X-0142: auditable B2B SEO 5-step pilot

## Target and ownership

The pilot is a refresh draft for the existing page `https://rebooth.co.jp/exhibition/1563/`, not a fabricated new URL. `seo/data/x0091/experiment-result.md` records page-level GSC data for 2026-08-26 through 2026-11-23: average position 13.3, 263 impressions and 2 clicks. Its partial query evidence also supports refreshing the existing cost page rather than creating a competing article.

This repository stores SEO evidence, tools and content drafts. It does not contain the production WordPress theme or production `robots.txt` for rebooth.co.jp or orgiast.jp. X-0142 therefore does not modify robots; `seo/robots-ai-optimized.txt` remains a proposal.

## Five auditable steps

1. Exclude configured brand terms.
2. Keep GSC rows at positions 6–15 with impressions at or above, and CTR at or below, configured thresholds.
3. When supplied DR is below 20, require a 4–5 word commercial query.
4. Require an actual service page in the top three SERP results and an external commercial page at positions 5–20.
5. Reserve 10% of supplied weekly capacity for supplied GEO candidates (rounded up for a non-zero workload).

Missing GSC, DR, SERP, GEO candidates, or capacity produces `missing-data`; absence is never converted to zero, a ranking, or a pass.

## Run

```text
node seo/x0142-selector.mjs --input path/to/input.json --json result.json --report report.md
node --test seo/x0142-selector.test.mjs
```

Input keys are `config`, `siteAuthority.domainRating`, `weeklyCapacity`, `gsc[]`, `serp[]`, and `geoCandidates[]`. GSC rows require `query`, `page`, `position`, `impressions`, and `clicks`. SERP rows require `query`, `rank`, `url`; use `pageType: "service"` and `commercial: true` only when those classifications are supported by the input source.

The pilot HTML title and H1 begin exactly with `展示会ブース 制作`, its first paragraph gives the conclusion, and it contains no unverified price, lead-time, savings, waste, or ranking claim. Its four links are existing rebooth.co.jp pages verified in X-0091 evidence. Visible FAQ answers and FAQPage JSON-LD are identical.
