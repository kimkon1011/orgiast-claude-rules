---
name: feedback_slash_command_space_vs_hyphen
description: "Claude Code は `/x y` を「skill名 x + 引数 y」と解決する。ハイフン名の skill はスペースで打たれると存在しない扱いになるので、エイリアス skill で表記ゆれを吸収する"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4c567566-3634-4b5a-8457-95d530a2e12d
  modified: 2026-08-24T06:09:12.589Z
---

`/session start`（スペース）は `/session-start`（ハイフン）に**当たらない**。Claude Code はスラッシュ入力を「最初のトークン = skill 名、残り = 引数」として解決するため、`session` という skill を探して見つからず `/session isn't available in this environment.` になる。2026-08-24 に別アカウントのPCで実際に踏んだ（画面上は「このPCだけ壊れている」ように見えるが、kim機でも同じ入力で同じ失敗をする＝環境差ではなく表記ゆれ）。

**Why**: skill 名は開発者が決めた綴りで、使う社員はハイフンかスペースかを覚えていない。エラー文言が `/session` と表示されるので「skill が配備されていない」「このPCの設定が壊れている」と誤診断しやすく、実際には1文字の入力差でしかない。§1.1（user手間ゼロ）の観点では「正しく打ち直させる」のは対策ではない。

**How to apply**: 複数語のskillを作るときは、**先頭語だけの名前でエイリアスskillを1本置き、引数で本体へ振り分ける**（`skills/session/SKILL.md` が `start|close|triage` を `session-start|session-close|session-triage` へ委譲する実装。打ち間違いを注意せず黙って実行し、引数不明なら勝手に選ばず聞く）。診断の順序も固定: ①打たれた文字列をそのまま見る（ハイフン/スペース/全角）→ ②`ls ~/.claude/skills/` で配備を確認 → ③配布経路を疑う。②③から入ると存在しない配布障害を追いかける。配備漏れ自体は `hook-selfcheck` が `deploySkills` を直接呼んで自己修復する（[[feedback_distributed_tooling_silent_noop]] — spawn した `onboarding-sync --force` は repoPath を home から導出し `ORGIAST_REPO` を見ないため、配布ゼロでも「再配布しました」と嘘をつく。配布後に数え直して報告を分けること）。

## 索引の要約
- `/x y`=skill x+引数y。先頭語のエイリアスskillで吸収
