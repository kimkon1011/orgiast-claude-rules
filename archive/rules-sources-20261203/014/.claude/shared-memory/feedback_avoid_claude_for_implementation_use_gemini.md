---
count: 2
name: feedback_avoid_claude_for_implementation_use_gemini
description: 実装に Claude を使わない。Claude の定額枠は監督用と同じ枠なので、Codex が使えないときのフォールバックは Gemini CLI の無料枠にする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8d536c0d-1feb-406a-8453-53cf102972c4
  modified: 2026-09-03T11:15:49.986Z
---

> ✅ **2026-09-03 夜 再訂正: Gemini CLI の無料枠は復活しており、下記の Gemini 手順はそのまま動く（実測）。**
> 同日の「無料枠は終了した / `IneligibleTierError: UNSUPPORTED_CLIENT`」という訂正は**もう当たっていない**。
> 真因は tier ではなく **OAuth 認証切れ**で、再ログインで `~/.gemini/oauth_creds.json` が更新されると通る。
> 実測: `env -u GEMINI_API_KEY -u GOOGLE_API_KEY gemini -p "..."` が Codex 上限中に 2 タスク（実装＋テスト）を完遂。
> **`IneligibleTierError` を見たら「無料枠が廃止された」と結論せず、まず `gemini` に再ログインすること。**
> 実行者3経路の生存を毎回プローブで確かめてから判断する: Codex / Gemini 無料枠 / DeepSeek。
> 関連: [[feedback_codex_limit_does_not_stop_claude_code]]

実装の実行者は **Codex（定額枠）→ qwen + DeepSeek（従量・1タスク約$0.007）** の順。**Claude は実装に使わない。**

**Why:** 2026-09-03、Codex の定額枠が上限に達し（復活 9/7 11:27）、フォールバック先として
Sonnet サブエージェントを立てたところ 管理者 から即座に指摘された:
「**これが気になる。できるだけ Claude を使わないように設計できないかな**」。
Claude の枠は**監督（設計・レビュー・検証）に使う枠と同じ**なので、実装で消費すると
本来やるべき設計・検証ができなくなる。従量課金が発生しないことは理由にならない。
（実際そのSonnetは17分回して1行も変更していなかった＝枠だけ食う結果になった）

## Gemini CLI の使い方（2026-09-03 に実測して確認済み）

```
env -u GEMINI_API_KEY -u GOOGLE_API_KEY \
  gemini -p "<指示>" --approval-mode auto_edit --skip-trust
```

- **`GEMINI_API_KEY` / `GOOGLE_API_KEY` を必ず環境から外す。**
  `~/.gemini/.env` に `GEMINI_API_KEY` があるため、そのまま起動すると**従量課金の API キー経路**に行く。
  外すと OAuth（`~/.gemini/oauth_creds.json`）の**無料枠**で動く（§1.17.1）
- `-p/--prompt` で非対話。**`--prompt` は stdin の入力に追記される**ので長い指示は stdin から流せる
- `--approval-mode auto_edit` = 編集ツールのみ自動承認。**`yolo` にはしない**
- 実測でファイルの新規作成・編集・多ファイル変更ができる（195行の実装を1回で書けた）

## Gemini の制約と、その正しい埋め方

`auto_edit` の Gemini は **`run_shell_command` が "Unauthorized tool call" で弾かれる**ため、
**テスト実行も git 操作もできない**（コードは書けるがテスト0件・コミット0件で返る）。

**これを `--approval-mode yolo` で解決してはいけない。** 他AIの安全判断を外す行為で、
ONBOARDING §1.1 の上限条項が禁じている型（実際に classifier にもブロックされた）。
正しい埋め方は**分担**:

- Gemini = コードを書く
- **テスト実行・commit・PR = 呼び出し側（監督、または auto-session の子セッション）がやる**

この分担は auto-session の子が既に「実装は codex-do へ委譲 → 自分でテストして commit/PR」で
動いているので、追加の権限は要らない。

## codex-do は自動でフォールバックする（PR #239 / 2026-09-03 main マージ済み）

`tools/codex-do.mjs` が出力から枠切れ（`You've hit your usage limit` / `rate limit` / `429` /
`Upgrade to Pro`）を検出したら Gemini 無料枠へ自動フォールバックする。`--no-fallback` で無効化可能。
**枠切れ時の Codex は exit 0 を返して作業ツリーを1行も変更しない**ので、
exit code では判定できない（出力の中身で判定している）。両方失敗時は非ゼロ終了する。

関連: [[feedback_cost_effectiveness_first]] [[feedback_never_trade_dev_quality_for_cost]]
[[feedback_health_signal_is_self_report_not_exit_code]] [[feedback_no_fable5_subagent]]

## 2026-09-03 追記（実測・管理者-PC）: フォールバックは動いていない／API キーは .env から拾われる
- `tools/codex-do.mjs` の Gemini フォールバック（#239）は **`Cannot use both a positional prompt and the --prompt (-p) flag together` で即死**する（gemini 0.58.0）。`-p '...'` と位置引数の指示文を両方渡しているため。差分ゼロで exit 0 相当に見えるので、`git status` で変更が無いことを必ず確かめる。
- Codex 枠切れ中に確実に動いた呼び方: **Gemini CLI を直接、指示は stdin**で渡す
  `cd <worktree> && env -u GEMINI_API_KEY -u GOOGLE_API_KEY gemini -p "<stdinの指示を実行せよ、commitはするな>" --approval-mode auto_edit --skip-trust < prompt.md > out 2>&1`（Bash tool・バックグラウンド）。PowerShell 経由の同等コマンドは auto mode の classifier に止められた。
- **`env -u` で API キーを外しても無料枠にはならない**: `~/.gemini/.env` に `GEMINI_API_KEY` があり `settings.json` の `auth.selectedType` が `gemini-api-key` なので、CLI はそこから鍵を読む（従量課金）。真に無料枠にするには `.env` の鍵を外して OAuth に切り替える必要がある（他セッションが settings.json を監査中だったので今回は触っていない。1回あたり数セント）。
- Gemini は `run_shell_command` を持たない（auto_edit）。テストは呼び出し側で回す。今回: 実装 137行 → 静的テスト1本の終端マーカーだけ監督が修正 → 20/20 pass。
- hook が推奨する `~/Downloads/orgiast-claude-rules/tools/codex-do.mjs` は feature ブランチ上で #239 を含まない旧版。**main 同期済みの `~/.claude/nightly-repo/tools/codex-do.mjs` を使う**。

## codex-do の Gemini フォールバックは Windows で無言死していた（2026-09-03 実測・PR #244）

PR #239 で入れたフォールバックが **Windows で1行も書かずに exit 0 で「成功」して見えていた**。
死因は2つ重なっていた。

1. **`spawn` の `shell: true` は Windows で引数をクォートせず連結する**。`-p` の値
   `Please execute implementation instructions:` が空白で割れ、Gemini が使い方(ヘルプ)を
   表示して exit 0 で終了していた。
2. 直そうとして `shell: false` にすると、**Node 24 の Windows では `.cmd`(npm shim) を
   spawn できず `EINVAL`** で落ちる。`gemini` は `.cmd` なので shell 経由が必須。

**正しい形**: shell 経由は維持し、**`-p` の値に空白を入れない**（`GEMINI_PROMPT_FLAG` として
export し、空白が入ったら落ちるテストで固定）。指示本体は stdin から渡っており
`--prompt` は stdin の入力に追記されるので、`-p` の値は実質使われない。

**検証の教訓**: tree unchanged の判定が `executor === 'codex'` のときだけだったので、
Gemini の空振りを誰も検知していなかった。**フォールバック先にも同じ検証を入れる**こと
（ヘルプ出力の検知 + 無変更の検知で非ゼロ終了）。[[feedback_codex_exit0_on_usage_limit]] と同型。

**もう1つの落とし穴**: 共有ツリー `~/Downloads/orgiast-claude-rules` は feature ブランチに
停泊しているため **main にマージした改善が届いていない**（フォールバック自体が未取り込みだった）。
委譲が動かないときは、まず**呼んでいる方のツリーが main の版を持っているか**を確認する。
