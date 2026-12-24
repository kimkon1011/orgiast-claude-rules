---
name: feedback-rename-dict-belt-and-suspenders
description: ユーザー指定の社名/呼称リネーム規則は、プロンプトだけでなくコード側の後処理でも保証する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
---

ユーザーから「Xという表記をYに変えて」と社名/人名/略称のリネーム依頼があった場合、**プロンプト指示 + コード側の post-processing の二重実装**で確実に置換する。

**Why:** 2026-05-13 にオージャスト分析で「ネクサスエージェント → ネクサス」のリネームを SYSTEM_PROMPT のみで指示したところ、Claude は本文中の数カ所では「ネクサス」を使ったが、TOP5 タイトル等で「ネクサスエージェント」のまま出力する漏れが発生。プロンプトだけでは 100% 保証されない。コード側で `text.replace(src, dst)` の単純な後処理を入れたら漏れなくなった。

**How to apply:**
- 該当プロジェクトに `RENAMES: dict[str, str]` を定義し、`apply_renames(text)` 関数を実装
- 長い文字列から順に置換（"株式会社ネクサスエージェント" → "ネクサス" を先に、"ネクサスエージェント" → "ネクサス" を後に）
- 出力直前（Discord 投稿・ファイル書き出し等の前）で必ず通す
- バリエーション（半角カナ・旧字体・略称）も辞書に網羅する
- SYSTEM_PROMPT 側にも明示しておくことで、Claude が文脈上不自然な置換にならないよう自発的に整える

オージャストでの実装場所: `src/analyze.py` の `RENAMES` / `apply_renames`、`src/main.py` の Discord 送信直前で適用。

**確定済みの全社リネーム辞書（オージャスト、AI 出力全般に適用）:**
- `ネクサスエージェント / ﾈｸｻｽｴｰｼﾞｪﾝﾄ / 株式会社ネクサスエージェント` → `ネクサス`
- `Re:ブース / RE:ブース`（コロン付き旧表記）→ **`Reブース`（コロンなし）** ※2026-07-10 kim 全社ルール。ロゴは「REBOOTH.」、カナ読み「リブース」は可。詳細 [[user-orgiast-group-profile]]、ONBOARDING §2.2

全社の文書・スライド・メール・LP・シート、weekly-bot/daily_top3 の出力すべてに適用する。新しい成果物を作る時も「Reブース」で書く。
