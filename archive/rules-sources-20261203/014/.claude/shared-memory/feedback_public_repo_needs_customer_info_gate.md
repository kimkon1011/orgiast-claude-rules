---
name: feedback-public-repo-needs-customer-info-gate
description: orgiast-claude-rules は PUBLIC。memory 等を配るときは資格情報の門だけでは足りず「顧客名・案件ID」の門が別に必要（実測 254件中12件が該当）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f55f1901-669c-40e8-8184-4959f6e6d330
  modified: 2026-09-02T11:10:14.493Z
---

**配布リポ `kimkon1011/orgiast-claude-rules` は PUBLIC**（実測: `gh repo view --json visibility` が `"PUBLIC"`）。
ここへ社内の文章を出すときは、**資格情報チェックを通っただけでは安全ではない**。

2026-09-02 実測: feedback memory 254件を export したところ、資格情報（webhook URL / `sk-` / `gsk_` / 秘密鍵 / 長い hex）は**0件**だったが、
**12件に顧客名・案件IDが入っていた**（例: `C0038（株式会社◯◯ / ◯◯EXPO）` を教訓の実例としてそのまま引用している）。
社員名・Google Docs ID・keyserve の秘密名は0件（社員名と hostname は `fleet-pc-map.json` で既に公開済み）。

**Why:** 「秘密は入っていない」で公開判定すると、**顧客名という別カテゴリ**が素通りする。GitHub は索引・キャッシュされるので取り返せない。

**How to apply:**
- 公開リポへ社内文章を出す門は**2種類に分ける**: ①資格情報 ②顧客情報（`株式会社|有限会社|合同会社` / `C0\d{3,}`）。
  **除外理由をカテゴリ別に出す**（原因が違うので、同じ文言だと次の人が対処を間違える）
- 除外した分は**ファイル名と一般化した理由だけ**を残す（`memory-shared/EXCLUDED.md`）。そこに顧客名を書いたら本末転倒
- 公開できない分を他PCへ届けたくなったら **private な keyserve**（`orgiast-keyserve` は private・HMAC 認証・全PCがクライアント済み）に
  エンドポイントを足す。public リポへ置いて解決しない
- 「配る先が public か」は**着手前に `gh repo view` で確認**する（このリポは名前から private に見える）

関連: [[feedback_cross_account_needs_own_control_plane]] [[project_orgiast_keyserve]] [[feedback_credentials_never_reask_universal]]
