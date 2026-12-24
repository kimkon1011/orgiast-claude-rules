---
name: reference-orgiast-manual-ipv4-only
description: 社内マニュアル orgiast-manual.com は IPv4 専用(AAAA なし)。テザリング等 IPv6 中心回線から ERR_CONNECTION_TIMED_OUT。切り分けは globalip と 8.8.8.8 への ping。恒久対策(AAAA追加)はさくら会員ゾーン編集(2FA・API無)+VPSパネル必須で自動化不可
metadata: 
  node_type: memory
  type: reference
  originSessionId: 8c548bd9-cf5e-471e-a757-2be977a56196
  modified: 2026-09-15T16:38:18.156Z
---

社内マニュアル Growi `orgiast-manual.com`（= `133.125.47.168` さくらVPS）は **AAAA レコードを持たない IPv4 専用**。
したがって **IPv6 側だけが生きている回線からは到達できず、`ERR_CONNECTION_TIMED_OUT` になる**。

**2026-09-15 実害:** スタッフの MacBook Air だけマニュアルが開けない、と報告。Cookie 削除もシークレットウィンドウも無効だった。
真因は **その Mac が iPhone のテザリングに繋がっていた**こと。

| 症状 | 値 |
|---|---|
| IPv4 アドレス | `172.20.10.2` / default gw `172.20.10.1` ← **iOS インターネット共有の固定レンジ** |
| `ping 8.8.8.8` | 2 packets transmitted, **0 received (100% loss)** |
| グローバルIP (`curl ifconfig.me`) | `2400:2200:...`（**IPv6 で出ている**） |
| `curl https://orgiast-manual.com/` | `curl: (28) timed out after 10006 ms` / `nc -vz ... 443` も `Operation timed out` |

**なぜ紛らわしいか:** Google Meet も Gmail も普通に動く（大手は IPv6 対応）。**IPv4 専用サイトだけが落ちる**ので
「そのサイトが落ちた」「Cookie が壊れた」と誤診しやすい。DNS は正しく `133.125.47.168` を返すので DNS も無罪に見える。

**切り分け（読み取り専用・リモート接続や会議を切らずに実行できる）:**
```bash
{ echo "### v4addr"; ipconfig getifaddr en0; echo "### v4route"; netstat -rn -f inet | head -6;
  echo "### pingv4"; ping -c 2 -t 5 8.8.8.8; echo "### globalip"; curl -s --max-time 8 https://ifconfig.me;
  echo "### proxy"; scutil --proxy; echo "### hosts"; grep -i orgiast /etc/hosts; } 2>&1
```
- `172.20.10.x` が出たら **iPhone テザリング確定**
- `8.8.8.8` が 100% loss かつ globalip が IPv6 なら **IPv4 経路なし確定**

**直し方:** Wi-Fi をオフィスの回線に切り替える（1操作）。テザリングのまま使うなら
iPhone の **設定 → インターネット共有 →「互換性を最大にする」をオン**（IPv4 が有効になる）。

**やってはいけないこと:** リモート操作中・会議中の端末で `networksetup -setairportpower off` や DHCP 取り直しを走らせない。
**接続が切れて操作不能になる**（診断は読み取り専用コマンドだけで完結する）。

**サーバ側を疑う前に潰せる材料（こちら側から実測できる）:**
- `nslookup -type=AAAA` → AAAA なしを確認（IPv6 起因を除外）
- `curl -sI` の `alt-svc` なし → QUIC/HTTP3 起因を除外
- macOS Safari の UA で `curl` → 302 正常なら UA/IP ブロックを除外

関連: [[reference-growi-server-ownership]] [[reference-sakura-vps-account]] [[project-growi-manual-cli]]

## 2026-09-16 調査: AAAA 恒久対策は Claude 単独では実行不可（無人セッションでの確定）

- **レジストラは GMOお名前.com**（2022-05-17 取得 / 満了 2027-05-17 / clientTransferProhibited）。RDAP で実測
- DNS は さくらのDNS `ns1/ns2.dns.ne.jp` = **さくら会員メニューの「ゾーン編集」で管理。公開APIが存在しない** →
  レコード変更は会員ID yjd57164（オージャスト・金功勇）の Web ログインのみ。2025-12-03 以降 2FA 必須
- このPCに さくら/お名前/Cloudflare の鍵は**存在しない**（orgiast-main・orgiast-claude-rules/tools・~/.claude/*.env を走査済み）
- MX は自己参照 `10 orgiast-manual.com`（メールもVPS宛の名目）・TXT/SPF なし → **DNSホスティング移行系の代替案は影響が広く不採用**
- サーバは IPv4 で健常: `302→/login` 0.37秒 / 証明書 CN=orgiast-manual.com（SAN 同一）
- **結論**: ①ゾーン編集にAPIが無い ②サーバ(133.125.47.168/さくらVPS)の IPv6 付与状況はコントロールパネルでしか読めない
  ③さくらVPS の IPv6 は OS 側設定が別途必要（SSH鍵なし → パネルの VNC コンソールで作業するしかない）。
  **サーバが v6 で listen していないのに AAAA を足すのは禁止**（デュアルスタック端末の遅延・self-MX メール遅延）
- kim 最短手順: さくら会員 yjd57164 ログイン → VPS（サービスコード 113301235116）のネットワーク設定で IPv6 付与と
  アドレスを確認 → OS 未設定なら VNC コンソールで `ip -6 addr` 確認とアドレス設定 → ゾーン編集で AAAA 追加 →
  Claude に検証させる（`dig AAAA` / `curl -6`）。手順書（Drive Doc・kim 用）: https://docs.google.com/a/orgiast.jp/document/d/1LAfUJMsxSLBfr3F6kGLjqfkT_C_wZOowZdUoAhzrZWM/edit
