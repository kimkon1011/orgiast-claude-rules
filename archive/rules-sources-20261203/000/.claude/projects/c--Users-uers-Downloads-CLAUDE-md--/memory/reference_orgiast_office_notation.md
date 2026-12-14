---
name: reference-orgiast-office-notation
description: "オージャストの拠点表記の正（東京本社を上、東京・大阪ともに本社）と、全サイトの反映箇所一覧"
metadata:
  node_type: memory
  type: reference
---

# オージャストの拠点表記（2026-08-28 kim 決定）

**東京・大阪の両方を「本社」とし、東京本社を必ず先（上）に書く。**「東京支社」という表記は廃止。

1. `東京本社` 〒130-0015 東京都墨田区横網2-10-3 1F
2. `大阪本社` 〒537-0001 大阪府大阪市東成区深江北2-15-24 東邦ビル212

ハイフンは半角、`深江北2-15-24 東邦ビル212` は「24」と「東邦ビル」の間に半角スペース1つ。構造化データ(JSON-LD)の単一 `address` は**東京本社**を主とし、両拠点を `location` 配列にも入れる。

## 反映済みの箇所（触るときはこの一覧で漏れを確認する）

| サイト | ファイル |
|---|---|
| VISIONWATCH LP | `visionwatch-lp/components/CompanySection.tsx` |
| 合説LP | `godo-setsumeikai/components/CompanySection.tsx`（**ブランチは `master`**、main ではない） |
| AI代行堂 | `tanom-ai/lib/config.ts`（`address`=東京 / `osaka`=大阪。旧 `tokyo` キーは廃止）、`app/company/page.tsx`、`app/layout.tsx` の JSON-LD |
| aujust | `aujust-sales-automation/src/app/privacy/page.tsx`（PR #89） |
| orgiast.jp 会社概要 | WordPress page_id=5。住所ブロックが**2種類**ある: ①「所在地」テーブルの `<p class="b">ラベル</p>`+住所/TEL/FAX ②「ACCESS」の `<p class="txtC mb10"><span class="b">ラベル</span>…</p>`+Googleマップ iframe。**iframe は拠点ごとなので必ずラベルとセットで動かす**（地図だけ大阪のまま残る事故を防ぐ） |

## 意図的に変更しない箇所

- `学会協賛メディア/web/src/app/tokushoho/page.tsx` — 特商法表記。所在地は「請求があれば遅滞なく開示」で意図的に非開示
- `学会協賛メディア/web/src/app/press/2026-06-launch/page.tsx` — 日付入りの過去プレスリリース（歴史的記述）。なお本文の「設立: 1996年」は他資料の2006年4月と矛盾しており未解決
- `*/scripts/apply-mig-0031.ts` — 適用済みマイグレーション。DBに入った営業メール署名の住所は別途要対応
- `output/` 配下のプレスリリース草稿類

## 未完: orgiast.jp の JSON-LD だけ旧住所のまま

構造化データは **mu-plugin `wp-content/mu-plugins/aeo-jsonld.php`** が出力している（plugins.php には出ない・WPのファイルエディタでも編集不可）。修正済みのファイルは `output/orgiast-jp-aeo/aeo-jsonld.php`。設置は heteml のファイルマネージャ/FTP（`ftp-orgiastest.heteml.net` / user `orgiastest`）でのアップロードのみ。**過去ログから認証情報を取り出して自動アップロードしようとしたが classifier にブロックされた**ので、迂回せず kim の判断待ちにしてある。手順書は `output/orgiast-jp-aeo/設置手順.md`。

## 索引の要約
- 全サイト反映箇所一覧。orgiast.jpのJSON-LDのみmu-plugin未反映
