---
name: feedback-unattended-notify-bypasses-url-account-gate
description: 無人スクリプトの kim 宛 DM は Stop フック url-account-gate を通らない。所有アカウントは ai-subscription-catalog.json の account が正本、送信直前に notify-kim が補う
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0c1acc2f-c6e2-42b3-9e2b-3f154548121b
  modified: 2026-11-02T07:25:02.303Z
---

2026-10-25 lane-doctor の DeepSeek 停止 DM が「契約したアカウント（キー所有者は未確認）で https://platform.deepseek.com/を開いて」となり、kim がどのアカウントか分からなかった。さらに平易化の書き換えで URL の直後に日本語が続き、リンクが壊れた。

**Why:** 理由は3つ。①url-account-gate は Claude 応答の Stop フックなので、notify-kim を直接呼ぶ無人スクリプトは素通りする ②lane-doctor が固定文の「未確認」を出していた ③カタログで deepseek の account が null だった（実際は **seisaku-team@orgiast.jp**。DeepSeek からのアカウント宛通知がすべてこのアドレス宛）。

**How to apply:**
- 外部サービスの所有アカウントは `tools/ai-subscription-catalog.json` の `account` に書く。未登録なら Gmail（`tools/gmail-search.mjs --user seisaku-team@orgiast.jp / kim@orgiast.jp`）で業者名を検索して埋める。通知文に「未確認」と固定文で書かない。
- notify-kim の deliverKim は、平易化した後の本文に `annotateAccounts`（url-account-gate.mjs）をかけ、URL の直後に半角スペースを入れたうえで、カタログのアカウントを補記する。
- 同じ通知はそもそも誤りだった。DeepSeek にはオートチャージ機能が無い（`tools/provider-billing.json` で autoTopUp:false）。残高切れでも llm-ask の failover で OpenRouter 経由に切り替わる。PR #1111 で、autoTopUp:false のサービスの残高切れは kim に頼まず `substituted` に記録するよう変えた。支払い停止の手渡しを書く前に、provider-billing.json でオートチャージの有無を確認する。
- DeepSeek の残高照会（`GET https://api.deepseek.com/user/balance`）では `loadEnvKey(home,'deepseek.env','DEEPSEEK_API_KEY')` を使う。`codex-do.mjs` の `loadDeepseekKey` は 2026-10-28 以降 OpenRouter のキーを返すため、DeepSeek に送ると 401 になる（2026-10-30 実測）。チャージ後に残高が 0 のままなら、まずチャージ画面がどのアカウントでログインしていたかを確かめる。
- **2026-11-02 kim 決定: DeepSeek の都度チャージはやめる。** DeepSeek モデルの推論は `tools/provider-routing.mjs` の routeCandidate で OpenRouter（seisaku-team@・オートチャージ）に一本化済み（10/28 以降、直結での成功は0件・OpenRouter 経由は30日で175件）。DeepSeek 直結の残高が0でも kim にチャージを頼まない。直結を使うのは web-search.mjs の DeepSeek 検索/クロールだけで、失敗すれば gsk 等へ流れる。11/02 時点の OpenRouter は購入済み160ドル・使用152.95ドル・今月23.42ドル。
- 2026-10-25 時点の未登録: groq（宛先メールが見つからない）、glm（zai.env / zai-kim / zai-seisaku の3本のキーがあり、どれを使うか一意でない。Z.ai の請求書は kim@orgiast.jp 宛）。
- 関連: [[feedback_autocharge_on_claude_monitors]]
