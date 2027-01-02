---
name: feedback-search-memory-before-external-lookup
description: 問い合わせ・案件・打合せの情報を探すときは、Gmail/Drive/Discord を検索する前に memory を Grep し、inquiry-lookup を1回実行する。記憶にあった所在を見落として「見つからない」「権限で読めない」と誤報告した（2026-11-04 ファブリカ様）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 37b767df-0da1-4649-923e-1373275d8083
  modified: 2026-11-03T23:41:50.977Z
---

外部の情報（問い合わせの本文、案件の経緯、相手の連絡）を探すときは、次の順で探す。

1. **memory を Grep する**（所在・読み方がすでに書いてあることが多い）
2. `node tools/inquiry-lookup.mjs <会社名|氏名>` を1回実行する（問い合わせシート・seisaku-team@ と kim@ の Gmail・案件一覧・ハブ・カレンダーを横断して探す）
3. それでも足りない分だけ、個別に検索する

**Why:** 2026-11-04、kim から「今日9時の問い合わせの準備」を頼まれた。Gmail・Drive・Discord を十数回検索して「依頼内容が見つからない」と報告した。さらに satou@・eigyou@ を「権限エラーで読めない」と誤診した。実際には次のとおりだった。
- 本文は [[reference-web-inquiry-form-sheet]]（Web フォームの回答はシートにだけ残る）に記録済みだった
- satou@・eigyou@ はグループで、中身は seisaku-team@ に届いていた（[[reference-sales-aliases-are-groups]]）

kim から「なぜ最初から見つけられなかったか」と指摘を受けた。

**How to apply:**
- 「見つからない」「読めない」と報告してよいのは、inquiry-lookup の結果と、memory を Grep した結果を貼ったときだけ。
- 宛先が読めないときは、まず List-Unsubscribe ヘッダーでグループかどうかを確かめる。
- 仕組みの実装は orgiast-claude-rules のブランチ feat/inquiry-lookup（tool、ハブの情報源、case-consult-sources スキル、UserPromptSubmit フック、全PC配布）。
