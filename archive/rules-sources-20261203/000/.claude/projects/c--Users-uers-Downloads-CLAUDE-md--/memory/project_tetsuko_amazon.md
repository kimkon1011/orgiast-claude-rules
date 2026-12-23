---
name: project-tetsuko-amazon
description: 東邦鋼業の TETSUKO ブランドで金属板材を Amazon 出品しているプロジェクト。月1000万円売上化を目指している。
metadata: 
  node_type: memory
  type: project
  originSessionId: bb6ede9d-2438-48e8-814f-bf61eb989a41
---

# 東邦鋼業 TETSUKO Amazon 出品プロジェクト

## 基本情報
- 出品者: 東邦鋼業（自社ブランド TETSUKO、自社EC tetsuko.com あり）
- セラーセントラル: toho.natsuko0713@gmail.com（資格情報は私が使わない方針）
- Drive 全データ: https://drive.google.com/drive/folders/1XhPpr7qaOprK4g0Wi_IlEkNXzeCiUaGA
- Drive オーナー: s.hayato0627.tohokogyo@gmail.com
- 目標: Amazon 月1000万円
- LINE グループ運用（送信機能なしのため文面提供で対応）

## 商品ラインアップ
- SUS304-2B / SUS316 / SUS430
- A5052 アルミ合金板 / C2801 真鍮板
- SK85-A / SK85M(S) / SCM415(A) / S45C(A) / S45C(黒) / SUP10(A)
- アルスターアルミめっき鋼板 / カラーガルバリウム鋼板 / カラーステンレスDSP
- 価格帯 ¥514〜¥30,000 程度、客単価想定 ¥3,000

## 現状の構造的問題（最重要）
出品運用が **「1つのASINにサイズ範囲を束ねて、ギフトメッセージでサイズ指定させる」** 方式になっている。
（出典: Drive `★template/Amazon/商品説明.docx` の "TETSUKO SUS304 板厚 0.5mm サイズ 100cm2以下" + "ギフトメッセージにご希望のサイズをご記入ください"）

**Why:** これが「アップされない・表示されない・売れない」の3問題すべての根本原因。
- Amazon カタログマッチで弾かれる（オーダーメイド扱い）
- 検索ワードとの一致度ゼロで表示されない
- 法人バイヤーが「カート即発注」できず CVR が壊滅

**How to apply:** TETSUKO Amazon の相談が来たら、まずこの構造問題を直す前提で議論する。サイズ別ASIN化 or 親子バリエーション化が起点。

## テンプレ仕様
- Amazon テンプレート: fptcustom（汎用 Building Material/Tools）
- 主に RAW_MATERIALS.xlsm を使用
- 出品データの蓄積場所: `★template/Amazon/出品データ/` および各材質フォルダの `Amazon/` サブフォルダ
- 各材質ごとに「画像」「楽天」「Amazon」「資料」のサブフォルダ構造あり

## 提案済み90日プラン（2026-05-21 提案）
- Phase1 (Day1-14): ギフトメッセージ運用停止 / 主力3材質(SUS304/A5052/SS400)からサイズ別ASIN化 / タイトルフォーマット統一 / Brand Registry 申請
- Phase2 (Day15-45): 統一画像6枚 / FBA化(主力50SKU) / スポンサー広告 月30万〜開始
- Phase3 (Day46-90): Amazon Business 法人価格&数量割引 / 定期おトク便 / Vineレビュー獲得

## 🚨 BAN根本原因＝複数セラーアカウント（2026-06-03 発見）
ログイン情報Doc (1dnPmWWSt_nQEkaX5CZIK352xPIM4wO_N0ZYv2eWMJ5g) に Amazon アカウントが4つ存在：
`info@toho-kogyo.com` / `info@tetsuko.co.jp` / `info@event-shop.jp` / `toho.natsuko0713@gmail.com`（現行）。
**Why:** 同一会社・住所・商材で複数セラーアカウントは Amazon 最重要違反。過去BANの最有力原因で、現行も関連性検知で再BANリスク。
**How to apply:** 商品施策の前にアカウント健全化（過去アカウント閉鎖 or 複数運用許可申請）が大前提。LINE全体には流さず kim と個別に詰める案件。

## 客単価×件数の現実（2026-06-03）
月1000万は客単価¥3,000なら3,330件/月(111件/日)で非現実的。客単価¥8,000帯（まとめ買い・厚板・大判・法人価格）へ引き上げ＋SKU網羅(1,500+)＋広告の両輪で、12ヶ月到達目標として設計。初月施策ではない。

## 2013年構想スライド (0B4U7jwDkjHb_MWRPMlRCaUtjUVE, owner kim@orgiast.jp)
「テツコ＝100kg以下特化の鋼材ネット通販」「納期別価格（プリントパック式：特急高い/長納期安い）」が原点。納期別価格は MISUMI/白銅と価格で殴り合わない長期差別化レバーとして温存価値あり。

## 自社サイト tetsuko.co.jp 作り直し（未着手・別プロジェクト）
現サイトはエラーで購入不可。heteml サーバー、FTP host `ftp-orgiastest.heteml.net` / user `orgiastest_tetsuko`、WebDAV `https://orgiastest-tetsuko-2cbdf60.heteml.net/`。Amazon と同じ商品DB（材質×板厚×寸法）を共有する設計にすれば SKU データ流用可。スコープ別途。

## ユーザーから取得待ちの情報
1. 現状アクティブASIN数
2. 直近3ヶ月のビジネスレポート（売上・件数・セッション・CVR）
3. TETSUKO 商標登録状況
4. 広告アカウント開設有無
5. FBA 利用有無

## 関連メモリ
- [[user-role]] kim 氏はオージャスト経営者でこのプロジェクトに経営アドバイザとして関与
- TETSUKO は東邦鋼業の自社ブランド。tetsuko.com で B2B 金属EC として既存実績あり（Amazon は補完チャネル）

## 索引の要約
- 月1000万目標 [[project_tetsuko_unified]]
