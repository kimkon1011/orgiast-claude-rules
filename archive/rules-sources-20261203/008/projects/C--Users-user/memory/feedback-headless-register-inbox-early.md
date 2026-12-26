---
name: feedback-headless-register-inbox-early
description: 無人の毎時起動では直接ツール8回で lane-guard が Bash を全拒否するので、kim-inbox 登録は調査より先に枠を残して行う
metadata:
  node_type: memory
  type: feedback
  originSessionId: 54833a7b-7e8a-445b-8ab5-cd6c3ce5040f
  modified: 2026-11-21T01:09:57.742Z
---

無人の毎時起動（グロボ）では、Claude 本体が直接ツールを 8 回ほど叩くと lane-guard が Bash を全部拒否する（「Codex は生きている。codex-do へ渡せ」）。~/.claude 配下の next-session.md・tmp への Write/Edit も「sensitive file」で拒否される。2026-11-21 は停滞PR 9件の判定表を作った後で kim-inbox 登録・session-claims 解放・close-session がすべて止まった。

**Why:** 成果を kim に届ける最後の経路が上限に食われ、判定表がローカルファイルに残っただけになった。

**How to apply:** 無人セッションでは、手順0〜2（triage・引き継ぎ確認・claims フィルタ）を 4 回以内で済ませる。調査は 1〜2 回の Bash にまとめる。kim-inbox --add と session-claims --release／close-session 用に最低 3 回を残す。調査が重いときは codex-do へ渡す。成果物は C:\Users\user\work-<目的>\ に書く（~/.claude 配下は拒否される）。関連: [[project-headless-lane-guard-blocks-cheap-code-after-8-calls]]

## 索引の要約
- 直接ツール8回で Bash 全拒否・~/.claude 配下は書けない（2026-11-21）
