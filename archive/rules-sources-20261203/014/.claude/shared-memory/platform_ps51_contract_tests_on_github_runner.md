---
name: platform_ps51_contract_tests_on_github_runner
description: Node から powershell.exe(5.1) を呼ぶテストが GitHub Windows ランナーだけで落ちる2つの罠: ①pwsh の PSModulePath 継承で 5.1 が PS7 モジュールを読み Get-FileHash 消失/TypeData 重複 → $PSHOME\Modules から明示 Import ②os.tmpdir() が 8.3 短縮名(RUNNER~1)で GetFullPath が長い名前に展開 → 期待値も GetFullPath で正規化
metadata:
  type: feedback
  originSessionId: 00c807ca-c1e4-4469-b74b-840a695ffc78
  modified: 2026-10-26T11:46:46.177Z
---

**Node の `node --test` から `powershell.exe -File fixture.ps1` を呼ぶ契約テストは、kim-PC で通っても GitHub の Windows ランナーで落ちる（2026-10-26 PR #1146 で4回 push し直した）。**

罠1: ランナーの step は pwsh(7) → node → powershell.exe(5.1) の順で起動し、**PS7 の `PSModulePath` を 5.1 が継承**する。`Import-Module Microsoft.PowerShell.Utility` が名前解決で PS7 版を掴み、`Get-FileHash` が消える／`Microsoft.PowerShell.Security` が「TypeData ObjectSecurity: member already present」(FormatXmlUpdateException=終了エラー、`-ErrorAction` では抑えられない) を出す。
→ 対策: `Import-Module (Join-Path $PSHOME "Modules\$m\$m.psd1")` と **5.1 自身のパスを明示**し、必要コマンドは `Get-Command` で存在確認する。

罠2: ランナーの `os.tmpdir()` は `C:\Users\RUNNER~1\AppData\Local\Temp`（8.3 短縮名）。.NET Framework の `[IO.Path]::GetFullPath` は実在パスの短縮セグメントを**長い名前に展開**するので、resolver が正規化した値と未正規化の `$env:...` を `Contains`/`-eq` で比べると不一致になる（kim-PC のユーザー名に短縮名が無いので再現しない）。
→ 対策: 比較は両辺とも `[IO.Path]::GetFullPath` で正規化。本体コード側も同様（register-task-hide-guard.ps1 のマーカー判定を修正した）。

**Why**: 監督の「ローカルで3件 pass」は CI 緑の証拠にならない。環境差（モジュールパス・短縮名）を先に潰さないと push→CI 8分待ち→失敗の往復が4回になった。

**How to apply**: PS5.1 fixture を書くときは最初から ①`$PSHOME` 明示 Import ②パス比較は GetFullPath 正規化 ③`$PSModuleAutoLoadingPreference='None'` はモックより前にモジュールを読んでから、の3点を入れる。CI の失敗ログは `gh run view --job <id> --log-failed | grep -A 14 "✖ failing tests:"` で失敗テスト名と throw メッセージが一度に取れる。

[[feedback_powershell_jp_script_pitfalls]] [[project_task_hide_guard_converge_rollout]]
