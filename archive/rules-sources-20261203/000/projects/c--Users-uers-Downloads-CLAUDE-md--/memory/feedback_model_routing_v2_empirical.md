---
name: feedback-model-routing-v2-empirical
description: モデルルーティングv2の実測A/B結論。指揮官=Opus5/生成・推論=Sonnet/軽処理=Haiku/実装=Codex。Kimi K3は常用する(kim決定・reasoning_effort=none)。Fable5禁止
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-08-17T11:27:11.951Z
---

[REDACTED]

**確定ルーティング:**
- 指揮官・判断・設計 → **Opus5**（$5/$25、Opus4.8の2倍性能で同単価。GA確認済）
- 生成（顧客向け文章・返信・要約）→ **Sonnet 4.6**（default、§1.18）
- 社内推論（議事録採点・出展予測など構造化JSON）→ **原則 Sonnet**、最高価値判断のみ Opus5
- 軽処理（分類・抽出・OCR）→ **Haiku 4.5**
- コード実装 → **Codex**（定額枠）
- **Fable5 全用途禁止**（別課金）[[feedback-no-fable5-subagent]]

**Kimi K2.6 の実測結論（標準枠に入れない）:**
- 生成タスク（返信下書き）: **本文が空**（全トークンを内部推論に消費、finish=length）→ 生成に不可が確定
- 推論タスク（議事録6軸採点JSON）: 品質✅妥当 total=23 具体的改善5件・コスト最安$0.020 **だが1件278秒（Sonnetの9倍遅い・推論3866tok）**
- serverless（Vercel maxDuration=300）/cron逐次ループで1件がタイムアウト枠をほぼ食い破綻。Sonnet比の節約は2割のみ→9倍遅延と別API/別キーの複雑性に見合わない
- **Kimiは「レイテンシ無関係なオフライン大量推論（ローカル/長時間GHA/キューワーカー）」限定の実験枠**

[REDACTED]

[REDACTED]

**Why:** kim「15万円/月でクオリティ高い開発体制」。主レバーはKimiではなく「Opus5半額化＋Sonnet default＋Fable5不使用」。安さに飛びつく前にレイテンシとアーキ適合を実測する（未検証で全アプリに流さない。K3も「使えるようになった」だけで飛びつかず、推論オフ実測で優位性薄と判明）。[[feedback-verify-model-facts-against-official]] [[feedback-cost-effectiveness-first]]

**全PCへの自動更新:** ルール本体は onboarding-sync.ps1（SessionStartフック、GitHub raw から取得しCLAUDE.mdのBEGIN/ENDブロック置換、20hガード）で自動追従。各PCは §3.0.1 の自動巡回セットアップを1回実行すれば以後永続。アプリのコードへの適用は別途アプリごとに個別実装＋検証＋デプロイ（env変数名REPLY_MODEL/JUDGE_MODEL/EXTRACT_MODEL標準化で以後env変更のみ）。[[project-cost-monitoring]] [[project-claude-common-rules-drive-hub]]

## 索引の要約
- KimiK3常用/Grok可 [[feedback_qwen_fleet_evaluation]]
