---
name: feedback-codex-usage-limit-fallback-route
description: Codex(定額枠)は使用上限に達すると数日単位で使えなくなる。2026-09-03に上限到達し復帰は9/7。上限時の代替経路と、上限をログの語で見分ける方法
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b27378ba-b5d5-4530-9d08-436d9a85ff05
  modified: 2026-09-03T05:04:26.711Z
---

**Codex は「定額枠だから無限」ではない。使用上限に達すると数日ブロックされる。**

2026-09-03、`tools/codex-do.mjs` へ委譲した瞬間にこう返って終了した（実測）:

```
ERROR: You've hit your usage limit. Upgrade to Pro (...), visit https://chatgpt.com/codex/settings/usage
to purchase more credits or try again at Sep 7th, 2026 11:27 AM.
tokens used 11,585
```

**復帰は 2026-09-07 11:27**。つまり **4日間 Codex が使えない**。
この間 §1.17（コーディングは Codex を主に使う）と §1.18（監督は実装を抱えない）の主経路が消える。

**Why:** 直近7日で Codex は 686セッション / out 4.85M tok を消化していた。委譲を主経路にしている以上、
枠は有限で必ず当たる。当たったこと自体は運用の失敗ではないが、**当たったと気付かず監督(Opus)が
手打ちで実装を抱え込むと、コストと品質の両方が悪化する**。

**How to apply:**
- **`codex-do.mjs` の出力に `hit your usage limit` / `try again at` が出たら、その日は Codex を再試行しない。**
  同じセッション内でのリトライは無意味（枠は時刻でしか回復しない）。復帰時刻をそのまま引き継ぎ票へ書く。
- **代替の優先順**（品質を落とさない範囲で安い順）:
  1. **Claude Code の Sonnet サブエージェント**（`Agent` tool + `model: "sonnet"`）。定額シート内で
     従量課金が出ない。仕様書をファイルで渡せば Codex と同じ精度で通る（2026-09-03 実測: io 注入テスト
     付きの launcher 改修を 13 pass / 0 fail、フル1022件 fail 0 で完遂）。**これが第一候補。**
  2. 分類・抽出・要約・量産 → Groq (`openai/gpt-oss-120b`) / DeepSeek。品質ゲートで成功率100%の実績。
  3. 長文脈 → Gemini（無料枠）。
  4. **Fable5 は禁止**（別課金枠 / §1.16）。枠が無いからといってここへ逃がしてはいけない。
- **Sonnet サブエージェントへ渡す時も指示は必ずファイルで渡す**（Codex と同じ理由。argv 経由は
  バッククォートがコマンド置換されて指示が壊れる → [[feedback_codex_prompt_via_file_not_argv]]）。
  仕様書は Codex 用に書いたものをそのまま流用できる。「まず仕様書の全文を読め」と冒頭で指示すること。
- **サブエージェントの完了報告を鵜呑みにしない。** 上記の実測でも報告は正確だったが、確認は安い:
  `git diff --stat origin/main...HEAD`（変更ファイルが仕様どおりか）、テストの再実行、
  `git diff | grep -c '^-[^-]'`（既存行を消していないか）の3点で足りる。

関連: [[feedback_cost_effectiveness_first]] [[feedback_never_trade_dev_quality_for_cost]]
[[feedback_no_fable5_subagent]]
