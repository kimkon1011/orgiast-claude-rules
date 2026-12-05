## 変更内容

### outputs/X-0027_llms_txt_not_ranking.md（新規）

**AIニュース提案 [X-0027]: llms.txt は検索順位には使われない**

llms.txt が検索順位に影響しないことを、Ahrefs（13.7万ドメイン）と SE Ranking（30万ドメイン）の大規模調査および John Mueller（Google）の見解に基づいて文書化。

#### 主な調査結果

- **Ahrefs（2026年5月, 13.7万ドメイン）**: llms.txt を公開するサイトのうち **97% が5月間でゼロリクエスト**。リクエストがあっても大半は監査ツール等の非AI bot。Ahrefs は「llms.txt がトラフィックやAI取得率を上げる証拠はない」と結論。
- **SE Ranking（2025年11月, 30万ドメイン）**: llms.txt の有無と **AI引用頻度に統計的相関なし**。特徴量としてモデルから削除したほうが精度が向上。
- **John Mueller（Google）**: 「llms.txt は検索順位に使わない。コーディングツールの一時的な繋ぎに過ぎない」と明言。Google Search Central でも非参照を明記。

#### オージャストへの適用方針

1. 検索順位改善の手段にしない
2. Lighthouse AI エージェント監査を先に行う
3. 置く場合は会社概要と展示会ブース制作の案内に限定
4. 既存の `ai-visibility/x0053-llms-txt/llms.txt` を上記方針に沿って点検する