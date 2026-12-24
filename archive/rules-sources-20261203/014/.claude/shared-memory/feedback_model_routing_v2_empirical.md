---
name: feedback-model-routing-v2-empirical
description: モデルルーティングv2の実測A/B結論。指揮官=Opus5/生成・推論=Sonnet/軽処理=Haiku/実装=Codex。Kimi K3は常用する(kim決定・reasoning_effort=none)。Fable5禁止
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-08-17T11:27:11.951Z
---

全開発共通のモデルルーティング方針 v2（2026-07 合成データA/B実測で確定）。ONBOARDING §1.13 + rules-extracted/token-model-cost-routing.md に反映済み・全PCへ onboarding-sync で自動配布。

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

**Kimi K3 追検証（2026-07-31、2026-08-16再実測で確認）:** K3は$3/$15（Sonnet同単価・1M ctx・cache-hit$0.30）。API model id=`kimi-k3`(他に kimi-k2.6/k2.7-code/k2.7-code-highspeed)。**必ず `reasoning_effort:"none"` を付けて呼ぶ**（付けないと推論に大量トークン→1件99秒・3〜10倍コスト。2026-08-16実測: 既定は生成37-44秒/out1479-1749tok、reasoning_effort=none+temp0.6なら生成5.1秒/154字/out132tok・分類2.0秒＝Sonnet並で正常出力）。※temperatureはmodelが強制（既定=1のみ、reasoning_effort=none時=0.6のみ）。推論オフK3はSonnetと品質パリティ・コストほぼパリティ・レイテンシ1.3〜1.9倍。per-token優位性なし（cache読み両者$0.30同額、1M文脈もSonnetにある）。→ **defaultはSonnet据え置き**。K3-nothimkの唯一の実利は「別課金プール（Moonshot前払い、Claude Teamクレジットと別勘定）」＝Teamクレジット上限が律速の月に、レイテンシ1.5倍許容のオフライン/バッチ生成・推論を逃がす**オーバーフロー弁**。絶対節約でなく予算プール付け替え。ONBOARDING routing詳細に反映済(commit 2adf033)。

**【決定・2026-08-17 kim】K3 は「使う」。「標準枠外・非使用は想定内・対話には使わない」扱いは廃止。** Claude(私)が tool-adoption-check の Kimi 行を offlineOnly=「非使用は想定内」のまま放置し、実際には一度も呼ばれていない（台帳 executor-usage.jsonl の kimi 0件、しかも transcript 文字列一致で「使用あり」と誤報告していた）ことを kim が指摘。**「使うと決めたツールは、実際に呼ばれている実績が台帳に出るまで追いかける」**のが正。実装済の是正: ①adoption-check の Kimi を標準ルーティング扱いにし未使用なら⚠️ ②台帳ベース判定(文字列一致の偽陽性を廃止) ③batch-enqueue/batch-run に kimi 追加 ④install-orgiast.ps1 に ORGIAST_KIMI_KEY 配布追加(他PCは鍵が無く物理的に使えなかった) ⑤ONBOARDING §1.13 の文言更新。呼び出しは `node tools/llm-ask.mjs --provider kimi "…"`（実測2.6秒）。[[feedback-proactively-expand-ai-fleet]]

**Why:** kim「15万円/月でクオリティ高い開発体制」。主レバーはKimiではなく「Opus5半額化＋Sonnet default＋Fable5不使用」。安さに飛びつく前にレイテンシとアーキ適合を実測する（未検証で全アプリに流さない。K3も「使えるようになった」だけで飛びつかず、推論オフ実測で優位性薄と判明）。[[feedback-verify-model-facts-against-official]] [[feedback-cost-effectiveness-first]]

**全PCへの自動更新:** ルール本体は onboarding-sync.ps1（SessionStartフック、GitHub raw から取得しCLAUDE.mdのBEGIN/ENDブロック置換、20hガード）で自動追従。各PCは §3.0.1 の自動巡回セットアップを1回実行すれば以後永続。アプリのコードへの適用は別途アプリごとに個別実装＋検証＋デプロイ（env変数名REPLY_MODEL/JUDGE_MODEL/EXTRACT_MODEL標準化で以後env変更のみ）。[[project-cost-monitoring]] [[project-claude-common-rules-drive-hub]]

## 索引の要約
- KimiK3常用/Grok可 [[feedback_qwen_fleet_evaluation]]
