---
name: reference-web-inquiry-form-sheet
description: orgiast.jp の Web お問い合わせフォームの回答は Gmail に本文が残らず、シート「お問い合わせ（回答）」(1AZVagLiJ4kz3CGyvzXFGuRFM3HFmqhQym5Ts8NIa244) の「フォームの回答 1」タブにだけ入る
metadata:
  node_type: memory
  type: reference
  originSessionId: 8608bf3c-7d34-48e6-a584-d0e990e83fce
  modified: 2026-10-28T09:17:01.429Z
---

kim が「下記の返信対応を」と社外の問い合わせ文を貼ってきて、Gmail（kim@・seisaku-team@）で探しても見つからない場合は、Web フォーム経由の可能性が高い。本文はシート「お問い合わせ（回答）」の「フォームの回答 1」タブにある（ID `1AZVagLiJ4kz3CGyvzXFGuRFM3HFmqhQym5Ts8NIa244`）。Gmail に届くのは「"お問い合わせ（回答）" が更新されました」という通知だけ。

- 列: A 日時 / B 氏名 / C メール(旧) / D 電話 / E 内容 / F 会社名 / H メールアドレス / M 対応状況 / N 備考 / O 年 / P 月 / Q 営業担当
- 末尾は 3100 行台（2026-10 時点）。`A3050:F3149` のように後ろの範囲を get_values で読む
- 「社長に転送済み」の行は kim が対応する。営業担当（Q列）が別にいる場合、その人が既に返信していないかも照会する

**Why:** 2026-10-28 日本コンベンションサービス 中野様（EXPO INDEX 問い合わせ）の件で、Gmail だけを探して「元メールなし」と書きかけた。実際はフォーム回答シートの 3102 行目にあった。
**How to apply:** 社外からの問い合わせへの返信を頼まれたら、Gmail 検索と並行してこのシートの末尾を読む。[[reference-seisaku-team-gmail-draft-route]]
