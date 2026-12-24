---
name: project-quota-sweep-makeloop
description: "Claude Code/Codex の利用枠リセット直前に残枠を makeloop ループで使い切る無人ジョブ OrgiastQuotaSweep（2026-10-21 kim 依頼・PR #944 マージ済・全PC配布）。枠の読み方・判定規則・配布経路・運用ファイル"
metadata:
  node_type: memory
  type: project
  originSessionId: 94132ebe-fb46-4886-a037-28cc97398f16
  modified: 2026-10-21T00:14:40.242Z
---

**依頼（kim 2026-10-21）**: usedhonda 氏の makeloop（https://github.com/usedhonda/makeloop ＝ `.loop/<slug>.md` のループ契約を生成するだけのプラグイン。実行はしない）を、Claude Code と Codex の枠リセット直前に走らせて残枠を消化する。リセット後の枠は使わない。リセットごとに毎回、全アカウント・全PCで。

**実装（PR #944 → main 56cc90e、2026-10-21 09:10 JST マージ。Codex 実装＋監督が Windows 実機修正）**:
- `tools/lib/quota-windows.mjs` `decideSweep`: リセット 90 分前以内・残 15% 以上・Claude は 7d 窓にも残りあり・97% で停止・deadline = resetsAt − 3 分・10 分未満なら起動しない。
- `tools/quota-sweep.mjs`: ガード（`ORGIAST_QUOTA_SWEEP=0`／ロック `~/.claude/quota-sweep.lock`／直近 10 分に更新された対話セッションがあれば Claude 側 skip／同一窓の重複防止 `~/.claude/quota-sweep-state.json`）→ ゴール（`~/.claude/quota-sweep-goals.md` の `- [ ]` → next-session.md 残TODO → 組み込み `node --test tools/` 緑化）→ Phase A `/makeloop`（Codex は `$makeloop:makeloop`、失敗時 `tools/quota-sweep-contract.tmpl.md`）→ Phase B `claude -p --permission-mode auto --model sonnet`／WSL `codex exec` を 1 tick ずつ、`taskkill /T /F` で deadline 停止 → push + PR（マージしない）→ `~/.claude/quota-sweep.jsonl` と executor-usage へ記録 → kim へ DM。`--dry-run --json` / `--status` / `--lead-min` / `--min-remaining`。
- 枠の正本: Claude = usage API（`five_hour/seven_day.resets_at`）、Codex = `~/.codex/sessions/**/rollout-*.jsonl` の `rate_limits`（epoch 秒。WSL は `\\wsl$\Ubuntu\home\kim\...` を Node から直読み。kim-PC 実測: plan prolite、週窓 10080 分）。
- 配布: `setup-manifest.json` の `task:quota-sweep`（OrgiastQuotaSweep、15 分間隔、PT2H30M、スリープ復帰トリガー）／`plugin:makeloop`（`~/.claude/.makeloop-installed.json`、repair `install-makeloop.mjs`）／`tool:quota-sweep`。onboarding-sync が各PCで `setup.mjs --converge` を回すので自動展開。kim-PC は 2026-10-21 09:08 登録・読戻し済み。
- 運用文書 `docs/quota-sweep.md`。

**Why:** 定額枠の未使用分は毎リセットで消える。無人で消化すれば積み残し改善が進む。extra usage ON のアカウントでは 97% 停止が従量課金への流出防止線。
**How to apply:** 判定を変えるときは `decideSweep` だけ触る。ゴールを指定したいときは `~/.claude/quota-sweep-goals.md` に `- [ ] <ゴール>` を書く。実行履歴は `node tools/quota-sweep.mjs --status`。Windows 固有の罠（.cmd シムの引用・stdin パイプ・WSL コールドスタート）は [[feedback-makeloop-marketplace-ebusy-use-local-clone]] と `tools/lib/quota-sweep-host.mjs` のコメント参照。関連 [[project-cost-work-loop]] [[feedback-no-fable5-subagent]]
