---
name: feedback_lane_disabled_masks_real_cause
description: "lanes-disabled.json の自動停止(failure_rate)が 402/429 の本当の原因を隠し「原因未分類」通知になる。直叩きで原因を取る手順と Gemini 月上限¥30,000"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 38e36cf8-6e52-462a-94dd-a62f3d393605
  modified: 2026-11-26T13:37:15.435Z
---

レーン停止通知が「原因未分類（disabled）」のときは、`lanes-disabled.json` の自動停止（reason: failure_rate）が lane-doctor の probe を止めていて、本当の原因が見えていない。
2026-11-21 の実測では、gemini は 402 prepay depleted、deepseek は 402 Insufficient Balance だった。groq と glm は API が 200 を返していたのに誤停止されていた。
PR #2518 で、自動停止中も probe するように直した。

**Why:** `executor-usage.jsonl` の status 欠落行を失敗として数えて、レーンを自動停止していた。停止中は probe されないため、通知が「原因未分類」になり、`lane-repair-log --result unfixable` も拒否されていた。

**How to apply:**
- 原因の切り分け: `executor-usage.jsonl` で provider×status を集計し、各プロバイダの API を lanes-disabled を通さずに直接 fetch して、エラー本文を取る（鍵は `~/.claude/<x>.env` か keyserve）。
- Gemini の 402 は、Gmail（kim@）の payments-noreply「1 か月の請求額の上限に達しました」で確定できる。請求先 01912F-28468D-1F846D は、オートチャージ ¥5,000／残高 ¥2,000 未満で発動／月上限 ¥30,000。上限に達すると翌月1日まで止まり、上限を引き上げるかは kim の支払い判断になる。それまでは OpenRouter で代替する。
- DeepSeek の直結にはチャージしない（2026-11-02 kim 決定。[[feedback_unattended_notify_bypasses_url_account_gate]]）。
- 2026-11-26 実測: deepseek の「disabled」通知は、`fallback-backend-history.jsonl` で backend=deepseek の timeout が24h過半 → `fallback-backend-health` が6h一時停止 → probe 生存で `restoreExpiredDisabledLanes` が約6分後に自動復帰、という自己回復だった。まず `lanes-disabled.json` に該当レーンが残っているかを見て、無ければ復帰済み（llm-ask 1問で確認して閉じる）。なお deepseek は `provider-routing.mjs` の gatewayConfig で OpenRouter 経由が正しい経路（出力の `[openrouter:deepseek/...]` は異常ではない）。
- このPCの今月の Gemini 実績は約340万入力トークンで、¥30,000 には遠い。上限に届いた主な消費元は、他PC・画像生成・gemini-cli など別経路にある（未特定）。
