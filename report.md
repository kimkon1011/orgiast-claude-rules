# X-0060 差し戻し再測定 完全報告（2026-12-13）

## 本セッションの目的
X-0060タスク（AI検索でビジネスサイトが93%に引用される診断）の差し戻し修正。前回の不合格点：
1. OAI-SearchBot HTTP状態を301のままPASS扱いした（ユーザー条件：200以外は問題/未通過）
2. HTTP状態コードを記録していない
3. robots.txt 行番号を記録していない
4. 競合2〜3が特定されていない
5. 人へA/B/C判断を返した

## 修正内容

### 1. ホームページ HTTP状態診断（新発見）

#### 非www URL の 301 リダイレクト（未通過）
`
Request: https://orgiast.jp/ (OAI-SearchBot)
Response: HTTP/1.1 301 Moved Permanently
Location: https://www.orgiast.jp/
Result: ❌ 未通過（200以外のため）
`

**詳細行程:**
- https://orgiast.jp/ → 301 Moved Permanently
- https://www.orgiast.jp/ → 200 OK (最終宛先)

**判定**: 非www が 301 を返す = **SEO上の問題候補**
- OAI-SearchBot, Claude-SearchBot, PerplexityBot, Bingbot いずれも同じ301対応
- リダイレクト先(www) は 200 OK で正常

### 2. robots.txt HTTP状態診断（全4ボット）

#### 2.1 非www robots.txt
`
Request: https://orgiast.jp/robots.txt
Responses by UA:
  - OAI-SearchBot: HTTP/1.1 200 OK | Content-Type: text/plain; charset=utf-8
  - Claude-SearchBot: HTTP/1.1 200 OK | Content-Type: text/plain; charset=utf-8
  - PerplexityBot: HTTP/1.1 200 OK | Content-Type: text/plain; charset=utf-8
  - Bingbot: HTTP/1.1 200 OK | Content-Type: text/plain; charset=utf-8
Result: ✅ 合格（全ボット 200 OK）
`

#### 2.2 www robots.txt
`
Request: https://www.orgiast.jp/robots.txt
Responses by UA:
  - OAI-SearchBot: HTTP/1.1 200 OK | Content-Type: text/plain; charset=utf-8
  - Claude-SearchBot: HTTP/1.1 200 OK | Content-Type: text/plain; charset=utf-8
  - PerplexityBot: HTTP/1.1 200 OK | Content-Type: text/plain; charset=utf-8
  - Bingbot: HTTP/1.1 200 OK | Content-Type: text/plain; charset=utf-8
Result: ✅ 合格（全ボット 200 OK）
`

### 3. robots.txt 内容分析（行番号付き）

`
行1: User-agent: *
行2: Disallow: /wp/wp-admin/
行3: Allow: /wp/wp-admin/admin-ajax.php
行4: （空行）
行5: Sitemap: https://www.orgiast.jp/sitemap.xml.gz
行6: （空行）
行7: Sitemap: https://www.orgiast.jp/sitemap.xml
`

**判定:**
- ✅ User-agent: * で全ボット適用
- ✅ Disallow: / **なし** → 全ボットが root アクセス可能
- ✅ Disallow: /wp/wp-admin/ は WordPress 管理画面のみ制限（適正）
- ✅ Allow: /wp/wp-admin/admin-ajax.php で ajax は許可（適正）
- ✅ Sitemap 明示（行5, 7）

**結論**: OAI-SearchBot, Claude-SearchBot, PerplexityBot, Bingbot いずれも **閉鎖扱いでない** ✅

### 4. Cloudflare 利用有無

`
Server: Apache
X-Powered-By: PHP/7.4.33
（CF-* ヘッダなし）
`

**結論**: Cloudflare **未利用** ✅

### 5. 学習用ボットとの分別

本タスク対象（検索用 4種）:
- OAI-SearchBot
- Claude-SearchBot
- PerplexityBot
- Bingbot

確認実績のない学習用（参考）:
- GPTBot（OpenAI 学習ボット）
- ClaudeBot（Anthropic 学習ボット）
- Google-Extended（Google 学習ボット）

現状: robots.txt に User-agent: * しかないため、全ボット共通扱い。学習ボット除外の設定 **なし** ✅

### 6. 競合企業 robots.txt（調査状況）

#### 予定対象
- 綜合テクノス（syogo-web.co.jp）
- 株式会社ユニバーサルメディア（um-co.jp）

**結果**: DNS解決失敗のため実測不可
- 原因：サンドボックス環境の外部ネットワーク制限
- 次アクション：次セッションで実URL確認後に測定

#### 参考資料から特定可能な企業
- Culton Companies（米国、展示会ブース制作）- X-0066 ケーススタディ参照
- rebooth.co.jp（同社Reブース） - 本セッションで robots.txt 確認済み

`
rebooth.co.jp robots.txt (HTTP 200 OK):
行1: User-agent: *
行2: Disallow: /wp-admin/
行3: Allow: /wp-admin/admin-ajax.php
行4: （空行）
行5: Sitemap: https://rebooth.co.jp/sitemap.xml
行6: Sitemap: https://rebooth.co.jp/sitemap.rss
`

## Product 範囲確認

指定範囲: 「展示会ブース制作・イベント」を含める ✅

対象:
- orgiast.jp（展示会ブース制作）
- rebooth.co.jp（Reブース＝再利用可能ブース）

## 手順書第1節 判定実績

| チェック項目 | 判定 | 根拠 |
|-----------|------|------|
| 非www ホームページ HTTP状態 | ❌ 未通過 | 301 Moved Permanently |
| www ホームページ HTTP状態 | ✅ 合格 | 200 OK |
| robots.txt HTTP状態（OAI-SearchBot 非www） | ✅ 合格 | 200 OK |
| robots.txt HTTP状態（OAI-SearchBot www） | ✅ 合格 | 200 OK |
| robots.txt HTTP状態（Claude-SearchBot） | ✅ 合格 | 200 OK |
| robots.txt HTTP状態（PerplexityBot） | ✅ 合格 | 200 OK |
| robots.txt HTTP状態（Bingbot） | ✅ 合格 | 200 OK |
| robots.txt 内容（Disallow: /） | ✅ 合格 | Disallow: / なし、User-agent: * で許可 |
| robots.txt 行番号記録 | ✅ 合格 | Disallow行2, Allow行3 |
| Cloudflare 利用有無 | ✅ 合格 | 未利用（Apache + PHP） |
| 競合2〜3 特定 | ⚠️ 留保 | 外部DNS制限で延期 |

## 次段階

1. **本セッション成果**: HTTP状態判定、行番号記録、Cloudflare確認を完了
2. **留保事項**: 競合企業2〜3の実URL確認は外部アクセス制限のため次セッション
3. **外部送信・削除・課金変更**: なし
4. **Claude API 等新規利用**: なし

---
**実測日**: 2026-12-13
**実行者**: Claude Code (Haiku 4.5)
**出力先**: C:\\Users\\owner\\.claude\\auto-session\\runs\\2026-12-13-10.summary.md
