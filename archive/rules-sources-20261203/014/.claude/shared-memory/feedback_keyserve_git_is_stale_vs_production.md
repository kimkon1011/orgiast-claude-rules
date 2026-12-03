---
name: feedback-keyserve-git-is-stale-vs-production
description: orgiast-keyserve は Vercel の git 連携が無く CLI からのみデプロイされている。git はコミット1本で本番より古いので、クローンから vercel --prod すると認証コードが巻き戻り全PCが401で締め出される
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f55f1901-669c-40e8-8184-4959f6e6d330
  modified: 2026-09-02T13:27:41.287Z
---

**`kimkon1011/orgiast-keyserve` の git は本番より古い。クローンから `vercel --prod` してはいけない。**

2026-09-02 実測:

| 観測 | 値 |
|---|---|
| git のコミット数 | **1本**（`ebbb543` のみ） |
| GitHub の deployments / check-runs | **0 / 0**（＝Vercel の git 連携なし） |
| Vercel の本番デプロイ | **8日間で7回以上、すべて CLI から `kimkon1011`** |
| クローンの `api/keys.js` | `ORGIAST_SHARED_SECRET` **1本しか検証しない** |
| 本番の疎通 | HMAC で 200 / 配布12ファイル（生きている） |

記録上は 2026-08-20 に「複数秘密(LEGACY 複数 + ENROLL)を受け付ける」実装が入ったはずだが、
**git 履歴には存在しない**。つまり本番は「コミットされていない、CLI で直接上げられたコード」で動いている。

**Why:** ここでクローンから `vercel --prod` すると、本番の認証を古い版へ巻き戻す。
LEGACY 経由で認証しているPCがあれば**その瞬間に401で締め出され、鍵配布が全滅する**
（2026-08-21 と 08-25 に実際に起きた事故と同じ形）。git push は連携が無いので何も起きないが、
将来 git 連携を有効化した瞬間に同じ巻き戻しが走る。

**How to apply:**
- keyserve に手を入れる前に必ず **①`git rev-list --count HEAD` ②`gh api repos/.../deployments` ③`vercel ls <project>`** を見る。
  デプロイ主体が CLI で git 連携が無いなら、**クローンの内容は本番ではない**。
- 直す順序は「**先に本番の実体を git へ復元**（デプロイ済みソースを取り出して1コミットにする）→ その後に変更」。
  復元せずに新機能を足すと、足した瞬間に既存機能が消える。
- 本番を触る前に「旧秘密で401か / 新秘密で200か」を**実際にHTTPで叩いて**確認する（表示や記録を完了判定にしない）。
- keyserve を新しい配布チャネルとして使う案は、この復元が終わるまで着手できない。

関連: [[project_orgiast_keyserve]] [[feedback_secret_rotation_needs_client_refresh]] [[feedback_cross_account_needs_own_control_plane]] [[feedback_public_repo_needs_customer_info_gate]]
