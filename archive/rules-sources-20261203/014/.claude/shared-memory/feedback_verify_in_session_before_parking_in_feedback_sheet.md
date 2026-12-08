---
name: feedback-verify-in-session-before-parking-in-feedback-sheet
description: デプロイまで終えた機能の疎通検証を「後でやる」とFBシートへ残すと、拾われるまで日数が空きkimの確認手間も発生する。実装セッション内で検証まで終わらせる（2026-09-20 承認フォールバック経路で実測）
metadata:
  type: feedback
---

# デプロイ済み機能の検証をFBシートに残さず、同じセッションで疎通まで終わらせる

**事例 (fb-verify-1789024703455)**: 2026-09-10 のセッションは master ダイアログの承認フォールバック受け口 `submitFeedbackDialog` を実装し本番デプロイ(@41)まで完璧に済ませたが、実ブラウザ fetch POST による疎通テストは「kim の Claude が後で検証。後で done にする」と不具合要望シートへ1行残してセッションを閉じた。結果: ①FB行の作成自体に kim がダイアログ送信を1回手作業で行った ②検証は 2026-09-20 の auto-session がようやく実施（10日遊休）③検証は Playwright 実 Chrome の fetch POST 30秒で完了=当日十分できた。

**Why:**
- デプロイ直後が一番検証コストが低い（差分・ context が手元にある）。セッションを跨ぐと FB シート→next-session.md→自動セッションという長い伝達経路に入り、拾われるまでの日数と、途中の kim の目視確認コストが乗る。
- 「後で kim の Claude が」は手渡し先として曖昧。次セッションが確実に拾う経路（next-session.md 残TODO先頭）を指定しない限り、ただの積み残しになる。

**How to apply:**
- 実装+デプロイで閉じるセッションは、疎通テスト（API なら実 fetch、UI なら Playwright 実描画）まで同一セッションで行う。時間が足りない見込みなら最初から検証を別セッションの目的として next-session.md に明示的に置く。
- 「検証を後回しにする」判断をした瞬間、それは手渡しである。手渡し判定に「未来の自分/自動セッション」も含めて数える。

関連: [[feedback-execute-verify-before-done]] [[feedback-handoff-regret-root-cause-every-time]] [[project-booth-production-app]]
