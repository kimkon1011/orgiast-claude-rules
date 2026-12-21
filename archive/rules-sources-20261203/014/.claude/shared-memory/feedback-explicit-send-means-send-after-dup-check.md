---
status: PROMOTE
count: 9
name: feedback-explicit-send-means-send-after-dup-check
description: user が「送って」と直接指示したら、重複チェックを通ったものは止めずに送信・読み戻しまで完了する。似た内容を既に送っている相手だけは止める
metadata:
  node_type: memory
  type: feedback
  originSessionId: 40a581a0-743d-431b-8bf7-aaa410a8a9b7
  modified: 2026-10-27T06:24:53.466Z
---

user から「送って」「送信まで完了させて」と直接指示があったら、それを送信承認として扱い、確認待ちで止めずに最後まで送る（送信→送信済みフォルダ・エラーメールの読み戻しまで）。ただし**送る前に必ず重複チェック**をし、同じような内容を既に送っている相手は送らずに止めて報告する。判定は宛先ごとに行い、未送信の相手には送る。

重複チェックの範囲（2026-10-25 の実例で必要だった分）:
- 件名一致だけでは足りない。宛先ごと（To/Cc/Bcc）＋内容語（展示会名・お礼・ご挨拶）で、関係する全メールボックスの送信済みを、起点日（例: 会期初日）以降で検索する
- 名刺の読み取り誤りを人が直して送っている場合がある（algooge→algoage、wamu-sr→wamu-gr）。アドレスの完全一致に加えて、同じ会社・同じ人への送信がないかドメインと氏名でも見る
- DWD で読めないメールボックス（sawayama@ は group、eigyou@ は unauthorized_client）は「未照会」と明記する

**Why:** 2026-10-25 cr 指示「既に同じような文章を送っていないかチェックして、問題なければ送って。今回は送信まで完了。直接送ってと指定があった場合は止めないで最後まで送るルールに。ただし一度同じような内容を送っている場合はとめること」。実際に、メディカルジャパン東京の59社のうち57社には 10/23 に別経路で「メディカルジャパン東京 ご挨拶のお礼」が送信済みだった（件名一致だけのチェックでは見落としていた）。止めて、未送信の2社（システムギア・高林産業）だけ送った。

**How to apply:** 送信キットの dry-run を通すだけで済ませず、上の広い重複チェックを毎回行う（実装例: `~/.claude/mj-followup-20261023/dupcheck.mjs`、宛先を絞るのは `send.mjs --only`）。重複で止めた相手は件名・日時・送信元を一覧で報告する。関連 [[feedback-no-prices-in-first-outreach]] [[project-unreplied-reply-sweep]]

- 2026-10-27 追記（SMART ENERGY WEEK 下書き整理）: 展示会お礼は **mkanau@ から seisaku-team@ を Cc で送られていた**ため、seisaku-team@ の in:sent だけでは送信済みを見落とす。Cc の受信コピー（to:/cc:<ドメイン> -in:draft）も送信済みとして数える。`gmail-draft.mjs --send` の整合チェックは「既にやり取りがある相手への初回挨拶」を block（古い下書き）で止める＝送らず削除が正解。道具は `~/.claude/draft-cleanup-20261027/`（audit→classify→domaincheck→apply、全下書き本文のバックアップ audit.json）

## 索引の要約
- 直接指示なら止めず送信・読み戻しまで。似た内容を既に送った相手だけ止める。件名一致だけでなく宛先/To-Cc-Bcc/内容語/全メールボックスで見る（cr 2026-10-25）
