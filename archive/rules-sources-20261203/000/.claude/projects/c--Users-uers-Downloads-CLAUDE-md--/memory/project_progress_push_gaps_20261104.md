---
name: project-progress-push-gaps-20261104
description: 「聞かなくても進捗が届く」仕組み（auto-progress watch・case-progress-digest・kim-inbox）は作ってあったが、他席の進捗が集まらない・承認待ちを落とす・案件IDが消える、の3つの欠落で kim に届かなかった（2026-11-04 Codex 調査・修正 PR を Codex に指示）
metadata:
  node_type: memory
  type: project
  originSessionId: 5aa8c54a-cfae-41cb-a023-0b25aa4adc93
  modified: 2026-11-09T10:19:00.175Z
---

2026-11-04、kim に「進捗どう？これを聞くこともユーザーの手間。以前から依頼しているのになぜ実装されないか」と言われた。仕組みが無かったわけではない（10/15 台帳・watch、10/26 永続的な定期報告の依頼、11/2 kim-inbox 配布、case-progress-digest 実装済み）。届かなかった原因は次の3つ。
1. 案件 watch の自動登録が kim-PC だけ（tools/case-handoff.mjs:113）。作業用008など他の席の kim-inbox はローカルに留まる（kim-inbox.mjs:132）。C0039 は作業用008が 11/3 に進めたが、11/4 朝の集約は 11/2 の内容のままだった
2. case-progress-digest.mjs:23 が「送って」待ちなどの承認待ちを拾わず、61 で変化なしなら終了する。11/3 に作られた確定メールの下書きは、約1日送られないまま止まっていた
3. notify-kim.mjs:212 の言い換えで案件IDが消え、kim-inbox.mjs:246 が本文を600字で切る。朝の項目は shownCount=0 で案件を特定できなかった

**追記 2026-11-09（kim が同じ文で再指摘）:** さらに3つ確定。④他席（kimko-PC 自動セッション）が作った送信承認待ちの下書き（山之内さん宛て r8498865080485339239）が引き継ぎ書の進捗ログにだけ書かれ、4日間 kim に届かなかった。承認待ちの正本は seisaku-team@ の Gmail 下書きなのに、それを集める仕組みが無い。⑤ next-session.md に書いた PR #1492 着地の引き継ぎが別セッションの書き直しで消え、close 前の case-handoff flush も exit 1 で次セッションが起動しなかった。⑥止まった約束の巡回が「なし」という中身の無い ask を kim に積んだ（ki-20261108034927-e24d）。修正指示は nightly-repo/.work/codex-progress-push-fix-v2.md（下書き収集・next-session の上書き防止・約束の無人実行・#1492 と #1621 の統合）。

**追加の実測（2026-11-09 セッション c6a31e7c・LEDUP 部品発注）**: kim が再び「進捗どう？」と聞いた。
- 朗報の info（パンズ 11/5「本日出荷・明日着」）は 11/6 21:01 に kim-inbox に入ったが、shownCount=0 のまま一度も表示されなかった。
- 一方、他件の「✅ check 達成」通知（source=auto-progress-done）が kind=ask・status=open のまま24件残っていた。1件あたり shownCount 850〜875 回表示され、表示枠を占領していた。→ 達成通知は ask ではなく info にし、1回表示したら seen にする必要がある。
- 応答末尾の「次に kim がすること: なし」が kim の判断待ちとして拾われ、「【要対応・kim の判断待ち 2日】なし」という中身のない ask が作られた。
- 同じ1件の台帳行が、応答の書き直しのたびに再登録された（superseded 6件＋done 1件）。kim-inbox にも同じ件の「未達」ask が5件並んだ。
- check は発注スレッドだけを見ており、返信が来た照会スレッドを拾えなかった（後で別の手で両スレッドに修正済み）。check の120秒タイムアウトも1回発生した。
- この件の9件は c6a31e7c が answer/seen で閉じた。他件の「達成」ask 24件は未処理（修正担当のセッションで扱う）。

**Why:** 仕組みを作ったところで完了扱いにし、kim が実際に受け取った中身（案件ID・承認待ち・他席の更新）を読み戻して確かめなかった。

**How to apply:** 修正の指示書は nightly-repo/.work/codex-progress-push-fix.md（A: digest が承認待ちを毎回出す、B: 言い換えをやめる、C: kim-inbox で全席から集めて分割する、D: 受け取り席でも watch を登録する）。PR がマージされたら、翌朝の kim-inbox の実物（ki-*.json）に案件IDと承認待ちが入り、shownCount が増えていることを読み戻して確認するまでを完了とする。関連: [[feedback_progress_must_be_pushed_durably]] [[feedback_declared_autoprogress_must_run_in_same_turn]] [[feedback_handoff_self_contained_no_return_to_sender]]
