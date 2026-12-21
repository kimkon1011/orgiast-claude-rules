---
name: ui-navigation-accuracy
description: 手動操作案内の精度ルール - UI 構造を推測せず、直リンク URL + screenshot で検証済みの選択肢のみ提示する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
---

手動操作を user に依頼するときは、UI 構造を推測せず、直リンク URL + screenshot で確認できる選択肢のみを根拠にする。

**Why**: 2026-05-26、aujust-sales-automation セッションで複数の UI 推測ミス → user に余計な再操作を強いた:
- GitHub 個人リポジトリの Collaborator 招待画面に「Admin/Write/Read 選択」があると断言したが、実際は権限選択画面なし(個人リポは Write 固定、Org リポだけ権限選択あり)
- Supabase の「Settings → API」遷移を曖昧に案内 → user が General ページに着地して再質問発生

これらは「できるだけそちらで実行してもらえるかな。手間がかからないように」と明示要求した user に対する明確な手間追加。user から「今後は、正確に案内するようにるーる化してくれるかな」と明示フィードバック。

**How to apply**:
1. 手動操作を依頼するときは、最初から **直リンク URL** を提示([[feedback_action_url_always]] と組み合わせ)
2. 「○○ボタンを押す」「○○タブを選ぶ」と書く前に、その UI 要素が確実に存在することを確認 — 自信が無ければ「直リンク貼るので、開いた画面 screenshot くれたら次の手順案内します」と先に質問
3. 第三者サービスの権限・ロール・設定オプション一覧は、自分の training data ではなく user が見せた **screenshot に出た選択肢のみ** を根拠にする
4. 「○○タブの隣にあるはず」「下の方に○○がある」など曖昧な相対位置案内を禁止 — 必ず直 URL or screenshot ベース
5. 関連: [[feedback_action_url_always]], [[feedback_verify_before_manual_request]]
