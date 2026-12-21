---
count: 2
name: feedback_agentic_executor_backends_measured
description: 実装を任せる実行者の実測（2026-09-03）。Gemini CLI 無料枠と Qwen OAuth 無料枠は終了。OpenRouter の :free は動くが合格率 1/5 なので既定にしない。既定は Codex → qwen+DeepSeek(5/5)
metadata:
  type: feedback
---

**「無料だから」で実装実行者を選ばない。合格率を測ってから決める。**

## 実測（2026-09-03・同一 fixture を各5回、合否は対象リポの `node --test` で判定）

| バックエンド | 合格率 | 所要 | コスト |
|---|---|---|---|
| Codex CLI（定額枠） | 実測1回だが通過 | 24秒 | 定額内 |
| **gemini-cli + gemini-3.7-flash（有料APIキー・auto_edit）** | **5/5** | 16〜29秒 | 約 $0.02〜0.05（¥3〜7） |
| qwen + **deepseek-chat** | **5/5** | 10〜20秒 | 約 $0.007/タスク |
| qwen + `cohere/north-mini-code:free`（OpenRouter） | **1/5** | 30〜70秒 | **$0** |
| qwen + `z-ai/glm-5.2:free`（OpenRouter） | 0/1（368秒で打ち切り） | 遅すぎ | $0 |

**Gemini は無料枠が死んだだけで、有料 API キー経路は生きていて 5/5。**
しかも gemini-cli は「編集だけ自動承認」の正規オプションを持つので、qwen の全自動承認＋シェル除外という
回り道より安全。現行チェーンの第1フォールバックはこれ（PR #243）。

**無料モデルは「ファイルは書けるが正しくない」型で失敗する。** 先頭のハイフンを落とさない実装を書いて
**rc=0 で正常終了した**。呼び出し側がテストを走らせるまで気づけない
（[[feedback_health_signal_is_self_report_not_exit_code]] と同じ型）。
だから既定は gemini-cli → DeepSeek の順（どちらも 5/5）。費用ゼロを優先したい大量・低リスク作業のときだけ
`CODEX_DO_PREFER_FREE=1` で無料を先頭にする（PR #243 で実装）。

## 使えなくなった経路（いずれも実際に叩いて確認）

| 経路 | 結果 |
|---|---|
| Gemini CLI OAuth 無料枠 | **終了**。0.57.0 / 0.58.0 とも `IneligibleTierError` / `reasonCode: UNSUPPORTED_CLIENT`。Google は Antigravity へ誘導する |
| Qwen Code の OAuth 無料枠 | **2026-04-15 終了**（CLI が明示） |
| Groq 無料枠 + エージェント CLI | **不可**。TPM 8,000 に対しエージェント CLI のシステムプロンプトが 18,584 tok で HTTP 413。※`llm-ask.mjs` の短いプロンプト用途では今までどおり有効 |
| opencode + DeepSeek | 初回起動で `UnknownError`。対話認証が要る様子。深追いせず見送り |

## OpenRouter の `:free` の実力（一次ソース）

- `:free` モデルは 18本（`GET /api/v1/models` で実測）。tool 対応・大 context のものが複数ある
- 上限は **20 req/分・1000 req/日**（クレジット未購入なら 50 req/日）。
  当社アカウントは `GET /api/v1/key` が `is_free_tier: false` を返すので **1000 req/日**
- つまり「追加費用ゼロの agentic 経路は実在する」。ただし上表のとおり**品質が足りない**

## 現行の実行者チェーン（tools/codex-do.mjs / PR #243）

1. **Codex CLI（定額枠）** — 枠切れは**出力の文言**で検出する（exit code では分からない）
2. **gemini-cli + gemini-3.7-flash（有料キー・編集だけ自動承認）** — 既定の第1フォールバック
3. **qwen + DeepSeek** — 第2
4. **qwen + OpenRouter の無料モデル** — 第3。CODEX_DO_PREFER_FREE=1 で先頭へ移せる

## Antigravity（2026-09-03 評価・保留）

無料で Gemini 3.8 Flash / **Claude Sonnet 4.6 / Opus 4.6** まで使え、非対話の print モードと
「編集だけ自動承認」モードも持っている。だが**無人実行にはシェル(RunCommand)の全面許可が必要**で、
ファイル読み書きだけ許可した状態では5回とも拒否されて **0/5**。
設定は ~/.gemini/antigravity-cli/settings.json の permissions.allow で、
read_file / write_file / command の3つしか受け付けない（list_directory と grep は「不明な action」と警告される）。
qwen と gemini-cli はシェル禁止のまま 5/5 を出しているので、**シェル全権は渡していない**（管理者 判断待ち）。

qwen の起動時の注意（両方とも実測で踏んだ）:

- **`-y` は必ず `--exclude-tools run_shell_command` とセット。** qwen には gemini の `auto_edit` に
  相当する「編集だけ自動承認」が無く、`-y` なしだと非対話で `write_file` が必ず拒否される。
  シェルを外して「編集はできるがシェルは実行できない」= 従来と同じ安全度に落とす。**`-y` 単独は禁止**（§1.1 上限条項）
- **指示は stdin、argv には空白を含まない短いマーカーだけ。** Windows の `shell:true` は引数を
  エスケープせず連結するので、空白入りの `-p` 値は
  `Cannot use both a positional prompt and the --prompt (-p) flag together` で即死する

**How to apply:**
- 「無料の AI に実装させよう」という案が出たら、**合格率を N回で測ってから**採否を決める。
  1回通っただけで採用しない（無料モデルは 1回目だけ通って 2〜5 回目が落ちた）
- 記事・公式の宣伝・過去の memory を根拠にしない。**この memory も次に誰かが測って違っていたら書き換える**
- フォールバック経路は**必ず E2E で1回通す**。ユニットテストが緑でも実起動で死ぬ

関連: [[feedback_avoid_claude_for_implementation_use_gemini]] [[feedback_cost_effectiveness_first]]
[[feedback_never_trade_dev_quality_for_cost]] [[feedback_health_signal_is_self_report_not_exit_code]]
[[feedback_codex_prompt_via_file_not_argv]]
