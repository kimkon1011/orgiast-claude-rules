---
name: project-toho-card-4810-cafe-misuse
description: 東邦鋼業カード末尾4810でカフェのドッグフード(Plaiaden)を誤購入→オージャストfreeeに役員借入金立替で登録済み、東邦は野村(=kim)給与から相殺(2026-10-16)
metadata:
  node_type: memory
  type: project
  originSessionId: ece0546c-fb16-4541-be23-7be10ec51cdc
  modified: 2026-11-05T07:17:27.335Z
---

2026-08-20 Plaiaden（プレイアーデン, plaiaden.com）でカフェ用ドッグフード 4,543円/12,947円 を **東邦鋼業カード Visa末尾4810** で購入（Amazon Pay 名義 岩本里音、届け先 CAFE212、注文メールは web23@ グループ宛で seisaku-team@ に届く。kim@/Yahoo には無い）。

- freee(オージャスト 11975741) 登録済み: deal 3845505924 / 3845505949、仕入高 934547297・課対仕入10%(136)・部門カフェ 3451511・決済 役員借入金 934547377、取引先 Plaiaden 126084685（新規作成）。
- 東邦側は「野村（=kim）の給与から相殺」を わきさん へ伝える指示。わきさんは Discord に居ない。カフェ／経理系 Discord チャンネルは claude.ai コネクタも ClaudeInboxBridge Bot も 403 なので、連絡文は kim が貼る運用になった。

- 「わきさん」の漢字は **和気さん**（kim 2026-10-17）。
- 和気さんへは kim 指示で LINE（2026-10-17）。Claude からの送信経路なし: 公式アカウント「オージャスト金(読取専用)」は送信コード無し・トークンもローカルに無い（aujust-sales-automation の .env.vercel-pull は空）。送れても bot 名義になる。PC版LINEは UIA でテキストが取れない。このため本文を kim に渡して貼ってもらった。

**Why:** Amazon Pay に4810が登録されたままだと再発する。
**How to apply:** 東邦カード4810の明細でカフェ・オージャスト系の購入が出たら同じ処理（オージャスト側は役員借入金立替、東邦側は給与相殺）。**Amazon Pay の4810登録は削除しない（kim 2026-10-17「使うから」）**。注意喚起は「カフェの買い物に4810を選ばない」だけにする。関連 [[reference-freee-query-tool]] [[project-expense-leak-check-weekly]]
- 2026-11-05 再発(2件目): Amazon で消火器・テーブルクロス・LEDUPライト・ヤギミルク・ココア・抹茶・海洋深層水・ウィンドウロックが4810で決済。購買依頼シート(1Uu0bdtI…「購買依頼フォーム」タブ, 2026/3/31〜11/4)照合で **対応者はすべて茂木美香子**（消火器=row2564 依頼吉村日和/窓ロック=row2544 依頼井上桃佳/テーブルクロス=row2541 依頼百瀬かなう）。ヤギミルク(9/19注文)・ココア/抹茶(9/22注文)・海洋深層水・LEDUPライトは**シートに記録なし＝アプリ外の直接購入**。会社Amazonの注文メールは web23@ グループ宛で `tools/gmail-search.mjs`(seisaku-team@)で引ける。注文確認メールにはカード番号も届け先氏名も載らないので、カード特定は明細の日付・金額照合が要る。
- 2026-11-05 15:08: kim 指示で茂木さんへ注意喚起を Bot 代筆DMで送信済み（`tools/discord-dm.mjs "茂木美香子"`、ClaudeInboxBridge、DM channel 1563542644616073378、msg 1567782710364217396、読み戻し一致）。UIA 経路は kim 操作中で focus unavailable×2。読み戻しは claude.ai Discord コネクタだと 403 なので notify-kim.mjs の resolveDiscordBotToken で GET する。
- 2026-11-05 kim 回答: アプリ外の5品（ヤギミルク・ココア・抹茶・海洋深層水・LEDUPライト）は **kim 本人の購入**なので購入者の特定は不要。4810で払った分は **東邦鋼業からオージャストへ請求が来る**方式（今回は freee 役員借入金立替＋給与相殺をしない）。請求書が届いたら通常の仕入として処理する。
- 2026-10-23: 相殺依頼を連携bot の broadcast で送ったが、届いたのは kim 本人（和気さんは bot の友だちではない）。kim の個人 LINE から和気さんへ転送を依頼済み。届いたかは未確認（2026-11-05 時点）。[[feedback-follower-count-is-not-identity]]
