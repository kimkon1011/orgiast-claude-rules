---
name: feedback_distributed_instructions_need_completion_writeback
description: 全PCへ配る「実行せよ」型の指示は、完了後に指示書へ状態を書き戻さないと当該PCが毎セッション作り直しに走る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 681a9090-e00a-447b-9e52-4aad9636efea
  modified: 2026-08-30T00:03:48.274Z
---

**hook やオンボーディングで配る「この手順を実行せよ」型の指示は、完了状態まで含めて1つのライフサイクルとして設計する。** 実装が終わったら、指示書の先頭を「実装済み（日付）。再実装しないこと」に書き換え、残作業だけを独立した節に分け、**hook の文言も「残作業だけ実行・既存部分は作り直さない」に変える**。

**Why:** 2026-08-28、マキモノの審査キューが誰にも処理されない問題に対し、本体リポを持つPCだけに `docs/makimono-auto-approve.md` の実行を促す SessionStart hook を配った。当該PCがそれを拾って実装・本番反映し滞留94件中93件が公開された。ところが**hook は実装後も同じ「実行してください」を出し続ける**状態のままで、放置すればそのPCは毎セッション同じ機能を作り直しに走るところだった（PR #106 で塞いだ）。書きっぱなしの配布指示は、届いた後に暴走する。

**How to apply:**
- 配布指示を書く時点で「完了後にこの文面はどう変わるか」を決めておく。完了報告を受けたら**同じ回で正本を書き換える**（後回しにしない）
- **実装側が指示書から意図的に逸脱した判断は、理由ごと正本に記録する**。記録が無いと次に読んだAIが「指示書と違う」と判断して元に戻す。実例: 「メール一致で自動承認」は、キー発行APIがメール所有確認をしないため第三者になりすまされる → 別シークレット署名のキー必須に変更した、という判断
- 他PCの報告は鵜呑みにせず、**自分の側から観測できる事実で裏を取る**（公開API件数・状態問い合わせの実レスポンス・自分の出品ログ）。今回は報告どおりだったが、確認して初めて「報告どおり」と言える
- 当該PCへ渡すURLは `/main/` の raw を使い**コミットSHAで固定しない**。こちらが指示書を直しても相手は貼り替え不要（[[feedback_distributed_script_cache_and_versioning]]）

関連: [[project_makimono_agent_integration]] [[feedback_make_handoff_permanent_first]] [[feedback_delegation_paths_fail_silently]]
