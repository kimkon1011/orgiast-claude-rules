---
name: intra-turn-progress-updates
description: 長時間のターンでは user が尋ねる前に、2〜3ツール呼び出しごとに1行の進捗を自動で出す（Discord 通知ではなく、同じチャットに1行出力）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 18cdc51d-5da1-450a-b611-23a8b2674e9c
---

長時間のターン（画像OCR・多数のファイル読込・検索・外部処理待ちなど）では、**user が「進捗どう？」と尋ねる前に、2〜3ツール呼び出しごとに1行の進捗を自動で出す**。チャットに1行テキストで。

**Why:** 2026-11-04 名刺30通チェック案件で、user が長時間ターンの途中に「進捗どう？」と2回確認する手間が発生。user から「これを聞くこともユーザーの手間。以前から依頼しているのに実装されない原因を調べて対策を取って」と差し戻された。

**真の原因**: 過去セッションは `auto-progress-ledger.mjs` / `auto-progress-inbox-hook.mjs` を Stop hook として実装したが、これは**ターン終了時**の「次にkimがすること」を抽出して Discord/inbox へ push する仕組みで、user の訴える「**ターン実行中**の経過報告」とは別物。memory に正しいフィードバックが保存されなかったので、次セッションも同じ沈黙に戻る。

**How to apply:**
1. 2〜3ツール呼び出しごとに**1行**だけ、「次の3枚処理」「X/Y 完了」等の簡潔な進捗を出す。段落にしない、絵文字過剰使用しない。
2. 短いターン（ツール3つ以内で終わる）では不要。
3. TodoWrite reminder が来たら、todo だけでなく **user 可視の進捗1行**も合わせて出す（reminder はトリガーとして活用する）。
4. 画像・ファイル単位の loop では「[N/M] file.ext → 一致」の形式で1行ずつ。
5. 「進捗どう？」と聞かれたら、それは失敗シグナル。次のターンから頻度を上げる。

関連: [[no-manual-credential-before-fleet]]（同種の「user手作業ゼロ」原則）
