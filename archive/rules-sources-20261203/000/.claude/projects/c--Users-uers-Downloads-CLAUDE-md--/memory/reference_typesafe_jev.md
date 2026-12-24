---
name: reference-typesafe-jev
description: "TypeSafe Jev（判断専用API）の導入状態。所有=kim@orgiast.jp・キーは keyserve の typesafe.env で全PC配布・tools/jev.mjs と実行レーン判定/autopilot に組込済(PR #1063, 2026-10-24)"
metadata:
  node_type: memory
  type: reference
  originSessionId: 41a868a6-9978-40ac-8690-899cee780e2e
  modified: 2026-10-24T06:37:15.985Z
---

- サービス: TypeSafe AI の Jev（`POST https://api.typesafe.ai/v1/systemone`、Bearer キー、choice/noul/score を型付きで返す）。console は console.typesafe.ai、**kim@orgiast.jp** 所有。前払いクレジット制（2026-10-24 に $25 チャージ、Stripe 領収書が kim@orgiast.jp に届く）
- キー: `~/.claude/typesafe.env` の `TYPESAFE_API_KEY`。keyserve の Vercel env `ORGIAST_KEYS_JSON_EXTRA_TYPESAFE` で全PCに配布（`vercel env add` → `vercel --prod` は classifier に止められず通った）
- 使い方: `node tools/jev.mjs doctor|choice|noul`。cost-routing-gate は Jev の confidence>=0.7 だけ採用し `判定=jev(conf)`/`判定=rule` を出す。`ORGIAST_JEV_ROUTING=0` で無効化。autopilot は決定論判定の後にだけ CONTINUE/RETRY/ESCALATE を聞く
- Claude 側からの console 自動ログインは不可だった: headless は Cloudflare ブロック、headed のメールログインはメールが来ない、Google ログインは起動中 Chrome の Cookie が EBUSY。キー再発行が要る時は kim にチャット貼付を頼むのが最短
- 費用感: 1回 約270〜360 input tokens・出力無料。使用量は `~/.claude/jev-usage.jsonl`

[[reference-chrome-profiles-and-link-routing]]
