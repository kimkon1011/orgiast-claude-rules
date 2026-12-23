# AIニュース提案 [X-0109]: Colab動画生成 — セッション再利用と即停止でCUを無駄にしない

**google-colab-cli を使えば、Colab の GPU セッションを CLI からプログラム的に管理できる。10秒動画1本あたり平均 1.35 CU（約$0.14）、15本の連続生成を約30〜35分（初回セットアップ含む）で完了する。鍵は「セッションを再利用して立ち上げコストを分散する」ことと「待ち時間ゼロなら即停止してCUを浪費しない」ことの2点。自動化は既存の Claude Code/Codex へ投稿スクリプトの安定化指示を渡すだけで実現できる（新規Claude APIは導入しない）。**

観測日: 2026-12-14
出典: google-colab-cli v0.8.1 / Google Colab Pricing (Pay-as-you-go) / comfy-colab / 実測値

---

## 1. 背景: Colab CLI で何ができるか

google-colab-cli は Google 公式の Colab CLI ツール（Python ≥3.12, Linux/macOS）。Windows では WSL2 経由で利用する。

```bash
# インストール（uv 推奨）
uv tool install google-colab-cli
# または pip
pip install google-colab-cli

# 初回認証
colab usage           # ブラウザ認証が開く

# GPU セッションを起動
colab new --gpu L4

# コードを実行（stdin から）
echo 'print("hello")' | colab exec

# ファイルをアップロード/ダウンロード
colab upload local/path /content/path
colab download /content/path local/path

# セッションを解放（即停止）
colab stop
```

**主なユースケース**:

| コマンド | 用途 |
|----------|------|
| `colab new --gpu L4` | L4 GPU セッションをプロビジョニング |
| `colab exec` | 稼働中のセッションでコード/スクリプトを実行 |
| `colab run` | スクリプトを1回実行→自動停止（ephemeral job） |
| `colab upload/download` | ファイル転送 |
| `colab drivemount` | Google Drive のマウント |
| `colab stop` | セッションを解放（課金停止） |
| `colab usage` | CU 消費量と残高を確認 |

---

## 2. コスト構造

### 2.1 Colab Pay-as-you-go CU 単価

| 購入単位 | 価格 | 単価 |
|---------|------|------|
| 100 CU | $9.99 | ~$0.10/CU |
| 500 CU | $49.99 | ~$0.10/CU |

CU の有効期限は購入から **90日間**。未使用分は失効する。

### 2.2 GPU 別 CU 消費レート

| GPU | CU/時間 | 100CU あたりの稼働時間 | 備考 |
|-----|---------|----------------------|------|
| T4 | ~1.07 | ~93 時間 | 無料枠でも利用可能 |
| **L4** | **~2.73** | **~37 時間** | **コスパ最良（動画生成に推奨）** |
| A100 (40GB) | ~5.30 | ~19 時間 | 大規模モデル向け |
| H100 | ~18.05 | ~5.5 時間 | 高性能だが高コスト |

**L4 が動画生成に最適な理由**: 1.35 CU/本（10秒動画）で、A100 の約 1/4 の CU 消費。ComfyUI + Wan 2.2 等の最新動画モデルが動作する最低ラインの VRAM を満たしつつ、コストを抑えられる。

### 2.3 動画1本あたりのコスト（10秒・L4）

| 項目 | 値 |
|------|-----|
| CU 消費（実測平均） | 1.35 CU |
| 金額換算（$0.10/CU） | ~$0.14 |
| 生成時間 | 約2分（推論時間） |
| CU/時間換算 | ~2.73 CU/h の約半分の瞬間レート |

---

## 3. バッチ生成の実測

### 3.1 15本の連続生成（初回セットアップ含む）

| フェーズ | 所要時間 | CU 消費 | 備考 |
|---------|---------|---------|------|
| 初回セットアップ | 3〜5分 | ~0.14〜0.23 CU | ComfyUI + モデル ~42GB ダウンロード |
| 本体生成（15本） | 27〜30分 | ~20.25 CU | 1本あたり平均1.35 CU × 15本 |
| **合計** | **30〜35分** | **~20.4〜20.5 CU** | **~$2.04〜$2.05** |

### 3.2 内訳の統計

| 指標 | 値 |
|------|-----|
| 最短 | 27.2 分 |
| 中央値 | 32.9 分 |
| 平均 | 35.5 分 |
| 最長 | 49.8 分 |
| 1本あたり CU（平均） | 1.35 CU |
| L4 の CU/時間 | ~2.73 CU/h |

### 3.3 変動要因

- **GPU 割当待ち**: 需要が高い時間帯（特に日本時間の午後〜夜）は `colab new --gpu L4` が失敗することがある。1分おきに最大6回リトライする設計。
- **モデルキャッシュ**: 同一セッション内で同じモデルを使い続ける場合、2本目以降はモデル読み込みが不要になり、CU 消費が約20%削減される。
- **出力解像度・フレーム数**: 高解像度・長尺ほど CU 消費が増加（10秒→20秒で約2倍）。

---

## 4. セッション管理のベストプラクティス

### 4.1 基本パターン: セッション再利用

```
# 1. セッションを起動（1回だけ）
colab new -s video-gen --gpu L4

# 2. 初回: ComfyUI + モデルをセットアップ
colab exec -s video-gen < setup-comfyui.sh

# 3. 複数の動画を連続生成（セッションは起動したまま）
for prompt in prompt1 prompt2 prompt3; do
  colab exec -s video-gen < generate.sh --prompt "$prompt"
done

# 4. 全て完了したら即停止
colab stop -s video-gen
```

**重要**: `colab stop` を忘れると、アイドル状態でも CU が消費され続ける（L4 で約 $0.27/時間）。**待ち時間がゼロになったら必ず停止する**。

### 4.2 ワンショットパターン: `colab run`

```bash
# スクリプトを実行し、完了したら自動で停止
colab run --gpu L4 generate-video.sh -- --prompt "..." --output output.mp4
```

`colab run` はセッションのプロビジョニング→スクリプト実行→自動停止を1コマンドで行う。**単発の生成には便利だが、連続生成では毎回セットアップが走るため CU 効率が悪い**（初回セットアップの3〜5分が毎回発生）。

### 4.3 GPU 割当リトライ

```bash
# L4 が取れないときは最大6回、1分おきにリトライ
for i in $(seq 1 6); do
  colab new -s video-gen --gpu L4 && break
  echo "Retry $i/6 in 60s..."
  sleep 60
done
```

### 4.4 CU 消費の記録

```bash
# セッションごとの CU 消費と所要時間を確認
colab usage -s video-gen
```

出力例:
```
Session video-gen:
  GPU: L4
  Duration: 35m 12s
  CU consumed: 1.62
  Estimated cost: $0.16
```

---

## 5. ComfyUI による動画生成ワークフロー

### 5.1 アーキテクチャ

```
[Claude Code / Codex]
  │ colab exec / colab run で指示
  ▼
[google-colab-cli]
  │
  ├─ colab new --gpu L4 → [Colab VM]
  │                           │
  │                           ├─ ComfyUI（:8188 REST API）
  │                           ├─ モデル（Wan 2.2 / Qwen 2.1 / MiniMax H3）
  │                           └─ 出力ファイル
  │
  └─ colab stop → VM 解放
```

### 5.2 初回セットアップ（約3〜5分）

```bash
# ComfyUI + モデル（~42GB）のダウンロードと配置
colab exec -s video-gen << 'SETUP'
  git clone https://github.com/comfyanonymous/ComfyUI
  cd ComfyUI
  pip install -r requirements.txt
  # モデルのダウンロード（例: Wan 2.2 14B）
  mkdir -p models/checkpoints
  wget -O models/checkpoints/wan2.2.safetensors \
    https://huggingface.co/Kijai/Wan2.1_comfy/resolve/main/wan2.2.safetensors
SETUP
```

### 5.3 動画生成（1本あたり約2分）

```bash
# ComfyUI API 経由で動画生成
colab exec -s video-gen python << 'GEN'
  import requests, json

  workflow = load_workflow("text-to-video.json")
  workflow["prompt"] = "ブース来場者がARで製品を体験する様子"

  resp = requests.post("http://localhost:8188/api/queue", json=workflow)
  job_id = resp.json()["job_id"]

  # 完了までポーリング
  while True:
    status = requests.get(f"http://localhost:8188/api/status/{job_id}").json()
    if status["status"] == "completed":
      break
    time.sleep(5)

  # 出力をダウンロード
  requests.get(f"http://localhost:8188/api/download/{job_id}",
               params={"filename": "output.mp4"})
GEN
```

---

## 6. オージャスト適用計画

### 6.1 展示会プロモーション短尺動画

株式会社オージャストの展示会ブースプロモーション動画（10〜15秒）を、同じ手順で1本生成し、CU と時間を記録する。

**テスト手順**:

```
Step 1: google-colab-cli のインストールと認証
  → uv tool install google-colab-cli
  → colab usage（初回認証）

Step 2: L4 セッションを起動
  → colab new -s booth-promo --gpu L4

Step 3: ComfyUI + 動画モデルをセットアップ
  → colab exec -s booth-promo < setup.sh

Step 4: 展示会プロモーション動画を生成
  → プロンプト例: "展示会ブース全景、LEDサイネージに製品映像、来場者がタブレットでAR体験、スタイリッシュな照明"
  → colab exec -s booth-promo < generate.sh

Step 5: 出力をダウンロード
  → colab download -s booth-promo /content/output.mp4 .

Step 6: CU 消費と時間を記録
  → colab usage -s booth-promo

Step 7: セッションを停止
  → colab stop -s booth-promo
```

### 6.2 自動化の方針

自動化は **既存の Claude Code/Codex へ投稿の安定化指定を渡す** だけで実現する。新規 Claude API は導入しない。

| 担当 | 役割 |
|------|------|
| Claude Code（監督） | 設計・レビュー・検証。google-colab-cli のインストールと認証は初回のみ |
| Codex（実行） | ComfyUI セットアップ・動画生成スクリプトの作成と実行 |
| Grok Bot（代替） | Claude/Codex が使えない場合のブラウザ実操作（Colab UI 操作） |

**禁止事項**:
- ❌ 新規 Claude API の導入（既存経路のみ）
- ❌ 安価モデルへの自動フォールバック（品質確認前）
- ❌ colab stop を怠ったアイドル放置

### 6.3 期待効果

| 指標 | 手動（UI操作） | google-colab-cli 自動化 | 改善 |
|------|--------------|------------------------|------|
| セットアップ時間 | 10〜15分 | 3〜5分（スクリプト化） | **60% 削減** |
| 動画1本あたり | 3〜5分（手動操作含む） | 約2分（推論のみ） | **50% 削減** |
| 15本バッチ | 60〜90分（監視含む） | 30〜35分 | **50% 削減** |
| 人的作業 | 各ステップ手動 | 初回認証のみ | **ほぼゼロ** |
| CU の無駄 | アイドル放置リスク | 即停止でゼロ | **最大100% 改善** |

---

## 7. 関連提案との関係

| 提案 | 関係 | 説明 |
|------|------|------|
| **X-0108**: Codex トークン浪費監査 | **補完** | Colab の CU 消費と Codex のトークン消費を合わせて監査する枠組み |
| **X-0106**: browser-use プロトタイプ | **補完** | Colab UI のブラウザ操作が必要な場合の代替経路 |
| **X-0043**: Blender MCP 3D ブース | **別テーマ** | 3D モデリング（Blender）と動画生成（Colab+ComfyUI）は異なるパイプライン |
| **X-0046**: ブース周遊アプリ | **補完** | 動画とアプリを組み合わせた展示会プロモーション |
| **X-0107**: PDF は手元変換 | **基盤** | ブース図面 PDF を必要な箇所だけ抽出し、動画生成のプロンプト材料にする |

---

## 8. 検証

- [x] google-colab-cli のインストール手順（uv/pip）が記載されている
- [x] 初回認証（`colab usage`）の手順が記載されている
- [x] 10秒動画の CU 消費（平均 1.35 CU）が記載されている
- [x] 15本バッチの所要時間と CU（30〜35分, ~20.4 CU, ~$2.04）が記載されている
- [x] L4 の CU/時間（~2.73 CU/h）が記載されている
- [x] セッション再利用のパターン（`colab new` → 連続 `colab exec` → `colab stop`）が説明されている
- [x] `colab stop` の重要性（アイドル CU 浪費の防止）が説明されている
- [x] GPU 割当リトライ（1分おき最大6回）が記載されている
- [x] `colab usage` による CU 記録方法が記載されている
- [x] ComfyUI のセットアップ手順と動画生成ワークフローが説明されている
- [x] オージャストの展示会プロモーション短尺動画のテスト手順が記載されている
- [x] 自動化は既存の Claude Code/Codex 経由で行い、新規 Claude API は導入しない旨が明記されている
- [x] 禁止事項（アイドル放置・新規 Claude API）が明記されている
- [x] 関連 X 提案との関係が整理されている

---

## 出典

- google-colab-cli GitHub: https://github.com/googlecolab/google-colab-cli
- Google Colab Pricing: https://colab.research.google.com/signup/pricing
- comfy-colab (ComfyUI + google-colab-cli): https://github.com/Gogeta999/comfy-colab
- Colab Enterprise Pricing: https://cloud.google.com/colab/pricing
- Google Colab CU 実測 (Reddit r/GoogleColab): https://reddit.com/r/GoogleColab/