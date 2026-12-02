---
name: infra-secretary-funnel-goes-through-gateway-3939
description: 秘書アプリの外部URLは 3940 直結ではなく 3939 の claude-mobile ゲートウェイ経由。/secretary/api/* はそこで認証される
metadata: 
  node_type: memory
  type: project
  originSessionId: 8b18ca93-e1d2-465d-81eb-adadbf4ca33b
  modified: 2026-09-17T05:09:56.022Z
---

`https://claude-pc.tailc5d751.ts.net` の Tailscale Funnel は **localhost:3939（claude-mobile）** に向いている。秘書アプリ（secretary-pc）は 3940 で、claude-mobile が前段ゲートウェイとして `/secretary/*` を中継する。

- 非 API パス（`/secretary/book` など）は `claude-mobile/next.config.js` の rewrite `'/secretary/:path((?!api(?:/|$)).*)'` で 3940 へ素通し。
- **API パスだけ** `claude-mobile/app/secretary/api/[...path]/route.ts` を通り、そこで claude-mobile 側の `checkAuth` がかかる。上流トークンは `secretary-pc/.access-token` を読んで Bearer で付け直す。
- `secretary-pc/README.md` には「Funnel は 3940 に向く」と書いてあるが **誤り**（2026-09-17 に `tailscale serve status` で実測）。

**Why:** 秘書アプリ側に認証不要のルートを新設しても、ゲートウェイが全 `/secretary/api/*` を 401 で落とすため外部から使えない。ローカル 3940 直叩きでは 200 になるので、localhost 検証だけでは欠陥が見えない（2026-09-17 の公開空き日程ページで実際に踏んだ。Codex はローカル 200 を根拠に「本番OK」と報告していた）。

**How to apply:** 秘書アプリに公開エンドポイントを足すときは、claude-mobile 側の中継ルートにも素通し条件を書く（現在は `path[0] === 'public'` かつ GET/HEAD のみ）。検証は必ず `https://claude-pc.tailc5d751.ts.net/...` に対して行い、localhost:3940 の結果を本番の証拠にしない。[[verify_localhost_pass_is_not_production_pass]]
