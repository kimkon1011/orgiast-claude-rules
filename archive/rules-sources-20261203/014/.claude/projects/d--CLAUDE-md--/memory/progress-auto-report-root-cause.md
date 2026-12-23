---
name: progress-auto-report-root-cause
description: 「進捗どう？と聞かせない」が実装されない原因＝hookはあるが「ターン中・有人のみ」で、ターン間/待機中の定期報告が無くinbox表示も次のプロンプト頼み。再実装せず定期プッシュを足す（2026-11-12）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9ba3095b-9100-46b7-8639-5565605a4f9a
  modified: 2026-11-12T07:03:14.502Z
---

「進捗どう？」を user に言わせない依頼が繰り返し差し戻されている原因（2026-11-12 実測）。

**Why（原因3つ）:**
1. 実装済みの `intra-turn-progress-reminder.mjs` は PostToolUse で「ターン中に3ツールごとリマインド」するだけ。ターンが終わった後・外部待ち・無人セッション（ORGIAST_HEADLESS_JOB / sdk-cli）では発火しない（単体実行で有人はカウンタ作成を確認、headless は意図的に skip）。
2. ターン間の報告は auto-progress-watch / kim-inbox だが、表示は user が次のプロンプトを送った時（UserPromptSubmit hook）だけ。user が何も打たなければ届かない＝結局「進捗どう？」と打つことになる。しかも未回収 ask 62・info 175 件で進捗1行が埋もれる。
3. 11/11 17:30 に settings.json が統合ディスパッチャ（hook-dispatch.mjs）方式へ書き換わった。manifest には intra-turn が残っているが、11/12 以降のカウンタ作成が確認できず、ディスパッチャ経由の発火は未検証（要確認）。

**How to apply:** hook の再実装はしない。足すべきは「user の入力に依存しない定期プッシュ」（例: 1時間ごとの進捗1行を PushNotification、または Remote Control で見える形）と、inbox の進捗行の優先表示。memory 保存だけで終わらせず機械ゲート化する（過去2回 memory だけで失敗）。関連: [[intra-turn-progress-reminder-hook-exists]] [[intra-turn-progress-updates]] [[kim-silence-1h-push-notify]]
