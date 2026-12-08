---
name: feedback-enroll-must-accept-derived-pc-key
description: "Phase A で keyserve.env が導出鍵に自己昇格した結果、/api/enroll だけが導出鍵を受け付けず本番401になり enroll 発行が全滅する。keys.js に候補を足すときは enroll.js にも同じ候補を足す（2026-09-16 実測・PR #5）"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 033aacc3-70ee-4ebf-8e47-c36caae68ac6
  modified: 2026-09-15T17:24:02.972Z
---

**`/api/keys` に認証候補を足したら `/api/enroll` にも同じ候補を足す。** 片方だけだと「鍵は取れるが enroll トークンは発行できない」PCが生まれ、復帰経路が塞がる。

2026-09-16 実測（本番）:

| 呼び出し | 結果 |
|---|---|
| `keyserve-status.mjs --json` → `/api/keys` | `auth=primary / 200 / 12ファイル` |
| `keyserve-enroll.mjs --pc X --json` → `/api/enroll` | **401** |

**同一の鍵・同一のヘッダで割れる**のが signature。両ハンドラの候補集合の差が原因で、`keys.js:75` は `derivePcKey(master, pcId)` を `x-orgiast-pc` 付きで受けるのに `enroll.js` にその候補が無かった（Phase A = サーバ #4 / クライアント #400）。

**Why:** Phase A で各PCの `keyserve.env` は導出鍵へ自己昇格する。つまり**全PCが自己昇格した時点で、新PC・締め出しPCの「1行復帰」を誰も発行できなくなる**——締め出し防止の仕組みが締め出しの復帰経路を塞ぐ。2026-09-14 の 401 事故（クライアントが `x-orgiast-pc` を送っていなかった）とは**逆方向の同型**で、同じ週に両側から壊れた。

**How to apply:**
- 検知は `node tools/keyserve-enroll-e2e.mjs --prod`。ローカルモードは自分のハンドラを使うので**この欠陥を検出できない**（本番だけの差）。`--prod` が `FAIL: enroll トークンの発行` で止まったらまずこれを疑う。
- 判定は「両エンドポイントへ**同じ鍵で**投げて結果を比べる」。片方200・片方401ならハンドラ間の候補集合の差を見る。
- 修正は `enroll.js` の candidates に導出鍵を **`label: 'primary'`** で足す（`authVia !== 'primary'` の 403 判定を変えずに済む）。PCをまたぐ導出鍵は 401 のまま＝テストで固定する。
- keyserve の本番反映は **CLI デプロイのみ**（git 連携なし・マージでは出ない）。[[feedback_keyserve_git_is_stale_vs_production]] のとおり巻き戻し事故の実例があるため、全PCの認証面を触るデプロイは**無人セッションで実行しない**。

関連: [[project_keyserve_enrollment_gap]] [[project_orgiast_keyserve]] [[feedback_keyserve_git_is_stale_vs_production]] [[feedback_secret_rotation_needs_client_refresh]]
