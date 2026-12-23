---
count: 2
name: feedback-chase-outsourcer-acceptance-and-reassign
description: 外注に依頼を出したら、Claude が受諾・着手を追いかける。断り・納期NG・未着手が分かったら 管理者 に聞く前に即座に代替をアサインする（パートナー登録者へ並行打診）
metadata:
  node_type: memory
  type: feedback
  originSessionId: edb4d88d-c037-41c4-81e0-321624c111b9
  modified: 2026-10-28T10:35:47.286Z
---

外注（パースデザイナー等）に依頼を送ったら、そこで終わりにしない。Claude が返信と着手状況を追いかける。

- 送った当日中と翌朝に、依頼したチャンネル（Discord「山田さん（デザイナー）×オージャスト」など）を list_messages で確認する
- 断り・納期NG・費用の再交渉・未着手のどれかが分かったら、その時点で代替をアサインする。候補は「イベントアサインリスト（2024年開催分～）」（1lrJubEaMIhmNETQErh88xaEXYdZnHQpP_OlcW32AEH0）の過去の打診タブで ○ や ◎・一軍 が付いた人。seisaku-team@ から個別に打診し、先着で決める
- 打診の締切は、20%バッファを入れた最終締切から逆算して当日〜翌日昼にする（[[feedback-buffer-20pct-all-work]]）

**Why:** 2026-10-28、GridBeyond 様のパースを山田さおりさんに依頼した。10/28 12:38 に「10/30 のラフは無理、費用も見直したい」と返信が来ていたが、管理者 に「返答来た？」と聞かれるまで Claude は確認していなかった。管理者 の指示は「そういう追いかけもしてほしい。着手していなければすぐ他の人をアサインしないと間に合わない」。

**How to apply:** 外注への依頼を送ったら、そのターンのうちに確認の予定を立てる。断りが来たら、山田さん本人への返信（取り下げと、費用相談は 管理者 から行う旨）と代替の打診を同じターンで行う。関連: [[reference-perse-designer-yamada-saori]]
