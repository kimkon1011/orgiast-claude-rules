---
name: feedback-cost-effectiveness-first
description: 費用対効果ファースト(絶対)。従量課金の前に「追加費用ゼロ/定額枠内で同品質」の経路を必ず先に検討。未導入ツールはinstallしてから判断
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
  modified: 2026-10-05T05:12:59.989Z
---

あらゆる実行判断の前に「同品質を追加費用ゼロ(または定額枠内)で出せる経路があるか」を必ず先に確認する。飛ばして従量課金経路を勝手に選ぶことは恒久禁止。ONBOARDING §1.17.1 に収録済み。

**Why:** 2026-07-13 経営司令室の実装で、Codex CLI 未導入という理由だけで従量課金の Sonnet サブエージェント+Opus 検収を勝手に選択。本来 `npm i -g @openai/codex`(1分)+login 1クリックで ChatGPT 定額枠内・同等以上の品質で実装できた。kim「費用対効果の事を第一に考えていない。費用を使わずに効果的な方法があるのに、それを実行せずに、かってに費用がかかってクオリティが低い行動をしている。これは重大な問題です。今後二度と起こらないように厳重にONBORDINGにも反映して」。[[feedback-no-fable5-subagent]](別課金Fable5使用)も同型違反。

**How to apply:**
1. 従量トークンを使う前に毎回: 定額枠内の代替(コード=Codex / 定型処理=ローカルスクリプト / 既存自動化の再利用)を先に検討
2. 「ツール未導入」は従量経路の理由にならない → §1.10 と同じく即 install、認証のみ user 1クリック依頼
3. 従量しか無ければモデル最小化: 分類=Haiku、量産=Sonnet、Opus は品質差実測時のみ([[feedback-sonnet-as-default]])
4. 大量トークン消費の判断(サブエージェント多並列/Opus長時間/外部API課金)は着手前に費用見込み1行を提示、勝手に始めない
5. 優先順位: 既存再利用(ゼロ) > Codex/定額 > Haiku > Sonnet > Opus(要正当化) > Fable5(禁止)

**user への提案にも適用（kim 2026-10-05 厳命・全PC全アカウント、ONBOARDING §1.1 💴）**: 購入・外注・レンタルを勧める前に、手持ちの在庫・自社機材・無料/定額枠で足りるかを実データで確かめ、足りるならそれを第一推奨にする。有料案は「追加費用で何が増えるか」を並べたオプションとして出す。事故: クラレ案件で倉庫のXLR 20m×5本を中継すれば足りるのに、40mの購入を先に「おすすめ」と書いた。

関連: [[feedback-codex-for-coding]] [[feedback-api-cost-optimization]] [[project-cost-monitoring]]
