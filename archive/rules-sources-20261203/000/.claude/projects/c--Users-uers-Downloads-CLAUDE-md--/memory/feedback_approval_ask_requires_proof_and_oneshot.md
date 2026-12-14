---
name: feedback-approval-ask-requires-proof-and-oneshot
description: user に生体承認(Windows Hello)・ボタン操作を頼む前に、AI側の代替経路を全部試した証拠と「この1回で以後ゼロ」の設計を揃える。ショートカットが動かない・ログ無しを確認せず「やった」を信じない
metadata:
  node_type: memory
  type: feedback
  originSessionId: e7adb535-d0fe-4415-86d4-147f79e8c740
  modified: 2026-11-17T07:25:06.610Z
---

2026-11-17 kim 指摘「AIでできるのに、なぜユーザーに依頼したのか？ルール違反」。1Password の Windows Hello 承認を kim に頼んだ件。

**原因（型）**: ①承認は `op` を呼ぶ子プロセスごとに必要で、1回の承認画面を「承認して」と頼めば終わると見積もった（設計上、承認待ち→金庫作成→合鍵作成と複数 op が走り、各所で再要求されうる）。②頼む前に AI 側代替（1Password.com の Web 画面を pw-agent の CDP で操作して Service Account を作る／ログイン済み op セッションの再利用／承認プロンプトの UI Automation）を実測せずに「承認が必要」と断定した。③kim の「やった」に対し、ログ・トークン・moved.csv の有無を実測せず返事し、デスクトップ .cmd が動かない原因（Start-Process でも即終了）を放置した。④失敗理由を握りつぶす実装（SafeError で stderr 全捨て）で、承認後の失敗原因が見えなかった。

**Why:** kim の手間は最上位コスト。生体承認は人にしかできない可能性が高いが、「頼む回数を1回に固定し、頼む前に AI 代替を試した記録を示し、頼んだ後は動いたことを実測で確認する」ことが責務。

**How to apply:**
- 承認・ログイン・ボタン操作を user に頼む前に、試した代替経路と結果を「手間監査:」に最低3経路書く（未試行なら先に試す）。
- 頼むのは「1回で以後ゼロ」になる設計のときだけ。毎回承認が要る設計（desktop 連携の op を多数回呼ぶ等）は先に合鍵(Service Account)化してから頼む。
- user が「やった」と言ったら、必ず結果ファイル・ログ・プロセスで実測してから返す。無ければ「動いていない」と自分から言う。
- ラッパー実装は失敗理由（秘匿値を含まない stderr 先頭）をログに残す。握りつぶさない。
- ダブルクリック .cmd を渡す前に、自分で Start-Process して動くことを確認する。

関連: [[feedback_never_handoff_doable_work]] [[feedback_prove_necessity_before_asking_user]] [[project_compromised_password_triage]]
