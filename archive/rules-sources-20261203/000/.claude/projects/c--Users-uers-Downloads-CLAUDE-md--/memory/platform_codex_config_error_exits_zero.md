---
name: platform-codex-config-error-exits-zero
description: Codex CLI は config.toml の不正値でもエラー文を出すだけで exit code 0 で終了する。呼び出し側が exit code だけ見ると「成功・出力ゼロ」と誤認する
metadata: 
  node_type: memory
  type: reference
  originSessionId: 52d09b51-afa1-434c-8266-fd7a3ae60d1b
  modified: 2026-09-13T17:59:45.774Z
---

# Codex CLI の config エラーは exit 0 で返る（静かな失敗）

2026-09-14 実測（codex-cli **0.154.0** / WSL Ubuntu）:

```
$ codex exec --config approval_policy="untrusted" "reply with exactly: OK"
Error: approval_policy = "untrusted" is no longer supported; remove this setting
$ echo $?
0
```

対照: 受理値 `on-request` を渡すと config 検証を通過し、次の検査（Not inside a trusted directory）まで進む。
つまり拒否は config パース段階の列挙型エラーだが、**終了コードは 0**。

## なぜ重要か
呼び出し側（`codex-do.mjs` 等）が exit code だけを成功判定に使うと、この失敗は
**「成功したが出力ゼロ」= `no_output`** として記録される。エラー文を人が読まない限り気付けない。
`delegation-health` の `codex_empty_output`（no_output 5件 / 2026-09-12 時点）と**同型**。

## 実務
- 委譲が出力ゼロで返ったら、exit code を信じず **stdout/stderr を読む**（`Error:` 行の有無）。
- config に起因する候補: `~/.codex/config.toml` の `approval_policy` / `sandbox_mode` が古い値でないか。
  特に `approval_policy = "untrusted"` は **rust-v0.149.0（2026-08-20 / PR #39630）で廃止**、
  `on-failure` も deprecated。現行の受理値は `on-request | never | { granular = {...} }`。
- 一括点検は `grep -c 'approval_policy *= *"untrusted"' ~/.codex/config.toml` の1行。

関連: [[feedback-codex-exec-hangs-on-stdin]] [[feedback-codex-report-green-but-windows-fails]] [[feedback-codex-stale-base-reverts-merged-work]]
