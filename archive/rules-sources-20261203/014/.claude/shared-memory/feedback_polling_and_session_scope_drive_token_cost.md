---
name: feedback-polling-and-session-scope-drive-token-cost
description: セッションのトークン費用は「会話の長さ」でなく①結果待ちポーリングの回数②1セッションに詰めた目的数で決まる。実測の内訳と削り方
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 432772ec-abdb-4ef6-a07b-332117cd8971
  modified: 2026-08-25T14:10:33.854Z
---

セッションのトークン費用が膨らむ主因は「会話が長い」ことではなく、**①結果待ちポーリングの回数**と**②1セッションに詰め込んだ目的数**。1リクエスト＝全文脈の再読み込みなので、**空振りのツール呼び出し1回が数十万トークン**になる。

**Why（2026-08-25 実測・ブース制作アプリの手配物機能セッション）**: 累積キャッシュ読取 **255M tok / APIリクエスト653本 / 最終文脈 630,507 tok**。内訳:
- 静的プレフィクス 76,028 tok × 653本 = **49.6M（19%）**
- 会話の蓄積 = **205.7M（81%）**
- ツール呼び出し452回のうち **210回が Drive `search_files`、うち173回が「結果ファイルが出たか」だけの空振り**。33箇所で連打、最長10連打。**173 × 平均389k ≒ 67M tok（全体の約26%）が空振りに消えた**
- 原因: Drive の検索インデックスは数十秒遅延するのに、待たずに連打していた
- このセッションは目的4件（実装／承認シート／原因調査／tl;dv直読み）を1本に積んでいた。**費用はターン数の二乗**なので4分割すれば概ね1/4以下だった

**How to apply**:
- **コマンドキューの結果待ちは「投入 → `sleep` を `run_in_background` で待つ → 確認は1回だけ」**。出ていなければもう一度待つ。**連打は情報を増やさずコストだけ増やす**（インデックス遅延のため）
- **巨大な出力を文脈に入れない**。`download_file_content` 等はファイルへ落として python で処理する。一度入れた巨大文字列は**以後の全リクエストで再読される**（実測: 単発24,300文字×2、合計114,825文字）
- **目的が変わったら `/session-close`**。継続は memory が担保する
- 静的プレフィクスの点検: `~/.claude/rules/*.md` に `paths:` フロントマターが無いと**毎リクエスト全文ロード**される（`gas.md` は `paths` 有り、`orgiast-onboarding.md` は無しで 32,087文字≈20k tok を毎回積んでいた）。`CLAUDE.md` 側に同内容の圧縮版があるなら二重

**測り方**（transcript から）: `~/.claude/projects/<proj>/<session>.jsonl` を1行ずつ JSON parse し、`message.usage` の `cache_read_input_tokens + cache_creation_input_tokens + input_tokens` を全リクエストで合計。1本目の値が静的プレフィクスの目安。`tool_use` / `tool_result` を数えればツール別の呼び出し回数と結果サイズが出る。

関連: [[feedback_cost_is_input_context_not_output]] [[feedback_split_sessions_per_task]] [[feedback_cost_effectiveness_first]]

## 索引の要約
- 空振りポーリング173回で67M tok。結果待ちは背景sleep→確認1回。巨大出力はファイル経由
