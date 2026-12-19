---
name: feedback-delivery-verify-real-render
description: 人が読む配信は届いた実物を見るまで完了と言わない。文字化けを「ツール側の表示問題」と断定するのは禁止
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a95a044e-38ea-4fae-92a8-d471c878cb49
  modified: 2026-08-11T23:20:37.258Z
---

人が読む配信（Discord / メール / LINE / Slack / Web push）は、API 200・job ✓ では完了と言わない。**届いた実物**を確認するまで未完了扱い。

1. **送信側コードに送信前ガードを実装する**（文字化け=CJK 0文字かつ U+0080-U+00FF 多数 / 空本文 / `XX`・`〇〇` 等プレースホルダ残り → 送らず例外で落とす）。読めない投稿を全社チャンネルに流すより job を落として気付ける方が良い。実装例は `orgiast-weekly-bot/src/notify.py` の `looks_mojibake()`。
2. **投稿後に実チャンネルを読み返す。MCP 経由の本文が化けていても「ツール側の表示問題」と断定してはいけない。** 独立2経路（実クライアントのスクショ / 別ツール / artifact の生バイト確認）で突き合わせる。生バイト確認は `[...s].map(c=>c.codePointAt(0).toString(16))` が `e3 80 90` のように UTF-8 バイト並びになっていたら文字列自体が壊れている。
3. Python で JSON 文字列を復元するとき **`decode("unicode_escape")` は禁止**（bytes を latin-1 扱いし UTF-8 日本語を全壊）。`json.loads(f'"{raw}"', strict=False)` を使う。生の改行で malformed なら `json.loads(text, strict=False)` を先に試す（フォールバックに落ちなければ全フィールドを失わない）。

**Why:** 2026-08-11、weekly-bot の週次経営指示が **全文 mojibake のまま #オージャスト社員 に投稿**された。真因は `_parse_json_lenient` の regex フォールバックの `unicode_escape`。しかも**私が「MCP のデコード問題で Discord 上の表示は問題ありません」と誤って報告した**（根拠: 同レスポンス内の embed タイトルは正常、過去投稿は search_messages では正常 → 推論の筋は通っていたが結論は誤り）。kim のスクショで実際に化けていることが判明。実物を見ずに「表示の問題」と断定したのが最大の反省点。

[REDACTED]

5. **共有配布ファイル(ONBOARDING.md 等)は、マージ直後のAPI応答を根拠に「反映済み」と言わない。** 実際にこのルール追記は PR マージ後に別セッションの並行PR（古い ONBOARDING.md を基点）に巻き込まれて消えていた。必ず origin/main の最新から branch を切り、マージ後に **main から取り直して grep で存在確認**する。迷ったら fresh clone。同リポは複数セッションが同時 push している。

[REDACTED]

## 索引の要約
- mojibake=unicode_escape
