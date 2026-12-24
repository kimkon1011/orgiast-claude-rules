---
name: project-pc-memory-upgrade
description: ユーザーの作業PCのメモリ増設プロジェクト（2026年DDR4高騰下での中古調達検討）
metadata: 
  node_type: memory
  type: project
  originSessionId: 2b410f15-b55d-4581-919e-99725a8c552a
  modified: 2026-08-20T06:25:05.619Z
---

# PC メモリ増設プロジェクト (2026-05 開始)

## PC スペック (作業マシン)

- メーカー: MSI / マザーボード MS-7C76 (B560 または Z490 系)
- CPU: Intel Core i7-10700 (LGA1200, Comet Lake, 8C/16T, 公式 DDR4-2933 サポート)
- 現行メモリ: **Micron 8ATF2G64AZ-3G2E1 16GB × 4枚 = 64GB DDR4-3200 (3200動作)** ← 増設完了・2026-08-20 実測
- (旧) Crucial CT8G4DFRA266.C8FJ × 4枚 = 32GB DDR4-2666
- スロット: 4/4 全埋まり (最大 64GB)
- ストレージ: C: SSD 466GB (Crucial CT500P2SSD8) / D: HDD 1.86TB (Samsung HD204UI)
- OS: Windows 11 Pro

## 完了済み

- **2026-05-20: ページファイルを D: (HDD) → C: (SSD) に移設**
  - 初期 8192MB / 最大 32768MB の固定サイズ
  - AutomaticManagedPagefile = False
  - 移設後メモリ使用率 91% → 36% (再起動直後)、体感大幅改善

- **2026-08-20 実測で 64GB 増設済みを確認** (Total 63.9GB / Free 13.1GB = 使用率約79%)
  - **訂正 (2026-08-20 実測): `exit 3221226505` の真因は「プロセス単体の V8 ヒープ OOM」ではなく
    システム全体の「コミット制限の枯渇」だった。** 根拠:
    ①イベントログのクラッシュ時刻に `0x800705AF`(ERROR_COMMITMENT_LIMIT「ページング ファイルが小さすぎる」)と
    OutOfMemoryException が並び、**pwsh やスマホ連携アプリなど無関係なプロセスも同時に落ちていた**
    （単体ヒープ OOM ならこの巻き添えは起きない）
    ②コミットが **91.8GB / 上限 95.9GB = 96%**。上限は RAM 63.9GB ＋ **ページファイル 32GB 手動固定**で天井
    ③claude プロセスは **67本で合計31.4GB**（1本平均481MB・最大673MB）＝ V8 上限 4288MB には全く届いていない
  - ⚠️ **`NODE_OPTIONS=--max-old-space-size=8192` は入れない**
    （**2026-08-20 に別セッションが誤診断で kim に `setx` させてしまい、同日内に削除して元に戻した**。
    HKCU\Environment の NODE_OPTIONS を Remove-ItemProperty で削除し、新プロセスの heap_size_limit が
    既定 4288MB に戻ったことを実測確認済み。現在は未設定が正しい状態）。
    コミット上限が縛っている状態で1プロセスの予約枠を増やすと**枯渇を悪化させる**。
    正しい対処は ①ページファイルをシステム管理に戻す ②セッションを溜めない（1本≈480MB を常時消費）。
    詳細 → [[feedback_windows_commit_limit_kills_claude]]

## (完了) 64GB へのメモリ増設

**Why:** 32GB が常時 91% 使用で逼迫。ページング SSD 化で当面しのげているが、根本的には容量倍増が望ましい。

**How to apply:** 16GB×4 (合計64GB) または 32GB×2 への総入替を検討。スロット全埋まりなので8GB×4は捨てて全交換。

## 2026年DDR4高騰の状況

- Crucial (Micron) が 2026年2月に DDR4 出荷停止
- DDR4 価格は 2025年7月比 約3倍、DDR5 は 4.4倍
- 改善見込みは 2026年中盤〜2027年前半
- 新品 16GB×4 キット = ¥75,000〜90,000+ (異常価格)
- 中古 16GB×4 = ¥35,000〜45,000

## 買い時候補 (2026-05-20 時点)

**第一候補: Yahoo!フリマ Kingston KVR32N22S8/16 4枚 ¥40,980**
- DDR4-3200, 1Rx8 CL22, UDIMM non-ECC, 同型番4枚揃い
- memtest86 確認済 (出品者写真あり)
- 同出品者の Micron OEM 版 ¥42,480 もあるが ¥1,500高い (中身チップは同じMicron)

## 互換性メモ

- i7-10700 は公式 DDR4-2933 までだが、JEDEC DDR4-3200 スティックは 2933 にダウンクロックで動作
- BIOS で XMP 有効化すれば 3200 動作の可能性あり
- ECC RDIMM (HP Z440など由来) は物理形状が違うので絶対NG
- 4枚混在は不可、必ず同型番で揃える

## NGパターン (買ってはダメな例の蓄積)

- CFD 8GB DDR3 × 4 (¥1,599) — DDR3 で物理非互換、実は DDR2 表記ミスの可能性
- Crucial 8GB DDR4-2666 × 4 (¥14,980) — 同容量で増設にならない
- Samsung 4GB DDR4-2400 × 4 (¥11~) — 容量半減でダウングレード
- Samsung/Micron 16GB ECC RDIMM × 4 (¥19,800) — サーバー用で物理非互換
- Crucial DDR4-2400 16GB × 4 (¥36,000) — 64GB達成だが速度が現状より遅い

## USBディスプレイ廃止・6画面化 計画 (2026-06 追加)

現状: モニター4台 (GTX 1070 Ti DVI×1 + HDMI×1 + USB DisplayLink×2 = Virzen VD01 系ポータブル)
問題: UDisplay ドライバが慢性的に暴走(子プロセス湧出→CPU圧迫→Claude/Explorer フリーズ)。
根絶: (a) UDisplay 全プロセス kill (b) HKCU\...\Run\UDisplay 削除 (c) UdisplayService StartType=Disabled

**移行プラン**: GPU (GTX 1070 Ti) の DP × 3 が未使用(2つは保護キャップ付き)。**iGPU 有効化不要**で 4画面まで直結化可能:
- GPU DVI → モニター1 (現状のまま)
- GPU HDMI → モニター2 (現状のまま)
- GPU DP1 → Virzen VD01 #1 (新規)
- GPU DP2 → Virzen VD01 #2 (新規)

**必要品**: **DisplayPort → Mini HDMI 直結ケーブル 1.5m 4K@60Hz × 2本** (Amazon [B0D4YQN2GH](https://www.amazon.co.jp/-/en/DisplayPort-Portable-Projector-Unidirectional-Resistant/dp/B0D4YQN2GH) 各 ¥1,500〜2,500) + Virzen 用 15V/2A AC アダプタ(既存)

**6画面化(将来)**: BIOS で iGPU 有効化 → マザボ HDMI + DP から +2画面 = 合計6画面

## 関連メモリ

- [[user_role]] - ユーザーは経営者で時給高い、新品 vs 中古の判断はトラブル時間込みで考える
- [[feedback_windows_commit_limit_kills_claude]] - ページファイル手動固定でコミット制限枯渇の罠

## 索引の要約
- 64GB DDR4-3200/Virzen VD01×2はDP→miniHDMI B0D4YQN2GH
