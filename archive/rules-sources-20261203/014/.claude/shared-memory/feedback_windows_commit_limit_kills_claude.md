---
name: feedback_windows_commit_limit_kills_claude
description: exit 3221226505 (0xC0000409) は Claude のバグでなく Windows のコミット制限枯渇。セッション溜め込み＋ページファイル手動固定が真因
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 17fc16f5-33b3-4982-a885-0627df744b40
  modified: 2026-08-20T06:08:19.982Z
---

`Error: Claude Code process exited with code 3221226505` は **Claude Code のバグではない**。
`3221226505` = `0xC0000409` = `STATUS_STACK_BUFFER_OVERRUN`（実際の意味は `__fastfail`＝プロセスが
メモリ確保に失敗して「続行不能」と自ら即死）。**Windows のコミット制限（RAM＋ページファイル）の枯渇**で起きる。

**紛らわしい点**: Node の libuv assertion（`!(handle->flags & UV_HANDLE_CLOSING)`）も
同じ `0xC0000409` / `-1073740791` を返す。**終了コードだけで原因を決めない**。
見分け方 = stderr に `Assertion failed:` があるか（あれば libuv、無ければコミット枯渇を疑う）。

## 診断手順（推定で終わらせない）

1. **イベントログが決定的**。`Get-WinEvent -FilterHashtable @{LogName='Application'; StartTime=(Get-Date).AddHours(-6)}`
   で `0x800705AF`（= `ERROR_COMMITMENT_LIMIT`「ページング ファイルが小さすぎるため…」）や
   `OutOfMemoryException` がクラッシュ時刻に並んでいれば確定。**巻き添えで pwsh や無関係なアプリも落ちる**のが特徴。
2. コミット余裕: `$os=Get-CimInstance Win32_OperatingSystem` の
   `(TotalVirtualMemorySize - FreeVirtualMemory)` / `TotalVirtualMemorySize`。**90%超で危険域**。
3. 消費元: `Get-Process | Group-Object ProcessName` で `PrivateMemorySize64` を合計する
   （WorkingSet ではなくコミットで見る。予約だけで未使用のメモリも上限を食うため）。

## 実測（2026-08-20 / kim の作業PC）

- コミット **91.8 GB / 上限 95.9 GB = 96%**（上限の内訳 = RAM 63.9 GB ＋ **ページファイル 32 GB 手動固定**、自動管理OFF）
- 最大消費者は **`claude` プロセス 67本 = 31.4 GB**（1本あたり平均 **481 MB**）。Chrome 87本(18.8GB)より多い
- 孤児ではなく**全部 VSCode で開いたままの実セッション**（54本が VSCode 直下、最古は **10日前**）
- 2日以上放置の15本を終了 → **7.8 GB 回収**、96% → 87%。会話履歴(`.jsonl`)は無傷で後から再開できた

## 対処（効果順）

1. **ページファイルを「システム管理」に戻す**（`Set-CimInstance` で `AutomaticManagedPagefile=$true`。要管理者＋再起動）。
   手動固定のままだとコミット上限が RAM+固定値で天井になる。**現在使用量が少なくても上限が効く**ので、
   「pagefile は 238MB しか使ってない」は無視して良い。
2. **セッションを溜めない**。1本 ≈ 480MB のコミットを常時食う。`/session-close` で閉じる運用は
   トークン効率だけでなく**このPCの安定性そのもの**に効く → [[feedback_split_sessions_per_task]]
3. 終了は必ず **PID 指定**。`taskkill /IM claude.exe` 型の一括killは稼働中セッションを巻き添えにする
   → [[feedback_no_mass_taskkill_chrome]]。自分の祖先PIDを親子チェーンで辿って除外すること。

## 誤診しやすいポイント（2026-08-20 に実際に踏んだ）

- **「イベントログに node.exe / Code.exe の Application Error が無い」を「V8 単体 OOM の証拠」と読むのは誤り**。
  `__fastfail` は WER に faulting module を残さないので、記録が無いことは何の切り分けにもならない。
  見るのは「同時刻に別プロセスが落ちているか」と**コミット率**。
  例: crashpad_handler.exe(0xc0000409) や backgroundTaskHost.exe が近接時刻に落ちていたら巻き添えシグナル。
- **WER の `LiveKernelEvent 141` と `BlueScreen P1:50` はノイズ**。前者は GPU/ドライバの TDR、
  後者はそのライブダンプであって**実際のブルースクリーンではない**（実際に落ちたなら
  System ログに Kernel-Power 41 / 6008 が残る。無ければ一度も再起動していない）。
  件数が多くて目を引くが（実測: 10日で 136 件）、exit 3221226505 とは無関係。別件として扱う。
- **対処として `NODE_OPTIONS=--max-old-space-size` を上げるのは逆効果**。
  V8 既定上限(4288MB)はプロセス単体の話で、コミット上限が縛っている場面で上限を上げると
  1セッションがより大きく膨らむことを許すだけで、**巻き添えを広げる**。

**Why**: 症状が「Claude が突然死ぬ」なので Claude 側を疑ってログを掘りがちだが、実際は環境側の資源枯渇で、
**同時刻に無関係なアプリも落ちている**のが決定的な手がかり。ここを見れば数分で確定する。

**How to apply**: `exited with code 3221226505` を見たら、まず stderr に `Assertion failed:` があるか確認し、
無ければ**イベントログとコミット率**を見る。Claude のコードを読み始める前にこれをやる。
