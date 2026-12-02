---
name: project-origuchi-payment-auto-update
description: "折口様紹介案件の月次チェック（tools/origuchi-referral-monthly.mjs, PR #952）。毎月1回 freee照合→紹介料支払記録タブ更新→岩岡様宛Gmail下書き(kim@)→kimへDiscord DM。シート構造の罠あり"
metadata:
  node_type: memory
  type: project
  originSessionId: b67f50b0-8c5a-46af-9956-937ffb3d548d
  modified: 2026-10-21T11:42:05.698Z
---

# 折口様紹介案件の月次チェック（2026-10-21 構築・PR #952）

kim 依頼（2026-10-21）: 「このシートを1ヶ月に1回チェック・更新して岩岡さんにメールで送る。送る前に下書きに入れて kim に Discord で知らせる」。

- 実体: `tools/origuchi-referral-monthly.mjs`（orgiast-claude-rules）。日次ループ `cost-improve-loop.mjs` から月1回（マーカー `~/.claude/origuchi-referral-monthly.json`）。`--dry-run` / `--force` あり。初回本番 2026-11-01。
- 下書き: kim@orgiast.jp の Gmail（tools/gmail-draft.mjs、送信機能なし）→ 宛先 iwaoka@broadcapitalpartners.com（ブロードキャピタル・パートナーズ 岩岡様）。請求書送付先は経理 keiri2@orgiast.jp と明記。当社の未払い等の社内事情はメールに書かず DM のみ。入金日から90日以上の古いアプローチ案件はメールから除外し DM に列挙。
- 支払元: freee 取引先「株式会社サイバーアシスト」(partner_id 117417637)。折口氏側の請求書は岩岡様が送る（メール or LINE）。**LINE で kim に直接届いた請求書は経理に回らず未払いになる**（2026-09-09 付 301,816円で実害。10/21 岩岡様が経理へ再送）。木下さんの支払基準 = シートで「納品完了」かつ紹介料一致。

## シート構造（罠）
- 「REブース100億円計画」(1q1qM9cwtCX4W-E_ONyJZqWgfOCvmY83Axwqf_LLbwtA) の「折口様紹介案件」タブ B2 は `QUERY(IMPORTRANGE(案件一覧 14RC6og1…), … WHERE Col37 like '%折口%')`。**B〜I・J〜L・P〜R は数式。直接書くと #REF!**（2026-10-21 に一度起こした）。
- 紹介先の修正は元の「案件一覧」AK列（案件ルート）で行う。J〜L は「紹介料支払記録」タブ（見積書URLキー）から VLOOKUP。R列=売上合計（P ご入金済み＋Q 残金）。
- 2026-10-21: 日本通信ネットワーク/Nico/エネフォワード/優正工業/インター・ドメイン は折口様紹介ではない（kim）→ AK「要確認」。スマートエイト(案件一覧201行, 旧表示サイバーリンクス)は折口様紹介・提案中。

関連: [[project-orgiast-advisor-context]] [[reference-freee-query-tool]]
