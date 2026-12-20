---
name: feedback-dotnet-screen-capture-dpi
description: ".NET (PowerShell/C#) で System.Windows.Forms.Screen でスクショ撮る時は SetProcessDpiAwarenessContext を呼ばないと DPI スケール分だけ縮んで部分キャプチャになる"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 33fcfaf4-121c-40f8-95d1-3204eec636b6
---

# .NET / PowerShell の Screen キャプチャは DPI-aware にしないと部分キャプチャになる

**ルール:** PowerShell や C# で `System.Windows.Forms.Screen.AllScreens` + `Graphics.CopyFromScreen` でスクショを撮るスクリプトを書く時は、必ずプロセス起動直後に `SetProcessDpiAwarenessContext(-4)` (PER_MONITOR_AWARE_V2) を呼んで DPI awareness を有効化する。

**Why:**
- Windows は default では DPI-unaware プロセスに「論理」座標を返す（DPI スケーリングを適用済みの縮んだ値）
- 1920x1080 物理モニタを 125% スケーリングで使うと `Screen.Bounds.Size` は 1536x864 を返す
- 150% スケーリングなら 1280x720
- これに気づかず `CopyFromScreen($bounds.X, $bounds.Y, 0, 0, $bounds.Size)` で撮ると画面の **左上 1/1.25 × 1/1.25 の部分だけが PNG に切り取られる**（DPI 等倍で領域を確保するため、論理座標サイズだと物理ピクセルの一部しか覆えない）
- 結果として「画面の左上クォーターしか映ってない」スクショが Discord に届く
- マルチモニタでスケール率が違う場合は per-monitor v2 が必須（`SetProcessDPIAware()` は system-DPI-aware のみ、process 起動時の主モニタ DPI に固定）

**How to apply:**
- Windows 10 1703+ なら `SetProcessDpiAwarenessContext(IntPtr(-4))` を最初に呼ぶ。失敗したら `SetProcessDPIAware()` に fallback
- PowerShell 雛形：
```powershell
Add-Type -Name DpiAware -Namespace W32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(System.IntPtr value);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
'@
if (-not [W32.DpiAware]::SetProcessDpiAwarenessContext([System.IntPtr]::new(-4))) {
    [W32.DpiAware]::SetProcessDPIAware() | Out-Null
}
Add-Type -AssemblyName System.Windows.Forms
# このあと [System.Windows.Forms.Screen]::AllScreens を呼ぶと物理ピクセル単位の値が返る
```
- alternative: マニフェストで `<dpiAwareness>PerMonitorV2</dpiAwareness>` を埋め込む（ps1 では難しいので API 呼び出し推奨）

**実例:** Display Monitor プロジェクト (2026-06-04)。T3shinsaiba PC で primary が 125%、TOSHIBA-TV 2 枚が 150% のマルチ DPI 環境。最初 1536x864 + 1280x720x2 で「画面の右下クォーターしか写ってない」スクショが Discord に届いて発覚。

**関連:** [[project_display_monitor]] / [[feedback_powershell_jp_script_pitfalls]]
