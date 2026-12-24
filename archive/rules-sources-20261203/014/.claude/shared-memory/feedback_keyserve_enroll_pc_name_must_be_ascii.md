---
name: feedback-keyserve-enroll-pc-name-must-be-ascii
description: "keyserve の /api/enroll は PC名が日本語（例: 作業用011）だと HTTP 400 を返す。enroll の PC名は fleet-pc-map のラベル（kim-PC / nishi-PC / cr-PC 形式の ASCII）で発行し、シート上の日本語名は fleet-pc-map.json の sheetName で結びつける（2026-10-09 実測）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 575510cc-0575-4591-8248-674da6a4224d
  modified: 2026-10-09T13:48:46.948Z
---

**enroll トークンの `--pc` には ASCII のラベル（`cr-PC` 等）を渡す。** `node tools/keyserve-enroll.mjs --pc "作業用011" --json` は本番で `発行APIが HTTP 400` で失敗し、`--pc "cr-PC"` に変えただけで同じ鍵・同じ瞬間に発行成功した（2026-10-09 21:2x 実測）。

**Why:** サーバ側 `api/enroll.js` の PC名バリデーションが ASCII 想定。クライアントの keyserve-enroll.mjs は 400 を「サーバの実装・稼働状況を確認」と出すだけで PC名が原因だと言わないので、原因を見失いやすい。日本語名はシート（PC稼働状況シート D列）の表記であって、鍵系・fleet-mail 系のラベルは別物。

**復帰手順の正（cr-PC 実測 2026-10-09 22:39）**: 対象PCでは `$env:ORGIAST_KEYSERVE_SECRET=***REDACTED***` では **401**。正しくは `~/.claude/enroll.env` に `ORGIAST_ENROLL_TOKEN=***REDACTED***` を置く。さらに **hostname が日本語（例: 作業用011）だと `keyservePcId()` が空になり 401** → `ORGIAST_KEYSERVE_PC=cr-PC` を付けて成功。memory の旧手順（project_orgiast_keyserve.md「$env:ORGIAST_KEYSERVE_SECRET で onboarding-sync --force」）は古い。

**How to apply:**
- 400 が出たらまず `--pc` を ASCII ラベルにして再試行。ラベルは [[project-fleet-pc-reconciliation]] の `fleet-pc-map.json` のキー（`xxx-PC`）に合わせ、日本語のシート名は `sheetName` に書く。
- 発行時刻・期限・指紋（SHA-256 先頭10桁）だけを記録し、トークン本体は memory・PR・公開チャンネルに書かない。
- 関連: [[feedback-enroll-must-accept-derived-pc-key]]（401 の場合はこちら）、[[project-orgiast-keyserve]]
