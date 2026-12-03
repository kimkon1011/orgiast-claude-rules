---
name: feedback-truncated-measurement-is-not-zero
description: 予算切れで打ち切った計測を「0件」と報告すると、人も自動改善ループも存在しない問題を直しにいく
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 61045e20-b4be-4b14-8145-d4751dd9506a
  modified: 2026-09-06T03:33:15.305Z
---

**計測が途中で打ち切られたら、`0` ではなく「計測不能」を返す。「0件だった」と「測れなかった」を出力で必ず区別する。**

**Why**: 2026-09-06、日次レポート `tool-adoption-check.mjs` が「安いAI実行者: 呼び出しなし」「kimi/groq/openrouter/gemini/deepseek すべて ⚠️ 使用0」と Discord に報告し、kim から「他のAIツールが使われていない」と指摘が来た。**誤報だった。** 同じ台帳を直接数えると直近7日で groq 624 / codex 249 / deepseek 88 / gemini 75 件あった。真因は `readLedger()` のパースループ先頭の `if (deadlineExceeded()) break;` — 20秒の予算を使い切った後に呼ばれると**1行も読まずに空配列を返し**、呼び出し側はそれを「本当に0件」と区別できなかった。さらに同じ291KBを集計関数から5回読み直しており、**最も安くて価値の高い計測が、子プロセスを起動する重いプローブの後ろに置かれていたため必ず落ちていた**。

**How to apply**:
- 打ち切られた読み取りは `truncated` を立て、集計関数は `null` を返す。表示は「使用0」ではなく「計測不能(次回再判定)」。
- **安くて価値の高い計測を先に実行する。** 重いプローブの後ろに置くと予算切れで必ず落ちる。
- 同じ入力を何度もパースしない（1回だけ読んでメモ化する）。
- **自動改善ループは、計測不能な入力からは一切発動させない。** 誤った計測の上に自動修正を積むと、存在しない問題を直して事態を悪化させる。

修正: PR #274。[[feedback-unknown-is-not-absent]] [[project-cost-work-loop]] [[feedback-gate-what-you-measured]]
