---
name: feedback_codex_limit_does_not_stop_claude_code
description: Codex(seisaku-team 共通1アカウント)の上限は他アカウントの Claude Code を止めない。止まるのは実装委譲だけで、それも Gemini 無料枠へ自動フォールバックする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c310ac1d-0140-4ced-adab-94b99d0501bc
  modified: 2026-09-03T11:16:14.594Z
---

**Codex の枠切れで「他アカウントの Claude Code が動かなくなる」ことはない。** 別サービス・別認証・別課金枠
（Claude Code = Anthropic のシート課金 / Codex = ChatGPT 定額枠 `seisaku-team@orgiast.jp`）。
止まるのは**実装の委譲先だけ**で、それも `tools/codex-do.mjs` が Gemini 無料枠へ自動フォールバックする（PR #239/#244）。

**Why:** 2026-09-03 に kim から「seisaku-team の Codex が上限ということは、ほかのアカウントの Claude Code が
うごかないんじゃないかな」と質問された。懸念の半分は正しい（Codex は**全PC共通の1アカウント**なので
枠切れは全PCで同時に起きる）が、稼働自体は落ちない。**このセッション中に実際に Codex が上限へ到達し、
Gemini へ自動切替されて実装2件がそのまま完遂した**＝実証済み。

## 本当の危険はハードブロックとの同時発生（PR #250 で対策済み）

§1.18 の委譲ハードブロックが `block` へ昇格していると、枠切れ中に
`pretooluse-delegation-warn.mjs` / `pretooluse-bash-delegation.mjs` が直接編集を `deny` し、
「Codex も直接編集も不可」で1行も書けなくなる。

**How to apply:** 解除条件は必ず「**Codex とフォールバックの両方が使えないときだけ**」にする。
「Codex 上限なら Claude が直接書いてよい」は誤り — Gemini が生きている間は委譲が動くので、
それでは [[feedback_avoid_claude_for_implementation_use_gemini]] の方針（Claude の枠は監督用）に逆行する。
Codex 上限・Gemini 生存のときは deny を維持し、「codex-do はそのまま使える（自動フォールバックする）」と案内する。

## 復帰時刻のパースは実文言で検証する

Codex の実際の枠切れ文言は `try again at Sep 7th, 2026 11:27 AM`（**月名つき絶対日時**）。
`4h 12m` のような相対時間しか想定していないパーサは既定値（+60分）に落ち、
数日続く枠切れを1時間と誤読して `block` 復活＝デッドロック再発を招く（実測で発見・PR #250 で修正）。
時刻パーサを書いたら**必ず実際に出た文言そのもの**を入力して確かめる。[[feedback_codex_exit0_on_usage_limit]]

## クールダウンの偽エントリに注意

`~/.claude/provider-cooldown.json` の `codex` エントリは「上限中」を意味し、ハードブロックを無効化する。
確認用の一時コマンドがここへ書き込むと**存在しない上限を理由にブロックが解除され続ける**（実際に発生）。
動作確認は必ず一時ディレクトリ＋明示の `cooldownFile` 引数で行う。
