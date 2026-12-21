---
name: feedback-udisplay-runaway-treatment
description: USB DisplayLink 系(UDisplay.exe)の子プロセス暴走を3層で根絶する定石。Explorer/Claude Desktop フリーズの隠れ原因
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2b410f15-b55d-4581-919e-99725a8c552a
  modified: 2026-08-20T06:25:32.005Z
---

# USB DisplayLink (UDisplay) 暴走の根絶手順

USB ディスプレイアダプタ(GeChic/Virzen/generic の "UDisplay" 系)のドライバは、
**USBディスプレイの状態変化(スリープ復帰/接続変化)を trigger に子プロセスを spawn し、
その子が終了せず CPU を無限に食い続ける** 慢性バグを持つ。
実測: PID 1本で 15,000秒(4時間) の CPU 使用に達する例あり。

**Why:** 単純に kill するだけだと数時間で再発する。Explorer や Claude Desktop の
Electron renderer フリーズの隠れた主因になる(GPU/描画イベント連発 + CPU 圧迫)。

**How to apply:** 3層で断つ。**すべて admin (UAC) が要る**。

```powershell
# Step 1: 全 UDisplay プロセス kill
Get-Process UDisplay -ErrorAction SilentlyContinue | Stop-Process -Force

# Step 2: HKCU の autostart 削除 (user-mode daemon 停止)
Remove-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'UDisplay' -ErrorAction SilentlyContinue

# Step 3: サービス無効化 (再起動後の自動起動を止める)
Stop-Service UdisplayService -Force -ErrorAction SilentlyContinue
Set-Service UdisplayService -StartupType Disabled
```

Step 1 のみだと数時間で再発、Step 2 まで加えると次回ログインまで持つが再起動で復活、
**Step 3 まで揃えて初めて根絶**する。

## 副次症状のチェック

- Windows Event Viewer で `Resource-Exhaustion-Detector` が UDisplay.exe 由来で
  警告を出していないか(仮想メモリ枯渇の共犯者)
- 仮想 CD ドライブ (E:/F:/G: "UDisplay CDROM USB Device") が Antimalware に
  常時スキャンされていないか

## 根本対策

USB DisplayLink を廃止し、GPU 直結に移行する。GPU DP 出力に
DisplayPort→Mini-HDMI ケーブルで接続。ドライバ不要で暴走リスクゼロ。

## 関連

- [[project_pc_memory_upgrade]] - 移行計画の全体

## 索引の要約
- kill+HKCU削除+Service Disabled
