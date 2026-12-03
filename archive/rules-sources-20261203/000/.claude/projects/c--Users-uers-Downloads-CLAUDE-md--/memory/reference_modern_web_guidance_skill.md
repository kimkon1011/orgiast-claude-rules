---
name: reference-modern-web-guidance-skill
description: Google Chrome 公式 modern-web-guidance スキルを ~/.claude/skills に直接配置済み（公式 npx install は使わない・テレメトリ停止）
metadata:
  node_type: memory
  type: reference
  originSessionId: ac216f63-3c01-4bfc-9447-fa2507d4fed5
  modified: 2026-11-14T05:39:37.567Z
---

2026-11-13 導入。npm `modern-web-guidance@1.0.0`（GoogleChrome/modern-web-guidance-src、provenance 付き、scripts/依存なし）の `skills/modern-web-guidance/` を `~/.claude/skills/modern-web-guidance/` へ直接コピー。

**Why:** 公式 `npx modern-web-guidance@latest install` は未固定の `npx skills add` に委譲して GitHub から取得し、さらに検索語を play.googleapis.com へ既定送信（テレメトリ）、SKILL.md は毎回 `@latest` 実行を指示する。サプライチェーン・情報送信リスクを避けるため。

**How to apply:**
- SKILL.md は `DISABLE_TELEMETRY=1 node "$HOME/.claude/skills/modern-web-guidance/modern-web.mjs" search|retrieve|legacy-scan ...` に書き換え済み。search/retrieve はローカル完結（外部通信なし）を Codex で実測確認。
- 更新時: `npm pack modern-web-guidance@<新版> --ignore-scripts` → `tar --force-local -xzf` → Codex で静的レビュー → フォルダ差し替え → SKILL.md の同じ書き換えを再適用。
- 同梱の `skills/chrome-extensions` スキルは未導入（必要になったら同手順）。
- 2026-11-14 全PC配布: rules repo PR #2033（merge 4a201032）で `skills/modern-web-guidance/` を追加。onboarding-sync の deploySkills が各PCの `~/.claude/skills/` へ日次コピー。`.gitattributes` で `gen/**` を binary 化、`tools/skills-distribution.test.mjs` で @latest 禁止・DISABLE_TELEMETRY=1・必須データをゲート化。更新はこの repo 側を差し替える（各PCを直接触らない）。
- Drive ハブ（hub-push）は SKILL.md 1枚しか運ばないため、ハブだけ届いた PC は版固定 `npx -y modern-web-guidance@1.0.0` の代替手順で動く（SKILL.md に記載）。
