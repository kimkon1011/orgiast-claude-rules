# AIニュース提案 X-0054: NAP一貫性で複数ソースからAI引用を獲得する

## 問題

AI（ChatGPT Search、AI Overviews、Perplexity、Copilot）は自社サイトだけでなく、Google Business Profile、食べログ、業界ディレクトリ、口コミサイトなど**複数のソースを横断して情報を確認する**。店名・住所・電話番号（NAP）に表記ゆれや旧情報があると、「この企業は本当に実在するのか」とAIの信頼を得られず、引用を逃す。

## 解決策: NAPの一貫管理

NAP（Name / Address / Phone）を**正本（マスターレコード）** で一元管理し、約30の地図・検索サービスに同じ内容で配信する。強いドメインから先に掲載し、AIが複数ソースで確認できる状態を作る。

### NAP一貫性の監査手順（7ステップ）

| ステップ | 内容 | ツール |
|---------|------|--------|
| 1. 正本を作成 | 正式な店名・住所・電話番号を1か所にまとめる | スプレッドシート |
| 2. 掲載先を棚卸し | 自社サイト、GBP、ディレクトリ、SNS、口コミサイト | Moz Local / 手動 |
| 3. 現状を収集 | 各媒体のNAPを書き出す | 手動 + AI確認 |
| 4. 比較・分類 | match / format / close / mismatch / missing の5段階 | Shifter方式 |
| 5. 優先度順に修正 | 内容の不一致（旧住所など）→ 表記ゆれ → 欠落 | 順次対応 |
| 6. 強いドメインから反映 | Google / Yahoo / 食べログ → 業界ディレクトリ | 優先順位付け |
| 7. 定期監査 | 主要プラットフォームは月次、ロングテールは四半期ごと | カレンダー運用 |

### NAPの表記ゆれと優先度

| 種類 | 例 | 優先度 | 理由 |
|------|-----|--------|------|
| **旧情報** | 移転前の住所、変更前の電話番号 | ★★★ 最優先 | AIが誤った情報を回答するリスク |
| **内容の不一致** | 「株式会社オージャスト」と「㈱オージャスト」 | ★★ 高 | AIが別企業と誤認する可能性 |
| **書式の違い** | 「3-4-5」と「3丁目4番5号」 | ★ 中 | AIは解釈できるが、完全一致より劣る |
| **全角/半角** | 「０３」と「03」 | ★ 低 | 多くのAIは正規化する |

### 正本（マスターレコード）の項目例

| 項目 | 正本の値 | 備考 |
|------|---------|------|
| 正式名称 | 株式会社オージャスト | 登記上の正式名称 |
| 商号（通称） | オージャスト | GBPやディレクトリ用 |
| 住所 | 大阪府大阪市〇〇区… | 郵便番号付き、建物名まで |
| 電話番号 | 06-XXXX-XXXX | ハイフン入り |
| 営業時間 | 9:00〜18:00（平日） | 曜日別もあれば正確に |
| URL | https://orgiast.jp | 正規URL |
| sameAs | https://www.instagram.com/… | SNSアカウント |

### AIがNAPを確認する仕組み

AIは以下のように複数ソースを照合する：

1. 自社サイトの Organization 構造化データを読む
2. Google Business Profile の情報と照合
3. 業界ディレクトリ（イベント関連サイトなど）で一致を確認
4. 口コミサイト・地図サービスで追加検証
5. **複数ソースで一致** → 信頼できる情報と判断 → 引用

1つでも不一致があると、AIは「この情報は確実ではない」と判断し、引用を控える可能性がある。

### NAP一貫性が効くAIサービス

| AIサービス | NAP参照ソース | 影響 |
|-----------|-------------|------|
| AI Overviews | Googleインデックス全体 | 自社サイト＋GBPの一致が重要 |
| ChatGPT Search | Bing + パートナーサイト | 業界ディレクトリとの一致も影響 |
| Perplexity | Web全体 | 複数ソースの一致が強く影響 |
| Copilot | Bing | ChatGPT Searchと同様 |
| Gemini | Google検索 | AI Overviewsと同様 |

## オージャストでの適用

### 現状の確認

1. 自社サイトのフッター・問い合わせページに記載のNAPを確認
2. Google Business Profile の情報と一致しているか確認
3. イベント業界ディレクトリ（展示会関連サイト）の掲載情報を棚卸し
4. 各AIに「株式会社オージャストの住所と電話番号は？」と聞いて回答の一致を確認

### 優先順位

1. **自社サイトを正本として整備**（フッター・問い合わせ・構造化データ）
2. **Google Business Profile を更新**（最も影響が大きい）
3. **イベント業界ディレクトリ**（展示会.com、出展者一覧など）を修正
4. **SNSプロフィール**（Instagram、X、Facebook）を統一
5. **口コミサイト**（Google マップ、その他）の旧情報を修正
6. **四半期ごとの定期監査**を運用に組み込む

### 構造化データの実装

Organization スキーマに NAP を正しく設定し、sameAs で SNS アカウントを紐付けることで、AI が「この企業＝この情報」と認識しやすくなる。

```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "株式会社オージャスト",
  "url": "https://orgiast.jp",
  "telephone": "06-XXXX-XXXX",
  "address": {
    "@type": "PostalAddress",
    "streetAddress": "〇〇区〇〇3-4-5",
    "addressLocality": "大阪市",
    "addressRegion": "大阪府",
    "postalCode": "5XX-XXXX",
    "addressCountry": "JP"
  },
  "sameAs": [
    "https://www.instagram.com/orgiast_official/",
    "https://x.com/orgiast_official"
  ]
}
```

## 出典

- ドコドア: [LLMOのサイテーション戦略｜NAP整備を実例で解説](https://docodoor.co.jp/staffblog/llmo-search-citation-nap/)（2026年6月）
- LocalBase: [NAPの統一｜店名・住所・電話番号の表記ゆれの直し方](https://local-base.net/meo/external/nap-consistency/)（2026年10月更新）
- Shifter: [ローカルディレクトリ全体でのNAP一貫性の監査](https://shifter.io/ja/blog/nap-seigousei-kansa-rokaru-directory/)
- Yext: [AI検索向けにローカルリスティングを最適化する方法](https://www.yext.com/ja/blog/how-to-optimize-local-listings-ai-search)
- LLMO AIO Lab: [LLMOとNAP情報：ローカルビジネスがAIに正確に認識される住所管理術](https://llmo-aio-lab.jp/llmo/llmo-nap-local-business/)
- AISAKUマガジン: [生成AIに正しく引用されるサイトの作り方](https://aisaku.ai/llmo-guideline)
- ZESTAメディア: [LLMOに効く構造化データ実装ガイド](https://zesta-ai.jp/media/llmo-structured-data)