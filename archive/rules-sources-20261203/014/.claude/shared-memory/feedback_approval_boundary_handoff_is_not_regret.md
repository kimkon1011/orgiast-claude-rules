---
count: 2
name: feedback-approval-boundary-handoff-is-not-regret
description: PR承認・マージ・支払い・OAuth同意など「Claude が代行を禁じられている権限境界」の手渡しは handoff-regret 違反ではない。gate が誤検知しても、代行不可の境界である旨を明示して報告すればよく、無理に自分で実行しない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c8b87e27-33f3-4969-8d97-f96b18cc5f84
  modified: 2026-09-19T19:27:31.487Z
---

# 権限境界の手渡しは handoff-regret ではない（2026-09-20）

**事例**: 購買部管理アプリ Issue #13 の auto-session（PR #15 作成）で、完了報告の
「次に 管理者 がすること」に『PR #15 をレビューして承認（マージは 管理者 のみ／Claude は代行しません）』と書いた。
タスク指示に「承認は 管理者 が GitHub で行う。承認を代行しない」と明記されている正当な手渡しだったが、
`handoff-regret-gate`（Stop hook）が『user に手渡した作業（/purchasing-management-app）を、
その後 Claude 自身が実行できています』として block した。実際には Claude は承認・マージを一切実行しておらず、
リポジトリ名のパターン一致による誤検知。

**Why:**
- handoff-regret-gate は「手渡し文のリポジトリ名／作業名」と「その後の自分の tool_use」を突き合わせる。
  権限境界の手渡し（承認・支払い・OAuth 同意・アカウント作成・物理操作）でも、同じセッションで
  そのリポジトリを読む／push する操作をしていれば命中してしまう。
- 誤検知に引きずられて「じゃあ自分でマージしてしまおう」と考えるのは本末転倒。承認代行は
  タスク指示の禁止事項であり、安全機構の解除誘導にあたる。

**How to apply:**
1. gate が鳴ったら、まず**自分が実際にその作業を代行したか**を確認する。代行していなければ誤検知。
2. 誤検知のときは、`[再発防止]` ブロックに 原因=権限境界の手渡しを gate がパターン一致で拾った／
   対策=手渡し行に「代行不可の境界」である旨を併記する／機械化=この memory、と正直に書く。
   存在しない反省を捏造しない（[[feedback-handoff-regret-root-cause-every-time]] の精神は
   「代行できたのに手渡した」ケースの是正であり、禁止された代行には適用されない）。
3. 禁止された代行（承認・マージ・支払い・デプロイ・OAuth 同意）を gate 回避のために実行しない。
   実行してよいのは、指示で明示的に許可された範囲（ブランチ作成・push・PR 作成・CI 確認）まで。
4. 報告の3行は `**` や `:` を付けず、ラベル行そのままを末尾に連続させる（next-action-gate の
   パターンが太字付きラベルを取りこぼす実測がある 2026-09-20）。

関連: [[feedback-handoff-regret-root-cause-every-time]] [[feedback-never-handoff-doable-work]]
[[feedback-minimize-user-work-absolute]] [[feedback-workstyle-approval-boundary]]
