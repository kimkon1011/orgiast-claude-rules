---
name: invoice-payment-chase
description: 請求書を発行・送付したら、入金確認まで追いかける。「請求書を出した」「請求書を送った」「入金確認して」「振り込まれたか見て」「未入金を催促して」「払ってない人に連絡して」「立替精算を回収」など、請求・立替精算・割り勘の回収に関わる依頼では必ず使う。請求書を作成・送付した作業の完了時にも、Claude から自発的にこのスキルで台帳登録まで行う。
---

# 請求書 → 入金確認 → 個別催促（kim 2026-10-29 指示）

請求書を発行したら、**入金が確認できるまで Claude が追いかける**。kim に「入金されたか見て」と言わせない。

## 絶対ルール
- **催促は必ず個別メッセージ（1対1）で送る。グループには送らない**（2026-10-29 グループに送って取り消した実害。未払いを他メンバーの前で晒さない）。
- 本文の冒頭で **「キムコンに代わって Claude Code（AIアシスタント）が入金確認をしてご連絡しています」** と名乗る。
- 「行き違いでしたらごめんなさい！」を必ず添える（銀行明細の同期遅れがあるため）。
- 送った本文は全文をチャットに表示する（feedback_show_sent_content_in_chat）。
- 入金の判定は freee の銀行明細だけで行う。相手の「振り込みました」発言は参考情報で、消し込みの根拠にしない。

## 1. 請求書を発行・送付したら台帳に登録
台帳: `C:/Users/uers/.claude/invoice-chase/ledger.json`（`invoices[]` に1請求1行）

| キー | 内容 |
|---|---|
| `no` / `title` | 請求書番号・件名 |
| `company` / `person` | 請求先の会社名・担当者名 |
| `amount` | 請求額（税込・円・整数） |
| `issued` / `due` | 発行日・支払期限（YYYY-MM-DD） |
| `payerKana` | 振込名義に出そうなカナ（会社名の略カナ＋個人姓カナ。例 `["ワリス","ヨネクラ"]`。「カ）」「（カ」は付けない） |
| `channel` | 催促の送り先。`{type:"messenger", name:"表示名", threadId:"(分かれば)"}` / LINE・メールの場合は type を変える |
| `status` / `paidDate` / `reminders` | `unpaid` / null / `[]` で登録 |

請求先一覧は請求書フォルダ（Drive）のファイル名 `請求書_<番号>_<会社>_<氏名>様` から起こす。

## 2. 入金確認
```
node C:/Users/uers/.claude/skills/invoice-payment-chase/scripts/check-deposits.mjs
```
- freee の全銀行口座の入金明細を発行日〜今日で取り、**金額一致＋振込名義に payerKana を含む**ものを消し込み、台帳を更新する。
- 「金額一致・名義不一致」は自動で消し込まず「要確認」と出る → 個人名義・親会社名義の可能性を kim に1行で確認。
- 出力の「freee 明細の最新日付」が今日より2日以上古い場合は、同期遅れとして催促を見送る。

## 3. 催促（個別メッセージ）
本文テンプレ（Messenger）:
```
<姓>さん
お疲れさまです！<日付> <件名>の件で、キムコンに代わって Claude Code（AIアシスタント）が入金確認をしてご連絡しています🙏

<姓>さんの分（¥<金額>）のご入金がまだ確認できていなかったので、お手すきの際にお振込みをお願いできますか？（お支払期限 <M/D>）

【お振込先】PayPay銀行 ビジネス営業部（005）普通 1092408 カ）オージャスト
請求書: <請求書フォルダURL>

行き違いでしたらごめんなさい！
```
送信（本文はファイルで渡す。必ず `--dry-run` → 本送信の順）:
```
node C:/Users/uers/.claude/skills/invoice-payment-chase/scripts/messenger-dm.mjs --name "<表示名>" [--thread <id>] --body-file <txt> --dry-run
node C:/Users/uers/.claude/skills/invoice-payment-chase/scripts/messenger-dm.mjs --name "<表示名>" [--thread <id>] --body-file <txt>
```
- 宛先ヘッダが本人でない・グループに見える・入力の読み戻しが不一致・送信後に本文が見えない、のどれかで exit 1（送らない）。
- 送ったら台帳の `reminders` に日付を追記、成功時の `threadId` も保存。
- ログイン切れ（exit 2 / ログイン画面）なら `node C:/Users/uers/.claude/nightly-repo/tools/messenger-watch.mjs --login` の経路で再ログイン（kim の手作業はログイン1回のみ）。

## 4. 追いかけ（定期実行）
- 毎朝の定期ジョブ（`scripts/daily-chase.mjs`、Windows タスク `InvoicePaymentChase`）が 2 を実行し、
  - 期限超過・前回催促から3日以上・自動催促3回未満 → 3 の本文で個別催促を自動送信
  - 入金を検知 → kim に「入金確認: <会社> <氏名>様 ¥<金額>」を Discord DM（notify-kim）
  - 自動催促3回でも未入金 → kim に判断依頼（電話・別経路）
- 期限前の催促は kim の指示があった時だけ（今回 2026-10-29 は kim 指示で期限前に送付）。

## 5. 完了報告
請求先ごとの検証表（請求先・金額・入金日 or 未入金・催促回数）で出す。
