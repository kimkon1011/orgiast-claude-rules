---
name: reference-officestation-attendance-login
description: オフィスステーション勤怠のログイン不可（入社日まで開けません／有効期限切れ）の原因と、Claude が管理画面を読み取り確認する経路
metadata:
  node_type: memory
  type: reference
  originSessionId: ecee5144-2042-4e41-8e24-1810e3cdba00
  modified: 2026-11-04T00:08:51.291Z
---

勤怠システム = オフィスステーション勤怠（KING OF TIME 系）。管理画面 https://attendance.officestation.jp/admin に「従業員登録専用」ID（Doc 1eT5pZIDm2x4jHCtfZcVG5plDqIOO4KYgP9z7WZRCO_I）で Playwright（nightly-repo の playwright-core + channel chrome）ログインし、設定→従業員設定→「表示」で入社年月日・パスワード最終更新・メール検証を読める。

- 打刻画面（Myレコーダー、スマホ専用 /independent/recorder2/personal）は**入社日当日から**使える。それより前は「入社日まで開けません」
- タイムレコーダーURL送信メールのパスワード設定リンクは**送信から24時間**で期限切れ。登録時に設定したパスワードがあればリンクは不要
- 2026-11-04 トライアル佐藤友香さん（ID eadrge3183、入社日 11/04）で実測。Growi「勤怠システムで従業員登録をする」に入社日・24時間・リセット手順を追記済み

**How to apply:** トライアル・新人から勤怠ログインの問い合わせが来たら、まず管理画面で入社年月日とパスワード最終更新日時を読んでから答える。
