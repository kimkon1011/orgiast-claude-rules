---
name: feedback-gas-funnel-bridge-to-local-app
description: Google認証を持たないローカル自作アプリにGoogleユーザーデータを出す橋渡し=GAS→公開HTTPS POST→ローカルキャッシュ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8c4aaaf4-1cdf-4df7-8d86-979482747e72
  modified: 2026-08-20T04:45:05.862Z
---

**ローカルで動く自作ダッシュ（Next.js等）に Google ユーザーデータ（タスク/カレンダー等）を表示したいが、アプリ側に Google 認証を持たせたくない/持てない時**は、GAS を橋にする。orgiast Workspace は clasp run と Web App 公開共有が塞がれ、SA は DWD 無しでは kim のタスクを読めないため、これが最短。

**構成**: GAS（ユーザー権限で Tasks/Calendar 等を保有）が毎時トリガーで対象データを読み → `UrlFetchApp` でアプリの**公開HTTPS ingest エンドポイント**（Tailscale Funnel 等）に共有シークレット付きで POST → アプリの `/api/*/ingest`（`x-*-secret` ヘッダ照合）が `~/.claude/secretary-state/*.json` に保存 → Widget は `/api/*`(GET) でそのキャッシュを読むだけ。**Web App 公開 / clasp run / GCP SA すべて不要**。

**要点・罠**:
- GAS に `script.external_request` スコープが要る（appsscript.json 追加→再承認1回）。
- 共有シークレットは**Drive経由にしない**（cmd キューに入れると classifier が正しくブロック）。GAS 側は **Script Property に手貼り**、アプリ側は `.env.local`。URL は非機密なのでコード直書きでよい。
- **公開URLの実ポート/経路を思い込みで書かない**。`tailscale funnel status`（と `serve status`）で「公開ホスト:ポート → localhost:実ポート」を必ず確認。実測では 443→別アプリ(3939) が `/subpath/*` を本体(3940) にリバースプロキシしていた（`:8443` は旧値で 404）。POST もプロキシされるか curl で先に確認してから GAS の URL を確定する。
- Next.js は `basePath` があると公開パスに接頭辞が付く。GET は `/<basePath>/api/...`、GAS の POST 先も `/<basePath>/api/.../ingest`。
- 本番は `next start`。**新ルート/新 env は `next build`→プロセス再起動が必要**（dev のホットリロードは効かない）。
- 検証は「GAS の push 結果(code 200 + 件数)」＋「ローカルキャッシュJSONの件数」＋「Widget 描画」の3点。

**機密データの公開共有は Claude 側ガードレールで自動化不可**（財務諸表を anyone-with-link にする push/実行は data-exfiltration 判定でブロック＝ユーザー承認でも通らない）。人手（Drive UI）に委ねる。

関連: [[project-kessan-link-importer]] [[feedback-gas-command-queue]] [[reference-tailscale-funnel-setup]] [[project-secretary-pc]] [[feedback-nextjs-redirect-through-proxy]]
