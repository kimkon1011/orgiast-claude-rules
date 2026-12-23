---
name: project-openrouter-disabled-cascade
description: "OpenRouter が lanes-disabled.json で自動停止されると経由の deepseek/mistral が「利用可能なキーを持つ候補がありません」で同時停止する（2026-11-27 PR #2911 で修正）"
metadata:
  node_type: memory
  type: project
  originSessionId: 81bfd658-d0de-487a-9c84-b43336a2b067
  modified: 2026-11-27T14:01:25.837Z
---

lane-doctor の deepseek/mistral が「全候補が失敗しました: 利用可能なキーを持つ候補がありません」（failures も skipped も空）で落ちたら、鍵の欠落ではなく **OpenRouter の自動停止（lanes-disabled.json の failure_rate）** を先に疑う。deepseek/mistral は routeCandidate で openrouter に載せ替わるため、OpenRouter が止まると巻き込まれる。

**Why:** 2026-11-27、これで lane-repair-first ゲートが全 Bash を止めた。応急処置は `lane-doctor --probe` の再実行（openrouter disabled_restored）。恒久修正は PR #2911（13:55Z マージ・77cc29d1）。停止で外した候補を skipped に `disabled:<reason>` で出すようにしたので、以後はエラー文に理由が出る。

**How to apply:** lane-repair-first ゲートが許すコマンドは `~/.claude/nightly-repo/tools/` 配下の lane-doctor / lane-repair-log / llm-ask / codex-do / env-kv / keyserve-status と `wsl -d Ubuntu -- codex exec|login|--version` だけ（Downloads 側のパスは別扱いで止まる）。codex-do の Codex は WSL のサンドボックスで .git に書けないので、worktree 作成とコミットは監督が行い、Codex にはファイル編集とテストだけを渡す。worktree 内を cwd にすると STALE-WORKTREE フックで止まるので、cwd は nightly-repo にして `git -C <worktree>` で操作する。

関連: [[project_codex_probe_false_inconclusive]]
