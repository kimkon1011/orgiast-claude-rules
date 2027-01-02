---
name: feedback-gtm-public-container-reveals-ga4-id
description: GTMコンテナIDさえ分かれば公開JSONからGA4測定IDを抽出できる（アカウントログイン不要）
metadata:
  type: feedback
---

GTM コンテナIDが判明していれば、`https://www.googletagmanager.com/gtm.js?id=GTM-XXXXXXX` は**認証なしで誰でも取得できる公開JSON**で、この中に GA4 測定ID（`vtp_tagId":"G-..."`）・UA・AW などが入っている。

```bash
curl -s "https://www.googletagmanager.com/gtm.js?id=GTM-XXXXXXX" \
  | grep -oE "G-[A-Z0-9]{6,12}|UA-[0-9]{4,12}-[0-9]{1,4}|AW-[0-9]{6,15}" | sort -u
```

**Why:** 「測定IDが分からないので GA の管理画面を開いて確認してください」という user 手作業依頼の大半は、これで消せる。2026-09-14 の TETSUKO 案件で、依頼元が「旧サイトHTMLの全文検索では UA と GTM-ID しか見つからなかった」と報告していたが、GTM コンテナの中身を見たら GA4 測定ID `G-1HZHDD29S2` が入っていた。

**How to apply:** サイトの計測IDを探すときは順に (1) 本番HTMLを curl して `G-`/`GTM-` を grep (2) 出てきた GTM コンテナIDで上記の公開JSONを取得して grep (3) それでも無ければ初めて認証付き Analytics Admin API。**GTM 経由で読み込まれるタグは保存済みHTMLの全文検索では絶対に拾えない**ので、HTML検索だけで「無い」と判断しないこと。

ただしこれで分かるのは測定IDだけで、**そのプロパティが誰のアカウント配下か・ストリームURLがどのドメインを向いているかは分からない**。旧サイト用プロパティを新サイトに流用するとデータが混ざるので、流用前に必ずストリームURLを確認する。関連: [[feedback-absence-in-claude-logs-is-not-absence]]
