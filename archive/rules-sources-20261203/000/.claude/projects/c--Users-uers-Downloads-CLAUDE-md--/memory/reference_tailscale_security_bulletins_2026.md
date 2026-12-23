---
name: reference_tailscale_security_bulletins_2026
description: Tailscale SSH/Serve/Funnel の 2026 年セキュリティ速報の表と、kim-PC（claude-pc）への当てはまり判定（2026-10-29 夜間点検）。Windows は SSH サーバー非対応・Funnel は無認証・tailnet lock 未有効
metadata:
  type: reference
  originSessionId: f923d4e6-5bc2-456e-beeb-7d538cc05b0f
  modified: 2026-10-28T19:27:43.559Z
---

2026-10-29 夜間セキュリティ点検（セッション f923d4e6）で tailscale.com/security-bulletins・kb/1193・kb/1223・kb/1226・changelog を WebFetch で本文確認した結果。証拠: `~/.claude/security-audit/20261029/kim-PC/05-tailscale.txt`、`tailscale-research.md`。

## 速報（SSH / Serve / Funnel 関連、新しい順）
| 番号 | 公開日 | 対象 | 修正版 | kim-PC |
|---|---|---|---|---|
| TS-2026-017 | 2026-10-26 | Serve: HTTP/2 共有コンテキストでマウント間に app capability が漏れる | 1.104.4 | 当てはまる（Serve/Funnel 使用、1.104.2） |
| TS-2026-016 | 2026-10-26 | Serve: Unix socket backend で tailscaled API 等の特権ソケットに到達 | 1.104.4 | 当てはまらない（backend は http://localhost:3939） |
| TS-2026-015 | 2026-10-26 | SSH: セッション処理のメモリ枯渇 DoS | 1.104.4 | 当てはまらない（RunSSH=false・Windows は SSH サーバー非対応） |
| TS-2026-014 | 2026-10-26 | SSH: Unix socket 転送で root 専用ソケットへ | 1.104.4 | 当てはまらない |
| TS-2026-010 | 2026-07-24 | SSH: 受理した環境変数の値がローカルプロセスのコマンドラインに露出 | 1.102.1 | 当てはまらない |
| TS-2026-009 | 2026-07-13 | SSH: 先頭ダッシュのユーザー名で root 取得（ACL 回避） | 1.98.9 | 当てはまらない |
| TS-2026-008 | 2026-07-13 | Serve/Funnel: 不正 HTTP で CPU 1 コア張り付き DoS | 1.98.9 | 修正済み版 |
| TS-2026-006 | 2026-06-11 | SSH: 数値 UID で root 制限回避 | 1.98.9 | 当てはまらない |
| TS-2026-005 | 2026-06-03 | Serve: Unix socket proxy 先が root 無制限 | 1.98.9 | 当てはまらない |
| TS-2026-004 | 2026-06-03 | SSH: Unix socket 転送が symlink 権限を無視 | 1.98.9 | 当てはまらない |
| TS-2024-003 | 2024-04-23 | SSH check mode の checkPeriod 0s が 12h 扱い | 修正済 | 当てはまらない |
| TS-2024-001 | 2024-01-08 | Serve/Funnel: 読めないはずのファイルを公開できた | Win 1.52+ | 修正済み版 |

最新安定版: **1.104.4（2026-10-28、SSH/Serve の上記 4 件を修正）**。kim-PC は 1.104.2（AutoUpdate Check/Apply とも true なので自動更新される見込み。翌日 `tailscale version` で読み戻す）。

## 一次情報で確認した事実
- **Windows では Tailscale SSH の「サーバー」は動かない**（kb/1193: server component is only available on Linux と macOS の open source 版）。Windows はクライアントのみ。よって Windows フリートに SSH 系速報は当てはまらない。
- check mode: `action: "check"` で IdP 再認証。`checkPeriod` 既定 12 時間、`"always"` 可。注意: 「Tailscale はローカル SSH 鍵を使わないので、クライアント機の**どの OS ユーザーでも** Tailscale SSH サーバーへ入れる」（複数ユーザー機では check mode `always` を推奨）。
- Funnel は訪問者を認証しない（kb/1223）。公開先アプリの認証は自分の責任。ポートは 443/8443/10000 のみ。`nodeAttrs` の既定テンプレは `autogroup:member` だが memory 上の設定は `target: ["*"]`。
- tailnet lock（kb/1226）: 署名ノード 2 台以上、`tailscale lock init`、disablement secret 10 個（紛失すると復旧不能）。device approval と排他。kim-PC で `tailscale lock status` → **NOT enabled**。tailnet は claude-pc と s24-ultra（62 日オフライン）の 2 台だけ。
- key expiry（kb/1028）: 既定 180 日。タグ付きデバイスは既定で expiry 無効。
- security hardening（kb/1196）: 最小権限の ACL・グループとタグで管理・ポリシーテストを書く・高リスク SSH は check mode・不要な API/auth キーと OAuth クライアントを定期削除・device approval・posture check・監査ログと webhook。

## kim-PC の Tailscale 実測（2026-10-29 02:49）
- 1.104.2 / RunSSH=false / ShieldsUp=false / AdvertiseTags=null / AutoUpdate on
- Funnel on: `https://claude-pc.tailc5d751.ts.net` → `http://localhost:3939`（claude-mobile ゲートウェイ、認証あり [[infra-secretary-funnel-goes-through-gateway-3939]]）
- 3939 と 3940（secretary-pc）は `0.0.0.0` 待ち受け＝LAN・Tailscale IP からも直接到達。Funnel 以外の入口になるので `127.0.0.1` 束縛が望ましい（kim 判断待ち: 2026-10-29 報告）

## 推奨設定（報告 Doc に記載）
1. Funnel 許可を `target: ["*"]` から `tag:funnel`（claude-pc のみ）へ。
2. 1.104.4 以上へ更新（自動）。
3. tailnet lock は 2 台目の署名ノードが要るので今は見送り、ノードが増えたら有効化。
4. SSH を使うなら check mode `checkPeriod: 4h` と `users` 明示、root 不可。

関連: [[reference-tailscale-funnel-setup]] [[project-orgiast-security-handbook]]
