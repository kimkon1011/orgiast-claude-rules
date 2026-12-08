---
name: feedback-gmail-contact-match-exclude-generic-domains
description: 会社ごとの最終やり取り日を Gmail で出す時は DRAFT と汎用ドメインを除き、from/to の会社ドメインで数える
metadata:
  node_type: memory
  type: feedback
  originSessionId: dcabe694-38b7-480d-bb86-d305473771b7
  modified: 2026-11-25T00:22:29.723Z
---

会社別の「最終やり取り日」を Gmail で判定するとき、社名検索だけだと、下書き（DRAFT）や他社宛てメール本文での社名言及を数えてしまう（Nico＝岩岡様宛て下書き）。また、委譲先が google.com などを会社ドメインとして拾い、Drive 共有通知1通で20社以上が「0日」になった（2026-11-25、deepseek で2回とも不合格）。

**Why:** 営業棚卸しの「しばらく連絡していない先」が、全件「履歴なし」や全件「直近あり」に振れて使えなくなる。

**How to apply:**
- 相手ドメインは案件一覧マスターや見積の相手メールから取る。
- google.com・gmail.com・freee・tactiq・orgiast.jp などの汎用ドメインは除く。
- DRAFT は除き、SENT か INBOX だけ数える。from か to に会社ドメインを含むものだけを数える。
- 4社ほど手で突き合わせてから全件を処理する。
- この種の判定ロジックは cheap-code（deepseek）でなく Codex に任せる。

関連: [[feedback-codex-do-cheap-first-unreliable-for-design]]

## 索引の要約
- deepseek が google.com を会社ドメイン扱い（2026-11-25）
