---
count: 2
name: feedback_api_cost_optimization
description: LLM API 従量課金を機能・品質を変えず下げる恒久ルール（モデル階層化/caching/Batch）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: ab47804f-83aa-416d-a487-12f65f0a87b4
---

Claude API コストは「機能・品質を保ったまま」下げる。新規アプリ設計・既存改修で必ず適用。ONBOARDING §2.8 に本体収録。

**How to apply:**
- モデル階層化（最大レバー）: 分類・要否判定・日付/項目抽出・OCR・短縮=**Haiku 4.5**($1/$5)、顧客が読む文章生成/返信案/マッチング/要約=**Sonnet 4.6**($3/$15)、経営判断/最高品質コピー/長時間エージェント=**Opus 4.8/Fable 5**。判断基準は「その出力をuserが直接読むか」。読まない中間処理=Haiku。
- モデルは必ず env 上書き可(`CLASSIFIER_MODEL`/`ANTHROPIC_EXTRACT_MODEL` 等)= 品質劣化時に即ロールバック。
- 1呼び出しで分類と生成を兼ねている場合は**2段化**（分類=Haiku 全件、生成=Sonnet を必要時のみ）。外部インターフェースは不変に保つ。
- prompt caching は「同一プレフィックスが TTL(5分)内に再送される」ワークロード（ポーラー/ナイトリー/バースト）でのみ有効。単発 cron・低頻度は write 1.25x が無駄なので付けない。system 最小プレフィックス(Haiku 4096/Sonnet 2048 tok)未満だと death marker になるので注意。
- 非同期でよい一括生成は Batch API で50%オフ。
- `max_tokens` は用途最小、大 context は必要分だけ。

**Why:** 2026-07-05 管理者「これまで作ったアプリの API 料金を機能変わらず安く」→ 全 API 消費アプリ棚卸し・適用。適用実績: メール処理(分類Haiku+返信Sonnet 2段)、aujust(抽出/OCR Haiku)、学会(候補DB caching)、weekly-bot は経営判断ゆえ Opus 維持、EO は既に最適化済。

**デプロイ経路の注意:** 直接 `git push origin main`(default branch) は auto-mode classifier がブロックする。**feature branch + PR**(Vercel プレビューデプロイで検証)経由にする。commit がブロックされたか不確実なまま `git reset --hard` すると作業ツリーの未 commit 編集を破棄する事故がある(2026-07-05 aujust で発生・復旧済)→ reset 前に必ず commit 成否を確認。関連: [[feedback_vercel_prod_pre_authorized]] [[feedback_token_efficiency]]
