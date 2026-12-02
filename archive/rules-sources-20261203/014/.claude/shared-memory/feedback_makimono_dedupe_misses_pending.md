---
name: feedback-makimono-dedupe-misses-pending
description: マキモノの重複確認は公開済みしか見ない。審査待ちの同題材を検知できず重複出品する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: ba1a0b70-101b-443a-9f9e-f3ec3d1561dd
  modified: 2026-08-30T16:31:17.115Z
---

`makimono-search.mjs` は**公開済みの巻物しか検索しない**。審査待ち(pending)の投稿はヒットしないので、`/session-close` の「重複確認」を手順どおりやっても**同じ日に別セッションが出した同題材を検知できない**。2026-08-30、「MCP が接続済みなのにツールが死んでいる」という同題材（MCP が「接続済み」なのに死んでいる）が最終的に **pending に7件**並んだ（sub_b7a5ab7c / sub_734c6cfb / sub_913295b0 / sub_0492e723 / sub_53a4205f / sub_941ef071 / sub_429591c3）。7つの独立したセッションが同じ障害を踏み、それぞれ出品した。しかも `makimono-publish.mjs` に取り下げ経路が無く、出した後は審査側で落とすしかない。

**Why:** 複数PC・複数セッションが並行で同じ障害を踏むと、同じ知見が同時に湧く。公開済みだけを見る重複チェックは、この最も起きやすい重複を構造的に見逃す。

**実測(2026-08-30・投稿ログ106件)**: 審査待ち35件のうち近似ペアが7組。11組すべてが真の重複で偽陽性ゼロだった。
いずれも **08-30 の数十分内に並行セッションが連投**したもの＝原因は「同じ障害を同時に踏む」構造そのもの。

**題名一致では捕まらない**: 実際の7件は「ツールが動かない」「死んでいる」「疎通の証拠にならない」と言い換えられており、題名の完全一致・部分一致では全て別物に見える。判定は  の文字bigram Dice で行う必要がある。

**How to apply:**
- 出品前に**ローカルの投稿ログ**（`makimono-publish.mjs` が持つ submissions ログ）と `--check` の pending 一覧を**必ず目視**し、題名が近いものが無いか見る。`makimono-search` だけで済ませない。
- **恒久対策は 2026-08-30 に main へ入った（PR #156 / #158）**。`makimono-publish.mjs` の `findSimilarPending()` が
  題名＋summary の bigram と語彙一致の合成スコア（閾値 0.3）で**審査待ちの近似を POST 前に検出し exit 2 で止める**。
  `--dry` でも効き、`--force` を付けても警告自体は出る。**別主題だと確認できた時だけ `--force`** を付けて再実行する。
  実測で言い換え型の重複（`sub_f8442836` ↔ `sub_296a52ef`）も止まることを確認済み。
- 出してしまったら黙って流さず、重複であることを報告に明記する。

**恒久対策は入った（2026-08-30 / PR #156 マージ済み）**: `makimono-publish.mjs` に
`findSimilarPending()` を追加し、`--submit` は**審査待ちに近い題名があると一覧を出して exit 2** する。
別主題だと確認できたら `--force` で通す。しきい値 0.3 は審査待ち31件の実データで決めた
（既知の重複8件を全部止めて誤検知3件）。なので**手順としての目視確認は必須ではなくなった**が、
警告が出たら `--force` で機械的に押し通さず、同主題なら出品を取りやめること。
通し確認の副作用で `sub_be4591a2`（確認用の本文）が審査待ちに残っている → 審査で落とす。
関連: [[feedback_publish_e2e_needs_throwaway_home]]

**ガードの劣化を止める回帰も入った（2026-08-30 / [PR #161](https://github.com/kimkon1011/orgiast-claude-rules/pull/161)）**:
しきい値は「取りこぼす」方向だけでなく**「全部止めて警告が形骸化する」方向にも壊れる**（そうなると `--force` が常用され、ガードは無いのと同じになる）。
`makimono-publish.test.mjs` に審査待ち31件のコーパスを固定し、総当たり465ペアで
①既知の重複8組を**両方向**で止める（`sub_734c6cfb` ↔ `sub_429591c3` は実測 0.32 = しきい値 0.3 のすぐ上＝下側の境界）
②検出ペア総数 22以下（実測19/465）③無関係な2件は30件すべてに対して0件、を同時に固定した。
**しきい値を触るときはこの3本を必ず通すこと。**

**残る穴（未解決・ただし依頼は出した）**: ガードが見るのは**そのPCのローカル投稿ログ**だけ。
API に pending 一覧の取得口が無いため、**他PC・他アカウントが今日出した審査待ちは依然として見えない**。
同一PC上の並行セッション（今回の実害の大半）は塞がったが、PC をまたぐ重複はまだ起こりうる。

**本体リポはこのアカウント・このPCのどこにも無いことを再確認（2026-08-31・auto-session）**: `makimono-md.vercel.app` の
ソースリポは kimkon1011 の GitHub 16件・`seisaku-team-org` の5件（`makimono-listings`=公開済み巻物のmarkdownのみ、
`makimono-cli`/`makimono-plugin`=クライアントのみで本体ではない）・Vercel `kimkon-s-projects` チーム全17プロジェクトの
いずれにも存在しない。よってこのPC・このアカウントからは実装できない（[[project_makimono_agent_integration]] の
2026-08-28 実測と同じ結論）。

**代わりに `docs/makimono-auto-approve.md` §7 として依頼仕様を追記した（2026-08-31 / [PR #174](https://github.com/kimkon1011/orgiast-claude-rules/pull/174) マージ済み）**:
`makimono-host-detect.mjs`（本体リポを持つPCを自動検出するSessionStart hook）の案内文言を「§6」から「§6・§7」に更新。
本体リポを持つPC（未特定・kim曰く別PC）が次にそのPCで Claude Code を開いた時、この §7 を拾って
`GET /api/v1/listings?status=pending`（認証キーに紐づくメール宛の出品だけ返す一覧API）を実装する設計。
クライアント側（`makimono-publish.mjs` の `findSimilarPending()` 拡張）は**本体API実装後の別タスク**とし、
今回は着手していない（本体APIが無いと動作確認できないため）。
