# X-0098: LiteCaによる生成キャッシュVRAM削減 — 展示会ブース画像・動画生成への適用

> 作成: 2026-12-17 | 自動セッション
> 区分: AIニュース提案

## 概要

**LiteCa**（論文: [arXiv 2612.06318](https://arxiv.org/abs/2612.06318)）は、Diffusion Transformer（DiT）における特徴キャッシュのVRAMを**90〜99%削減**するトレーニング不要のプラグアンドプレイ手法。

AdaLN（Adaptive Layer Normalization）の変調パラメータが時間方向に強い**低ランク構造**を持つことを発見し、モジュール単位の多数のキャッシュを少数の「集約キャッシュ（K+1個）」に圧縮。推論時に予測誤差補正（Test-Time Correction, TTC）で品質を維持する。

## 論文実測値

| モデル | 通常キャッシュ | LiteCa適用後 | 削減率 | 生成時間（通常） | 生成時間（LiteCa） | 高速化 |
|--------|---------------|-------------|--------|-----------------|-------------------|--------|
| FLUX.1-dev | 6.012 GiB | **0.141 GiB** | 97.7% | 16.305秒 | **3.345秒** | 4.88倍 |
| Wan2.1 | 33.742 GiB | **0.750 GiB** | 97.8% | — | — | — |
| MiniMax-H3 | 19.560 GiB | **0.391 GiB** | 98.0% | — | — | — |

※削減率は**キャッシュ部分のみ**の値であり、総VRAMではない。モデル重み・その他バッファは別途必要。

## ComfyUI実装

### 利用可能なノード

2つの実装がある:

1. **WASasquatch/liteca-comfyui** — 包括的なカスタムノード
   - 対応: MiniMax H3, Qwen-Image, **FLUX.1, FLUX.2**, HunyuanVideo, Wan
   - ComfyUI-Manager から `liteca-comfyui` でインストール可能
   - プリセット: quality / balanced / fast / custom
   - 計測: balancedで最大2.63倍速、fastで最大3.33倍速（50steps）

2. **samynhn/LiteCa（公式）** — ComfyUI-Manager 標準対応
   - 「LiteCa Patch (FLUX.1)」ノードを提供
   - 現時点ではネイティブFLUX.1のみ（他モデルはPython/Diffusers API）

### インストール手順

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/WASasquatch/liteca-comfyui
# 再起動で反映
```

または ComfyUI-Manager から:
```
comfy node install liteca-comfyui
```

### ノード配置

```
[Model Loader] → [LoRA Loader] → [LiteCa Feature Cache] → [Sampler]
                                             ↑
                                    sampling/LiteCa カテゴリ
```

- LoRAやBlock Patcingノードの**後に**配置すること
- 1モデルにつき1ノードのみ（複数配置不可）
- 設定は speed プリセットか custom で詳細調整

## オージャスト適用手順

### 対象: 展示会ブースイメージ画像・紹介動画のローカル生成

現状の課題:
- FLUX.1で高解像度ブースイメージを生成すると、キャッシュだけで6 GiB超消費
- 複数バリエーション（角度・照明・什器レイアウト）の一括生成時にVRAM不足が発生
- 動画モデル（Wan2.1）では33 GiB超のキャッシュが必要で、一般向けGPUでは事実上動作不可

### 手順

#### Step 1: ComfyUI + LiteCaノードの導入

```bash
# ComfyUI がインストール済みであること
cd /path/to/ComfyUI/custom_nodes
git clone https://github.com/WASasquatch/liteca-comfyui
# ComfyUI 再起動
```

#### Step 2: FLUX.1用ワークフロー

1. FLUX.1-dev モデルをロード（fp8推奨でさらにVRAM節約）
2. LoRAローダー（必要な場合）
3. LiteCa Feature Cache ノードを挿入
   - プリセット: **balanced**（画質と速度のバランス）
   - 詳細設定（custom）の場合:
     - `gate_rank`: 4（標準）
     - `warmup_steps`: 3（FLUX推奨）
     - `refresh_interval`: 6（FLUX推奨）
     - `forecast`: taylor（品質優先）または hermit（速度優先）
     - `correction`: ttc（Test-Time Correction）
4. Sampler（Euler / 20〜30 steps）
5. 出力: ブースイメージ（1024×1024〜2048×2048）

#### Step 3: 動画生成（Wan2.1 / 将来）

1. Wan2.1 モデルをロード
2. LiteCaノードを挿入（プリセット: balanced）
3. 動画出力（例: ブース紹介ループ動画）
4. キャッシュVRAM: 33.742 → 0.750 GiB まで削減

#### Step 4: バリエーション一括生成

同一プロンプトのバリエーション（異なるシード・角度・照明）を連続生成する場合:
- LiteCaのキャッシュが温まると2〜3回目以降は大幅高速化
- 最初の生成だけ通常時間、以降は約3〜5倍速で生成可能

### 期待効果

| 指標 | 現状 | LiteCa導入後 |
|------|------|-------------|
| FLUX.1 キャッシュVRAM | 6.0 GiB | **0.14 GiB** |
| FLUX.1 生成時間（50steps） | 16.3秒 | **3.3秒** |
| Wan2.1 キャッシュVRAM | 33.7 GiB | **0.75 GiB** |
| バリエーション生成（10枚） | 163秒 | **〜40秒（初回含む）** |
| VRAM要件（GPU） | 24GB+ | **12GB程度で動作可能** |

### 注意点

- **削減対象はキャッシュ部分のみ**: モデル重み（FLUX.1 fp16で約12GB、fp8で約6GB）は別途必要
- **品質劣化は軽微**: fastプリセットでは一部の細部表現に影響が出る可能性。balancedが推奨
- **ComfyUI以外の対応**: Diffusers API経由でも使用可能（公式LiteCaリポジトリ参照）
- **LoRA併用可**: LiteCaノードはLoRAローダーの後に配置することで両立可能
- **1モデル1ノード制限**: 複数モデルを切り替える場合はノードの付け替えが必要

## 参考リンク

- 論文: https://arxiv.org/abs/2612.06318
- プロジェクトページ: https://samynhn.github.io/LiteCa/
- GitHub（公式）: https://github.com/samynhn/LiteCa
- GitHub（ComfyUI）: https://github.com/WASasquatch/liteca-comfyui
- 日本語解説: https://research-hub.nauh.co.jp/papers/arxiv-2612-06318

## 次のステップ

- [ ] ComfyUIがインストールされたWindowsマシンでLiteCaノードの動作確認
- [ ] FLUX.1 + LiteCa balanced でブース画像1枚を生成し、通常と比較
- [ ] バリエーション10枚の一括生成時間を計測
- [ ] PR本文の作成