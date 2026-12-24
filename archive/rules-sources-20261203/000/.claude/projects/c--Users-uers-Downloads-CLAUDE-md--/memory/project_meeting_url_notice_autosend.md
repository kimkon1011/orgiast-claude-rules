---
name: project_meeting_url_notice_autosend
description: 打合せの「会議URLのご案内」「前日リマインド」は固定文面に限り自動送信可（kim 2026-11-12 承認A）。tools/meeting-url-notice.mjs の設計と実データで判明した宛先判定の罠
metadata:
  node_type: memory
  type: project
  originSessionId: e7f3465f-58b5-4f27-b097-59bf0e06ce0a
  modified: 2026-11-12T08:01:01.307Z
---

kim 2026-11-12 承認（A）: 社外打合せの「【会議URLのご案内】」と「【リマインド】明日…」の2種だけは、固定テンプレート文面なら1通ごとの kim 承認なしで自動送信してよい（組織指示11の例外）。重複チェック・送信後 in:sent 読み戻し・1回5通上限・毎日の送付一覧報告が条件。

**Why:** 11/10 日研トータルソーシング様が当日不参加（URL は 10/29 送付済みだが前日リマインド無し・返信無しに誰も気付かず）。10/19 Nico 様も同型。岩谷マテリアル様は URL 案内が下書きのまま3日放置。澤山さん「社長一人に頼む形で送付が遅れるのが課題」。kim は 11/11 に澤山さんへ「決まっているものはすべて自動で送る設定に今日中に」と約束。

**How to apply:**
- ツール: tools/meeting-url-notice.mjs（作業ツリー C:/Users/uers/.claude/wt-meeting-url-notice, ブランチ feat/meeting-url-notice-wt。元コミット ec6a3665）。15分ごと巡回・前日10:00以降リマインド・初回送付24h以内はリマインド省略。
- Claude セッション内の送信は mail-send-approval-gate が全文提示＋承認を要求する（A は未反映）。無人ジョブは hook を通らないが gmail-draft.mjs --send 内の send-context 承認マーカーが必要。
- 宛先判定の罠（実データ）: (1) calendar-notification@google.com を拾う (2) 参加者の gmail.com は社外パートナー/社員のことがある（鹿沼ケーブルテレビ様: uhwgmw@gmail.com=外部ディレクター早川さん、顧客は ogawa@bc9.jp）(3) URL は seisaku-team 以外（早川さん gmail、satou@ グループ）から送られていることがある→ Meet コードで受信箱全体を検索して判定 (4) 顧客が参加者なら Google 招待で初回案内済み (5) 訪問・設営・本番・面接は対象外。
- 宛先不明の予定は担当者（Reブース=澤山さん Discord ID 958259895327686656、Bot DM 可）に聞く。

関連: [[feedback_discord_group_dm_send_via_post_ps1]]
