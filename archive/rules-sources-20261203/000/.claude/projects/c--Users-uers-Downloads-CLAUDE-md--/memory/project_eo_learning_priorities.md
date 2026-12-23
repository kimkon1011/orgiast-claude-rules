---
name: project-eo-learning-priorities
description: EOラーニング企画アプリの優先順位は クオリティ>コスト>処理時間（2026-05-19）
metadata: 
  node_type: memory
  type: project
  originSessionId: b547da55-238a-4818-98a8-fbfd6d5d983f
---

EOラーニング企画アプリ（EO Tokyo Central ビジネスラーニング委員会の告知物生成支援）の設計優先順位は **クオリティ > コスト > 処理時間**。

**Why:**
- 委員は年 60 本ペースで告知物を作る。告知文は EO Tokyo Central のブランド代表として品質を下げられない（マニュアル「文体ルール」逐語遵守、罰金文言【選抜】【キャンセル】の正確な掲載が必須）。
- 委員ボランティアの内部ツールなのでランニングコストは可能な限り抑えたい。
- 告知開始は塾の 2 ヶ月前からなので、生成に分〜時間オーダーかかっても運用上問題ない（マニュアル「告知タイミングは塾の 2ヶ月前」より）。

**How to apply:**
- **LLM モデル選択**：告知文の一括生成は **Claude Opus 4.7 + Message Batches API + Prompt Caching** を基本（50% 割引 + 90% 割引で実質コストはむしろ Sonnet realtime より下がる、品質は最高）。再生成・差分指示は **Sonnet 4.6 realtime + caching**（反復しやすさのため）。LINE 短縮は **Haiku 4.5**（短い変換タスク）。
- **インフラ**：Vercel Hobby + Supabase Free を第一候補。Supabase の自動停止（7日無アクティビティ）が運用上の問題になる場合のみ Supabase Pro $25/月。Sentry は Vercel Logs で代替（フェーズ 1）。
- **UX**：告知文の一括生成は async ジョブ（DB に status 保持・ポーリング・他画面に遷移可）。realtime ストリーミングは「再生成 / 文体微調整」用途に限定。
- 関連：[[feedback_no_hallucination_business_data]]（クオリティ担保の文脈で逐語遵守が重要）

## 索引の要約
- [[project_kobaibu_app]] [[project_free_website_campaign]] [[project_trial_review_app]] [[project_construction_manual_app]] [[project_godo_setsumeikai_lp]]
