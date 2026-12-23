---
name: feedback-verify-model-facts-against-official
description: モデルの存在・価格・性能を、内部知識やキャッシュ表を根拠に断定しない。否定する前に必ずAnthropic公式を一次確認する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-08-16T00:55:20.352Z
---

Claude/Anthropicのモデル（新モデルの有無・価格・性能・名称）について答える時、**自分の学習データや `claude-api` スキルのキャッシュされたモデル表を"根拠"にして断定してはいけない**。特に「そんなモデルは存在しない」「その価格は無い」と**否定する前には、必ず Anthropic 公式（anthropic.com/news, platform.claude.com/docs）を WebFetch で一次確認する**。キャッシュ表には `cached: YYYY-MM-DD` があり、その日付より後に出たモデルは表に載らない＝「載っていない＝存在しない」ではない。

**Why**: 2026-07-29、kimが「指揮官をOpus5に」と言った際、私はセッション冒頭で読んだ claude-api スキルのモデル表(cached 2026-06-24、Opus4.8までしか無い)を根拠に「Opus5は存在しない」と繰り返し断定した。さらにWebSearchでOpus5発表(7/24)より前の記事だけを見て思い込みを補強。**実際にはOpus 5は2026-07-24にanthropic.com公式で発表済み**（Fable5の半額$5/$25でFable5に迫る性能、Claude Max新既定）。kimが公式スクショを出すまで自分の古いキャッシュを事実より優先し、kimの正しい判断（上位モデルを指揮官に）を誤って否定し続けた。重大な信頼毀損。

**How to apply**:
- モデルの有無・価格・性能・最新版を問われたら、**まず WebFetch で anthropic.com/news または platform.claude.com/docs を引く**。内部知識は「調べるきっかけ」に留め、回答の根拠にしない
- 「〜というモデルは無い」「その値下げは無い」等の**否定的断定は特に危険** — 断定前に必ず一次情報。無いことの証明は難しいと自覚する
- キャッシュ表の日付（例 cached 2026-06-24）より後の事象は「自分は知らない」前提で扱う。表に無い＝存在しない、と推論しない
- **ユーザーが公式スクショ/URLを提示したら、自分のキャッシュより実物を即優先**し、速やかに誤りを認める
- 関連: [[feedback_no_fable5_subagent]]（Fable5禁止だが、Opus5は禁止対象でなく、むしろ推奨の指揮官候補）

**真の過ち(2026-08-16)= "自分のmemory本体を読まず、MEMORY.md索引だけで答えた"**: kimに「Kimi K3は入ってる?」と聞かれ、私は「K3は未検証、良ければベンチしましょうか」と答えた。**だが実際は自分で2026-07-31にK3を評価済みで [[feedback_model_routing_v2_empirical]] 本文に詳細を記録していた**(reasoning切ればSonnet並/価格同等/唯一の利=別課金プール)。なぜ気づけなかったか＝**MEMORY.mdの索引行がK2.6の結論しか書いておらず、K3追検証に触れていなかった**。私は文脈に載る索引行だけを見て、その先の memoryファイル本体を開かずに「未検証」と誤答した。索引は"lossyなポインタ"であって全事実ではない。
- **「知らない/未検証」と言う前に、必ず自分の memory を grep して本体を読む**(索引=MEMORY.mdの1行を鵜呑みにしない)。過去に自分が調べていないか先に確認する。
- **memoryファイルに重要な追記をしたら、MEMORY.mdの索引行も必ず同時更新**する。索引が本体より古い/不足だと、将来の自分が誤答する(今回まさにこれ)。
- (一般則としても)不採用・除外の断定はその版の話でしかない。新版(K3/K2.7等)が出たら一次ソース(APIの/models・公式価格)を再確認し再ベンチ。「vN不採用」を「vN+1を評価しない」理由にしない。第三者ツール(Kimi/DeepSeek/Grok/Ollama/Gemini)は採用可否を固定しない。関連: [[feedback_model_routing_v2_empirical]] [[feedback_test_under_real_runtime_conditions]]

**関連**: [[feedback_opus_47_temperature_deprecated]] — opus-4-7 は temperature が deprecated
