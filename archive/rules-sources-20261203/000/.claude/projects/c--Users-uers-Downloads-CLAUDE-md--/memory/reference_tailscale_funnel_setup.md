---
name: reference-tailscale-funnel-setup
description: Tailscale Funnel で恒久 HTTPS URL を出す手順（自分のドメイン不要、無料、ngrok 代替）
metadata: 
  node_type: memory
  type: reference
  originSessionId: 29fae6e6-a439-4aed-98a9-acd2779d7887
---

PC 上のローカルサーバ（任意ポート）を **恒久 HTTPS 公開 URL** で外部からアクセス可能にしたいときの最短手順。Cloudflare Tunnel と違って独自ドメイン不要、Tailscale 側のサブドメインがもらえる。

## 環境

- Windows: `winget install --id Tailscale.Tailscale`
- バイナリ: `C:\Program Files\Tailscale\tailscale.exe`

## セットアップ (初回 only)

1. `tailscale up --hostname=<好きな名前>` → ブラウザログイン URL が出る → user 認証
2. **HTTPS 証明書を有効化**:
   - https://login.tailscale.com/admin/dns を開く
   - 「HTTPS Certificates」セクション → **Enable HTTPS**
3. **Funnel を ACL で許可** (現行 UI):
   - https://login.tailscale.com/admin/acls/file
   - JSON 中 `grants` 配列の **直後** に追加:
     ```json
     "nodeAttrs": [
       {"target": ["*"], "attr": ["funnel"]}
     ],
     ```
   - Save
4. `tailscale funnel --bg <port>` で公開
5. `tailscale funnel status` で確認 → `https://<hostname>.<tailnet-name>.ts.net (Funnel on)` が出れば成功

## 詰みポイント

- `/admin/settings/funnel` ページは **廃止**（NotFound）。ACL でやる
- HTTPS Certs を Enable する前に `tailscale cert` を叩いても "HTTPS cert support is not enabled" で失敗する → admin UI 先にやる
- `winget install` 直後は `tailscale` コマンドが PATH に乗らない（要シェル再起動）→ フルパスで叩く
- 認証 URL は一度開いて Connect device を完了するまで pending。閉じると無効
- 既定では恒久。`tailscale funnel reset` で全解除

## 比較: Cloudflare Tunnel との使い分け

- **Tailscale Funnel**: 独自ドメイン不要、無料、`*.ts.net` 固定 URL → 個人用途・小規模
- **Cloudflare Tunnel (named)**: 独自ドメインに mapping 可、無料、より柔軟 → 自社ドメインがあって命名揃えたい場合
- **Cloudflare Tunnel (quick)**: 一時 URL、ランダム → 試用のみ

由来: 2026-05-25〜26 Claude Mobile プロジェクトで orgiast.jp が ムームードメイン管理 (Cloudflare 非経由) のため named tunnel が使えず、Tailscale Funnel に切替。`https://claude-pc.tailc5d751.ts.net` で安定稼働。

関連: [[project-claude-mobile]]
