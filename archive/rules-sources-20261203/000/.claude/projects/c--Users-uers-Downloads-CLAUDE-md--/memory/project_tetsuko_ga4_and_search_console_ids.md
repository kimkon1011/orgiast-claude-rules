---
name: project-tetsuko-ga4-and-search-console-ids
description: TETSUKO(tetsuko.co.jp)と東邦鋼業の GA4 / Search Console の確定ID一覧
metadata:
  type: project
---

2026-09-15 に DWD impersonate で全量照会して確定（推測でなく API 実測値）。

**TETSUKO（tetsuko.co.jp）**
- GA アカウント: `tetsuko` / accounts/44647549
- プロパティ: `テツコ - GA4` / properties/279040608
- 測定ID: **`G-1HZHDD29S2`** / ストリームURL `http://tetsuko.co.jp`（http のまま・要更新）
- 直近30日: アクティブユーザー 1,021 / セッション 1,237 / 表示回数 1,471 ＝**計測は生きている**
- Search Console: `https://tetsuko.co.jp/`（URLプレフィックス型・kim=オーナー）と `http://tetsuko.co.jp/`（siteFullUser）の2本が併存
- 旧 `UA-44647549-1` は**同じアカウント番号** 44647549。UA と GA4 が同居していた＝これが「既存プロパティ」を見つける決め手になった
- GTM コンテナ `GTM-KBC4TFM` 内の GA4 タグもこのプロパティ

**東邦鋼業（toho-kogyo.com）— 別物なので混同禁止**
- アカウント `東邦鋼業` / accounts/32240908 / プロパティ properties/278904354
- 測定ID `G-GL1EVS6L2Q`（GTM コンテナ `GTM-P5PHHSJC` 経由）/ 直近30日 1,032 ユーザー

**注意**: tetsuko.co.jp の本番HTMLには計測タグが1件も無い（curl 実測）のに GA4 にはデータが流れている。別経路（旧サイト/サブページ/別ドメイン）から同じ測定IDで送信されている可能性があるので、新サイトにタグを入れる際は二重計測に注意。

権限: genbateam.toho@gmail.com は GA4=編集者 / Search Console=フル を付与済み（2026-09-15）。SC の「ユーザーを追加」ダイアログでは**オーナーを選べない仕様**（オーナーは所有権の確認経由）だが、サイトマップ送信はフルで可能なので実務上は足りる。関連: [[feedback-api-list-is-permission-scoped-not-exhaustive]]
