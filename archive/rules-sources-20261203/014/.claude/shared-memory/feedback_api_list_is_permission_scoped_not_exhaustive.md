---
count: 2
name: feedback-api-list-is-permission-scoped-not-exhaustive
description: Google系APIの一覧は「認証主体が権限を持つ分」しか返らない。SA直接権限の一覧を「アカウント全体の一覧」として報告するな
metadata:
  type: feedback
---

`webmasters/v3/sites`・`analyticsadmin accountSummaries`・Drive の `files.list` 等の一覧APIは、**認証主体（=トークンの持ち主）がアクセス権を持つものだけ**を返す。サービスアカウントを1プロパティにだけuser追加した状態で叩くと、そのSAに共有された1件しか返らない。**これを「管理者 のアカウントにはこれしか無い」と書いてはならない。**

**Why:** 2026-09-15 TETSUKO GA4 案件で実害。管理者 が SA を Search Console の `https://tetsuko.co.jp/` 1プロパティにだけ追加 → API は 1件だけ返した → それを全量として報告した。実際にはスクショで `http://tetsuko.co.jp/` `https://toho-kogyo.com/` `http://toho-kogyo.com/` `http://yamabata.jp/` `https://www.orgiast.jp/` など6件以上が存在。管理者 に「なぜこんな簡単な事を発見できないのか」と指摘され、往復が1回増えた。GA4 側も同じ理由で「TETSUKO のプロパティは無い」と断定してしまい、これも根拠不足だった。

**How to apply:**
1. **網羅性が要る問い**（「○○は存在するか」「一覧を出して」）には、**DWD で本人を impersonate したトークン**でしか答えない。SA 直接権限のトークンで得た一覧に「無い」「これだけ」と書かない。
2. impersonate が 401 `unauthorized_client` のままで SA 直接が 200 を返した場合、それは**成功ではなく劣化経路への転落**。200 が返った事実に安心せず、認証方式を出力に明記する。
3. **件数のサニティチェックを必ず入れる**: 既知のドメイン・既知の案件名（この件なら toho-kogyo.com）が一覧に現れなかったら、「権限範囲が足りていない疑い」として報告する。1件しか返らない一覧は原則疑う。
4. 権限範囲つきで報告せざるを得ない時は、必ず「**この一覧は<認証主体>に共有されたものだけ。全量ではない**」と本文に書く。

関連: [[feedback-absence-in-claude-logs-is-not-absence]]（Claude側ログの不在は不在の証拠でない）の API 版。「照会した」だけでは足りず、**照会した主体が全体を見られる立場か**まで確認して初めて断定してよい。
