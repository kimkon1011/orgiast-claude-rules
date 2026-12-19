---
name: feedback-nextjs-redirect-through-proxy
description: "Next.js の Response.redirect(new URL(p, req.url)) はリバースプロキシ越しだと内部 0.0.0.0:port に飛ばしてしまう"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 29fae6e6-a439-4aed-98a9-acd2779d7887
---

Next.js の Route Handler で `Response.redirect(new URL(path, req.url), 303)` を書くと、`req.url` がサーバの listen address (`0.0.0.0:3939` 等) を含むため、Tailscale Funnel / Cloudflare Tunnel / nginx 越しに来た POST に対しても **内部アドレスへの Location ヘッダを返してしまう**。スマホブラウザは `0.0.0.0:3939` を開けず、リダイレクトが死ぬ。

**Why**: 2026-05-26、Claude Mobile の PWA share_target (`/share`) で Galaxy が POST → 303 で `Location: https://0.0.0.0:3939/?shared=1...` を受け取り、PWA 側で遷移できず詰まった。

**How to apply**:
- POST → リダイレクトを返すルートでは、必ず Host ヘッダ（または `x-forwarded-host`/`x-forwarded-proto`）から外部 URL を組み直すヘルパーを使う:
  ```ts
  function redirectTo(req: NextRequest, pathAndQuery: string): Response {
    const fwdProto = req.headers.get('x-forwarded-proto');
    const fwdHost = req.headers.get('x-forwarded-host');
    const host = fwdHost || req.headers.get('host') || 'localhost';
    const proto = fwdProto || (host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https');
    return Response.redirect(`${proto}://${host}${pathAndQuery}`, 303);
  }
  ```
- `new URL(p, req.url)` は **GET ハンドラの内部 client→client redirect 限定** で使う
- 関連: `NEXT_PUBLIC_SITE_URL` のような環境変数も使えるが、複数公開先 (LAN + Funnel + Cloudflare) に対応できないので Host 由来が良い

由来: PWA Web Share Target の動作確認時に発見。curl で `Location:` が `0.0.0.0` 行きだったのでサーバログを精査して特定。

関連: [[project-claude-mobile]] / [[reference-tailscale-funnel-setup]]
