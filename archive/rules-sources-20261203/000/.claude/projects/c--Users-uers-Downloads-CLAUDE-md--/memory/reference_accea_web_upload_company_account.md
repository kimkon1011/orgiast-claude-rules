---
name: reference-accea-web-upload-company-account
description: アクセアはオージャストの既存会員（売掛）。入稿は社内マニュアル p0695「アクセア入稿方法（印刷関係）」の会社アカウントで Web 入稿する。新規会員登録・ゲスト注文・店頭払いを探さない
metadata:
  node_type: memory
  type: reference
  originSessionId: acf493cf-44f8-4fcf-9257-2c5d8787c09d
  modified: 2026-10-28T12:12:36.432Z
---

アクセアへの印刷入稿は、社内マニュアル（Growi）p0695「アクセア入稿方法（印刷関係）」が正本。`node tools/growi-manual.mjs get p0695` で読む。
- 会社アカウントで Web 入稿（ログイン情報はマニュアルに記載）。支払いは（PAID）請求書払い＝売掛
- 入稿タイトルは「プロジェクトコード＋件名＋内容＋（入稿者名）」
- 配送なら担当・作業店舗は新宿南口店、店頭受け取りなら受け取り店舗を担当・作業店舗にする
- 入稿後はアクセアに電話で入稿完了を確認するのがマニュアルの決まり。営業担当は新宿東南口店 渡邊様

**Why:** 2026-10-28、エイト様チラシ300部の入稿で、マニュアルを見ずに seisaku-team@ の Gmail だけで「アカウント無し」と判断し、ゲスト注文や ACCEA EXPRESS の新規会員登録を試みて画像認証で止まった。kim「アクセアはもともと会員です。マニュアル見て」。

**How to apply:** 印刷・入稿の依頼では、最初に `growi-manual.mjs search アクセア`（キンコーズは p3987）で手順とアカウントを確認してから着手する。[[feedback-prove-necessity-before-asking-user]] の「会社情報・手順は聞く前にマニュアル検索」の具体例。
