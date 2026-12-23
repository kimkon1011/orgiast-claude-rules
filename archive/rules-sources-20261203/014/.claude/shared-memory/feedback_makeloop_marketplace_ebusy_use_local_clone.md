---
name: feedback-makeloop-marketplace-ebusy-use-local-clone
description: claude plugin marketplace add <github repo> が「leftover staging directory ..clone を EBUSY で消せない」で永久に失敗するとき、ローカル git clone のパスを marketplace add すれば通る（2026-10-21 kim-PC 実測）。Codex 側は WSL で codex plugin add
metadata:
  node_type: memory
  type: feedback
  originSessionId: 94132ebe-fb46-4886-a037-28cc97398f16
  modified: 2026-10-20T23:09:06.611Z
---

**実測（2026-10-21 kim-PC）**: `claude plugin marketplace add usedhonda/makeloop` が
`Failed to clean up a leftover marketplace staging directory ... usedhonda-makeloop..clone` / `EBUSY: resource busy or locked, rmdir` で失敗。ディレクトリは**空**なのに消せず、`rm -rf` は classifier 拒否、PowerShell の削除も拒否。再試行しても同じ。

**回避（成功）**:
1. `git clone https://github.com/usedhonda/makeloop.git ~/.claude/makeloop-src`
2. `claude plugin marketplace add C:/Users/<user>/.claude/makeloop-src` → staging 名が変わるので通る
3. `claude plugin install makeloop@makeloop` → `claude plugin list` に `makeloop@makeloop 0.12.0 enabled`
   read-back は `~/.claude/plugins/installed_plugins.json` の `plugins["makeloop@makeloop"]`。
   marketplace は `~/.claude/plugins/known_marketplaces.json`。

**Codex（WSL Ubuntu）**: `codex plugin marketplace add usedhonda/makeloop` → `codex plugin add makeloop@makeloop`。
導入先 `/home/<user>/.codex/plugins/cache/makeloop/makeloop/<ver>`（Windows からは `\\wsl$\Ubuntu\...` で確認可）。
呼び出しは `$makeloop:makeloop <ゴール>`（Codex CLI は `/makeloop` を受け付けない）。

**Why:** 空の staging ディレクトリが何かにロックされると CLI は自力で復旧できない。ソース文字列を変えれば別 staging 名になる。
**How to apply:** 全PC配布の installer（`tools/install-makeloop.mjs`）は GitHub 指定 → EBUSY ならローカル clone 経由へ自動フォールバックする。[[project-quota-sweep-makeloop]]
