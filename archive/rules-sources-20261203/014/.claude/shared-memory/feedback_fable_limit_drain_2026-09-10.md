---
name: feedback-fable-limit-drain-2026-09-10
description: 「使っていないのに Limit が減る」の真因(2026-09-10 実測)。Fable は専用の週間上限(limits[] weekly_scoped)を持ち全体より先に埋まる。spend $0 は「上限を消費しない」の意味ではない。消費の 85% は入力側(巨大文脈×自律ターン)
metadata:
  type: feedback
---

**利用状況 API(`api.anthropic.com/api/oauth/usage`)の `limits[]` には `weekly_scoped`(scope.model=Fable) がある。** 2026-09-10 実測: weekly_all 15% に対し Fable スコープ 26%、`is_active: true`。`tools/claude-plan-usage.mjs` は five_hour/seven_day しか読んでおらず、この行を見落としていた。

**Why(何が上限を食っていたか、7日実測):**
- 生トークン量は前週と同じ(出力 2,547 万 vs 2,515 万)。変わったのは 9/3 の `settings.json` `model: claude-fable-5-1[1m]`。9/7 以降 90% が Fable(単価 Opus の 2 倍)。
- 上限重みの 85% は入力側(キャッシュ書き 39% + 読み 46%)、出力は 15%。1 メッセージあたり 47 回呼び出し × 15〜18 万 tok 文脈。[1m] だと圧縮が効かず 20〜54 万 tok まで膨らむ(呼び出しの 33% が 20 万超)。
- 5 時間枠 99% 到達(05:19〜10:19)の 44% は 1 セッション(人の入力 6 回 → 357 呼び出し)。Codex 完了通知で自動再開した Fable セッションが同時に 4 本。
- Stop hook の差し戻し 7 日 272 回、task-notification 414 呼び出し。1 回 = 18 万 tok 級 Fable ターン。
- 「$0.00 の支出レポート」は従量課金が無いことの証明であって、プラン上限(特に Fable 専用バケット)を消費しないことの証明ではない([[feedback-no-fable5-subagent]] の判定を補正)。

**How to apply:**
- 上限の異常は `limits[]` を含めて見る(five_hour/seven_day だけでは Fable 枯渇を見逃す)。
- 上限対策は出力削減より「呼び出し回数 × 文脈サイズ」の削減。具体策は [[feedback-fable-consult-lanes]]。
- 調査の再現: transcript の `message.usage` を `timestamp` で期間抽出し、セッション×モデル×(out/cache_creation/cache_read) で集計。user メッセージは content が配列(text ブロック)でも「人の入力」と数える(文字列だけ見ると人の入力 0 に誤判定する)。
- レポート原本: `~/.claude/reports/limit-drain-2026-09-10.md`、Doc: docs.google.com/a/orgiast.jp/document/d/1v4QgSqNH2UxBLvr9N5pNW9G3tKXcxR9Pfx3li1P29t4/edit
