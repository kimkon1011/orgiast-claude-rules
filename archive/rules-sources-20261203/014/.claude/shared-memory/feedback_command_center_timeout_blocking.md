---
name: feedback-command-center-timeout-blocking
description: 経営司令室オーケストレーターの設計欠陥2件と修正(タイムアウト時の可視性ゼロ、逐次ブロッキング)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
  modified: 2026-07-21T23:36:36.895Z
---

経営司令室(command-center)P1実装で発生した実機バグ2件と修正。[[project-orgiast-command-center]] 参照。

**事象(2026-07-22)**: kimが「Discordでエラーが起きてる」と報告。Discord API直叩きで実メッセージを確認した結果、判明した実態:
1. kimの元メッセージ(7/21 22:09)からオーケストレーター再起動まで**約9時間放置**されていた(セッション終了で常駐プロセスが停止しており、次に手動起動するまで拾われなかった)
2. 実行された分析タスク(2枚のGoogleシート突合)が**15分でタイムアウト**、失敗時にstdoutを一切保持していなかったため「何をしていたか」が完全に見えなかった
3. `handleKimMessage`が`runTask`を`await`していたため、**1タスク実行中はポーリングループ全体がブロックされ**、その間に届く新規指示に「受付」 acknowledgeすら返せなかった

**捏造防止の教訓**: 「重複投稿バグ」に見えたが、Discord API(`GET /channels/{id}/messages`)で著者ID・タイムスタンプ・reply参照を直接確認したところ、実際はkim自身の1通の長文メッセージ＋bot側の遅延応答＋タイムアウト失敗の組み合わせだった。スクリーンショットの見た目だけで「重複」と判断せず、必ずAPI/DBの一次データで確認する。

**修正内容** (`command-center/src/execute.js`, `src/index.js`):
1. タイムアウトを15分→25分に延長
2. タイムアウト時もkill前に収集済みstdoutを`error`メッセージに含めて返す(診断可能にする)。Discord投稿の切り詰め長も300→1500字に拡張
3. `handleKimMessage`内の`runTask`呼び出しを`await`せず fire-and-forget化(`.catch`で保護)。ポーリングループが1タスクでブロックされず、複数指示を並行して受け付けられるように

**残課題**: オーケストレーターがセッション終了で停止する問題は未解決(P2でsecretary-pc同様のself-heal常駐化が必要、[[project-secretary-pc-self-heal]]参照)。
