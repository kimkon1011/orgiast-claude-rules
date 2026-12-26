---
name: project-gakkai-bizpa-adcro-listing
description: 学会協賛ナビをアドクロ(bizpa.net/株式会社ビズパ)に掲載企業登録＋媒体15303公開済(2026-10-21・内藤紹介)。アカウント・スクリプト
metadata:
  node_type: memory
  type: project
  originSessionId: 261aa708-2033-4cc9-8ca1-21837e64735d
  modified: 2026-11-02T06:03:01.255Z
---

# 学会協賛ナビ × アドクロ(bizpa.net) 掲載（2026-10-21 完了）

内藤真一郎さんが Messenger で紹介（「メディアレーダーと似たサイト」）。[[project-gakkai-media-radar-listing]] と同じ型で実施。

- **掲載企業アカウント**: 株式会社オージャスト / ログインID `hospital@orgiast.jp` / パスワードは `学会協賛メディア/media-kit-node/.env.local` の `BIZPA_LOGIN_ID` / `BIZPA_PASSWORD`。ログイン https://pub.bizpa.net/publisher/ 。**無料プラン**（plan_type=4。通常プランは1リード3,000〜4,000円・月予算5万〜・最低6か月なので勝手に上げない）。メール認証は送信直後に自動で完了した。
- **媒体**: media_id **15303**「学会協賛ナビ（医学会・研究会 協賛／出展 お取次ぎ）」公開中。公開ページ https://bizpa.net/media/15303/ 。カテゴリ=協賛/イベント出展/ニッチメディア、タグ=医者/BtoB/経営者、最低価格10万円。メイン画像=img/ai2-hero.jpg を960x640化、DL資料=media-kit-2026-08.pdf。プラン・料金タブは 2026-10-22 に3行（企業ブース出展10〜50万円／ランチョン50〜300万円／広告数万〜数十万円）＋料金説明を保存済み。公開ページでは金額は会員向けに「詳細をチェック」で隠れ、プラン名のみ表示される仕様。
- **スクリプト**（media-kit-node/、Codex 実装）: `bizpa-register.mjs`(登録) / `bizpa-explore.mjs [url]`(ログイン＋フォームダンプ) / `bizpa-media.mjs [--save] [--url 編集URL]`(基本情報、文面=`bizpa-listing.json`) / `bizpa-media-tabs.mjs [--save]`(画像・資料・コメント・FAQ) / `bizpa-plan.mjs [--save]`(プラン・料金。jexcel はセル内エディタだと全角括弧より前が落ちるため `.jspreadsheet.setValue(td,text)` を使う) / `bizpa-publish.mjs [--go]`(公開切替)。Cloudflare なし、headed Chrome で通る。
- 通知は hospital@orgiast.jp 宛。2026-10-22 に `MediaRadarRelay.gs` を2ソース対応（media-radar.jp + bizpa.net）に修正・clasp push 済。**bizpa の通知も Discord DM に来る**。詳細な根本原因は [[project-gakkai-media-radar-listing]] の通知導線を参照。

## 実績と内藤報告（2026-11-02）
- リード: 10/30 株式会社うるる(自社利用)・11/02 株式会社産案(広告代理店)。どちらも資料DL・未開示・課金対象外。メディアレーダーは約8週で DL 1件。数字の取り方 = `bizpa-explore.mjs https://pub.bizpa.net/publisher/message/list/`（会社名一覧）と `/publisher/report/daily/`。
- 報告シート = Doc「2026-12-03 内藤顧問MTG 第3回｜進捗報告＆相談シート」`181o_RSFxBqsTsfVu-7tU4FU3VRqlgNQKwBphxJH6y4o`（顧問MTGフォルダ `1jRWIR-_P8hrmHpohYCe-bbFFRUb2xGE7`、12/3 17:00「G:内藤さん」予定に添付済み）。数字は 11/02 時点 → **MTG前日に上の2画面で最新化する**。

**How to apply:** 媒体資料を更新したら DL資料タブで差し替え。文面変更は bizpa-listing.json → `bizpa-media.mjs --url https://pub.bizpa.net/publisher/media/15303/edit/ --save`。
