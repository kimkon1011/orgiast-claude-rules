---
name: reference_kim_pc_hardware
description: kim-PC（DESKTOP-2D0R4LI）の構成。メモリは上限64GBで増設不可、遅さの主因はCPU、Dドライブ2TB HDDを退避先に使う
metadata:
  node_type: memory
  type: reference
  originSessionId: 40471c6d-4e01-44eb-95ae-45f44db2e140
  modified: 2026-11-18T11:00:59.051Z
---

kim-PC = DESKTOP-2D0R4LI（MSI MS-7C76、i7-10700 8コア16スレッド）。2026-11-15 実測。

- メモリ 64GB（16GB×4枚、DDR4-3200）。マザーボードの上限も 64GB で増設はできない。「メモリを増やせば速くなるか」と聞かれたら「できない／効かない」と答える
- 遅さの主因は CPU 100% 張り付き（Claude 42プロセスで約39%）。軽くするにはセッション数を減らすか、CPU 更新か、2台目の PC へ分散する
- C: NVMe 500GB（2026-11-15 時点で空き 20GB）。D: SATA HDD 2TB（空き約 1.45TB）。古いデータの退避先は D:\Archive
- C ドライブの大物: hiberfil.sys 25.6GB、%LOCALAPPDATA%\claude-backup-staging 21GB（backup-claude-to-drive.ps1 の作業用控え）、npm-cache、Temp
- 全フォルダの容量集計は Get-ChildItem だと10分以上かかる。robocopy <dir> C:\__nul__ /L /S /NJH /NFL /NDL /BYTES /XJ /MT:16 の Bytes 行なら数分で終わる（最後の exit 9 は robocopy の戻り値で、失敗ではない）
- powercfg /h off は管理者権限が必要（通常権限では exit 1）
- ディスプレイ5台構成（2026-11-18 実測）: GTX 1070 Ti は同時4台まで。5台目はマザーボード側の DisplayPort（i7-10700 内蔵 UHD 630）を使う。BIOS「IGDマルチモニタ=有効」（グラフィックアダプタの開始=PEG のまま）。Intel ドライバーは Windows Update に無く、Intel 公式ミラー downloadmirror.intel.com/929187/gfx_win_101.2145.exe を `-s` で導入（UAC 1回、exit 1014 でも動作OK）。拡張しても参加しない出力は ChangeDisplaySettingsEx で attach（PowerShell では $null でなく [NullString]::Value を渡す）。Sage Display Manager の仮想ディスプレイ DISPLAY5〜8 は無関係。DISPLAY1 は IODATA の古い4:3モニター（最大 1280x1024@60Hz）。1920x1080 を入れると「許容範囲外」になる。attach 時は EnumDisplaySettings で対応解像度を確認してから設定する
