---
name: feedback_plugin_marketplace_ebusy_windows
description: "Windows で `claude plugin marketplace add <github>` が EBUSY(rename/rmdir) で失敗する時は自前 clone→ローカルパス登録で通る"
metadata:
  node_type: memory
  type: feedback
  originSessionId: ce447a68-bcc5-471b-909c-f2e6798df315
  modified: 2026-10-26T23:42:38.007Z
---

`claude plugin marketplace add owner/repo`（や Git URL）が `EBUSY: resource busy or locked, rename ...\.clone` で失敗する（2026-10-27 claude-seo で実測、ファイル数の多いリポで clone 直後の走査ロックと推定）。

**Why:** 再試行しても同じ。残った `..clone` ディレクトリは `rm -rf` が classifier 拒否されて消せず、同名での再登録も塞がる。

**How to apply:** `git clone --depth 1 <url> C:/Users/uers/.claude/plugin-sources/<name>` → `claude plugin marketplace add C:/Users/uers/.claude/plugin-sources/<name>` → `claude plugin install <plugin>@<marketplace名>`。更新は clone 先で `git -C <dir> pull` してから `claude plugin marketplace update`。導入前に公式（claude-plugins-official）収録を確認するなら marketplace.json を Grep（install-counts-cache の記載は収録の証拠にならない）。関連: [[project_claude_seo_plugin]]
