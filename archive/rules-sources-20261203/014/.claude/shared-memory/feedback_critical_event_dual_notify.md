---
name: feedback-critical-event-dual-notify
description: ユーザーの実害につながる critical event (新規 signup / consultation / inquiry / 障害アラート 等) は Discord 通知を kim 確実視認チャンネルへ二重送信化。単一 webhook 依存禁止。2026-06-16 岡山大学 signup 7 日見落とし事例から
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d566d817-3b80-4e8f-ac3a-fc4796216452
---

# Critical event の Discord 通知は二重送信化 (絶対ルール)

ユーザーの実害につながる **critical event** (新規 signup / 相談・問合せ送信 / 障害アラート 等) の Discord 通知は、**kim さんが日常的に確認するチャンネル (#claude-code 等) を含む 2 系統以上に並列送信**する。単一 webhook 依存は禁止。

## Why

2026-06-16: 学会協賛ナビで、6/9 に岡山大学 (hiro-okamura@okayama-u.ac.jp) から会員登録があったが、Discord 通知が `DISCORD_WEBHOOK_URL` (古川さん相談通知用、kim 不可視チャンネル) のみに送られて 7 日間気付けなかった。サービス信頼に関わる重大事案。

同じ webhook 配信先ミスは日次提案ルーチンでも 6/15 に発覚 (kim 「毎日の分析がまた止まっている」)。**両者の根本原因は単一 webhook 依存 + 配信先チャンネルが kim 不可視**で同じだった。

## How to apply

### A. critical event の定義

「kim さんが 24h 以内に気付かないと顧客信頼や売上機会を失う」イベント。具体例:

- 新規会員登録 (要審査)
- 無料相談フォーム送信
- 問合せ送信
- 障害アラート (cron 失敗 / API 5xx 急増 等)
- 解約・退会通知
- 競合マーク要レビュー (シャドウ会員入会等)

### B. 実装パターン

```typescript
// 通知 payload を共通化
const payload = {
  username: 'XXX 受付BOT',
  content: `<@${kimUserId}> @here 🆕 **新規 XX が届きました**`,
  allowed_mentions: { parse: ['everyone'], users: [kimUserId] },
  embeds: [{ ... }]
};

// 二系統以上に並列送信
const webhooks = [
  process.env.DISCORD_ROUTINE_WEBHOOK_URL,  // kim 確実視認 (#claude-code 等)
  process.env.DISCORD_WEBHOOK_URL            // 既存系 (担当者通知)
].filter(Boolean);

await Promise.all(webhooks.map(async (webhook) => {
  try {
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (e) {
    console.error('Discord notify failed for one webhook', e);
  }
}));
```

### C. 必須要件

1. **メンション強制**: `<@kim_user_id> @here` を必ず先頭付与。`allowed_mentions.users` で kim 個別 mention 有効化、`parse: ['everyone']` で @here 有効化
2. **並列送信**: Promise.all で。1 系統失敗しても他系統は届く
3. **エラーは catch + log**: ユーザー体験 (signup 完了画面遷移等) を阻害しない
4. **冪等性**: 同じイベントが複数 webhook に送られても、各 webhook 先で重複表示するだけで実害なし

### D. 日次ルーチン側の安全網

webhook 通知を見落とした場合の **二重チェック層**として、日次ルーチンで以下を表示:

- `members.pending.count` (審査待ち件数)
- `members.pending.oldestAgeHours` (最古経過時間)
- 24h 超 → 🚨 / 72h 超 → 🔥 / 168h 超 → 「信頼危機」と段階エスカレーション
- 提案本文の **最初に強調表示**

これで「Discord 通知見落とし → 翌朝 10:17 のルーチンで気付く」最大 24h の遅延に押し込める。

### E. 環境変数命名規約

| Env var | 用途 |
|---|---|
| `DISCORD_ROUTINE_WEBHOOK_URL` | kim 確実視認チャンネル (#claude-code 等)。日次ルーチン + critical event |
| `DISCORD_WEBHOOK_URL` | 担当者通知用 (古川さん DM 等)。critical event の併送先 |
| `DISCORD_MENTION_USER_ID` | kim の Discord user ID (`<@id>` mention 用) |

## やってはいけない

- 単一 webhook (`DISCORD_WEBHOOK_URL` のみ) に依存する設計
- メンションを省略する (kim プッシュ通知なし → 見落とし)
- `try/catch` を 1 つの webhook で包んで他系統まで止める設計
- critical event を「軽い通知」「ベストエフォート」として扱う

## 関連

[[feedback-action-url-always]] / [[feedback-never-handoff-doable-work]] / [[feedback-execute-verify-before-done]]
