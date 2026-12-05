---
name: wsl-resolv-conf-missing-breaks-codex
description: Codex(WSL Ubuntu)が「failed to lookup address information」「Reconnecting 5/5」で落ちたら WSL の /etc/resolv.conf が /mnt/wsl/resolv.conf への死んだシンボリックリンクになっている。root で実ファイル(nameserver 172.27.0.1 + 1.1.1.1)を書けば復旧
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 35f2b631-ddf4-4f1c-a3ff-036c13acada8
  modified: 2026-09-09T23:49:14.339Z
---

Codex 委譲が `failed to lookup address information: Try again` → `ERROR: Reconnecting... 5/5` → exit 1 で落ちたら、Codex 側ではなく **WSL の DNS が死んでいる**。`wsl -d Ubuntu -- getent hosts chatgpt.com` が空なら確定。

**Why:** 2026-09-10 08:41 の WSL 再起動後、`/etc/resolv.conf -> /mnt/wsl/resolv.conf` のリンク先が生成されず（systemd=true・NAT モード・`.wslconfig` 無し）、`resolvectl status` も `resolv.conf mode: missing`。Codex は 5 回再接続して諦める。作業ツリーに途中変更は残らないので再投入すればよいが、DNS を直さない限り何度でも同じ落ち方をする。

**How to apply:**
- **一時修復は無意味**: WSL は全プロセス終了で自動停止し、次回起動で `/etc/resolv.conf` を壊れたリンクに戻す（実ファイルを書いた直後の Codex 再投入も同じ DNS エラーで落ちた）。
- 恒久修正（2026-09-10 適用済み・再起動またいで残ることを確認）: `/etc/wsl.conf` に `[network]\ngenerateResolvConf=false` を追記し、root で `/etc/resolv.conf` を実ファイルとして `nameserver 1.1.1.1 / nameserver 8.8.8.8 / options single-request-reopen timeout:2 attempts:2` に。NAT ゲートウェイ(172.27.x.1)は再起動で変わるので静的には使わない。`options` が無いと AAAA 並列問い合わせの取りこぼしで毎回 5 秒待つ（実測 5.01s → 0.009s）。
- 検証は `curl https://chatgpt.com/` の HTTP コードが 000 以外かつ `dns=` が 0.0x 秒（403 は Cloudflare のボット判定で正常）。`wsl -t Ubuntu` で止める前に `wsl -l --running` と `ps | grep codex` で他セッションの Codex が動いていないことを確認する。
- codex-do.mjs の `--help` は無い。引数はそのままプロンプトとして Codex に送られてしまうので、使い方はフック表示の `--prompt-file <file> --cwd <path> --timeout 1800` に従う。
