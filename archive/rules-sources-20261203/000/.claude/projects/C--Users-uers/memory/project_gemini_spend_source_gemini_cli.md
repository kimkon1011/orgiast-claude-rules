---
name: project_gemini_spend_source_gemini_cli
description: "Gemini 月上限¥30,000到達(11/20)の消費元は kim-PC の codex-do が代替起動した Gemini CLI エージェント（API鍵課金）。12/1 再開前に予算ガード連動の修正が必要"
metadata:
  node_type: memory
  type: project
  originSessionId: 128011f9-e6ed-40e3-8dd7-1be91c52783f
  modified: 2026-11-21T16:22:17.818Z
---

2026-11-21 確定: Gemini 直結の今月消費は kim-PC だけで `node tools/gemini-budget-guard.mjs --dry-run` = $314（約¥47,000・14,442回、level=stop）。大半は `~/.gemini/tmp/<cwd>/chats/session-*.jsonl` の Gemini CLI セッション（gemini-3.5-flash、11/02〜11/15 に462ファイル・16,246応答）。cwd 名は PR番号・wt-*・codex-budget-gate-* 等で、codex-do.mjs が Codex 上限時に gemini-cli へ代替したもの。`~/.gemini/settings.json` は selectedType=gemini-api-key なので前払い残高から課金される。旧記述「kim-PC は約340万トークンで数百円」は executor-usage だけを見た誤り。

**Why:** codex-do は gemini-cli を 402・cooldown・disabled でしか外さず、予算ガードの level=stop を見ない。12/1 に前払い上限が戻ると同じ消費が再開する。

**How to apply:** Gemini 費用を見るときは executor-usage.jsonl だけでなく gemini-budget-guard（~/.gemini/tmp を含む）で見る。修正指示書は `C:\Users\uers\Downloads\CLAUDE.md配布\docs\briefs\gemini-cli-budget-gate-20261121.md`（Codex、12/1 より前に着地）。関連 [[project_image_gen_lanes_down_20261120]]。
2026-11-22 00:36 JST 解決: PR #2534 マージ（codex-do が readGeminiBudgetStatus で level=stop なら gemini-cli を外す・同一cwd 6時間2回上限 ~/.claude/codex-do-gemini-launches.json）。Windows 327 pass/0 fail、実環境 level=stop($314.44) を確認。残: 一時作業ツリー Temp/wt-pr2534 と wt-gemini-budget-gate（Codex の未コミット残骸あり）は削除許可待ち。
2026-11-21 21:15 JST: main 未着地を確認し、作業ツリー `C:/Users/uers/Downloads/wt-gemini-budget-gate`（ブランチ fix/codex-do-gemini-budget-gate）と指示書 `.codex-brief-gemini-budget-gate.md`（push・pr-land まで含む）を用意。codex-do は unattended_budget で保留（exit 75）→ 11/22 0:00 JST 以降に同じコマンドで再実行（kim-inbox ki-20261121122647-9a8b）。
