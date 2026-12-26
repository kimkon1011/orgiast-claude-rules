---
name: feedback-never-assert-nonexistence-from-search
description: 「APIが無い/存在しない/できない」の否定断定は検索要約では出さない。レジストリ等の一次ソースを叩いてから
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1af73cee-e0d4-47a0-b944-b3ba04fce341
  modified: 2026-09-01T08:36:16.194Z
---

「X には API が無い」「存在しない」「対応していない」「組み込めない」といった**否定存在断定**を、
WebSearch の要約や記事だけを根拠に出してはいけない。**一次ソースを叩いてからしか断定しない。**

**Why:** 2026-09-01 に実害。Genspark について「公開 API が無い＝自動コスト経路に組み込めない。却下」と
断定し、「Plus は解約判断を」まで踏み込んだ推奨を書いた。実際には公式 CLI **`@genspark/cli`**
(npm, publisher `kira.mainfunc.ai` = 運営元 mainfunc, 初版 2026-03-02, `gsk` コマンド, `GSK_API_KEY`,
Tool API + LLM proxy 付き) が存在した。`curl https://registry.npmjs.org/@genspark%2fcli` の 1 回で反証できた。

根本原因は3つ重なった:
1. WebSearch の**生成要約**（それ自体が LLM の二次加工）を事実として採用した
2. 一次ソース（npm レジストリ）を**一度も叩かなかった**。コストはほぼゼロだったのに
3. 公式サイトへの WebFetch が 403 で**一次証拠ゼロだったのに、結論を出した**

検索要約は「スニペット集合に無い」を「存在しない」とレンダリングする性質がある。
公開直後・SEO 記事が追いついていないパッケージで特に外す（@genspark/cli は 2026-08-31 に更新されたばかりだった）。

**How to apply:** 否定断定を書きそうになったら、書く前に一次ソースを叩く。安くて速い:
- `curl -s "https://registry.npmjs.org/-/v1/search?text=<製品名>"`
- `curl -s -o /dev/null -w "%{http_code}" "https://registry.npmjs.org/@<製品名>%2fcli"`
- `curl -s "https://pypi.org/pypi/<製品名>/json"` / `gh search repos <製品名>`
- 公式 docs が 403 等で読めなかった場合は「読めなかった」と書く。**読めなかったことを「無い」の根拠にしない**

**AI 監査では防げない**（実測）: 同じ主張を groq gpt-oss-120b に「検証すべき一次ソースを列挙せよ」と
投げたところ、`genspark.com/docs`（ドメインからして誤り、正は genspark.ai）を挙げ、
**npm レジストリを挙げなかった**。LLM は新しいパッケージの存在を知らないので二次情報の誤りを再生産する。
防御は**決定論的なレジストリ照会**であって、AI の相互チェックではない。強制は Stop フック
`negative-claim-gate.mjs`（一次ソース照会の形跡が無い否定断定を block）が担う。

関連: [[feedback-verify-before-done]] [[feedback-cost-effectiveness-first]]
