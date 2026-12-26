---
name: executive-inbox
description: kim の統合インボックス。Gmail/Discord/LINE/Chatwork/Slack/freee/Drive を横断監視し、対応要否・優先度判定・返信下書き・関連Drive URL 抽出を秘書アプリ上で表示。実返信との差分から判断基準を学習し継続的にブラッシュアップ。5年100億KPI に整合させる
metadata: 
  node_type: memory
  type: project
  originSessionId: f2c5599f-869c-4124-9d2a-eee5bb34ef7e
---

# 秘書インボックス（全 channel 統合）

2026-07-06 立ち上げ。「毎日これだけ見れば OK」の秘書アプリ ([[project_secretary_pc]]) の中核機能。

## KPI 整合

5 年で売上 100 億、経常利益 10 億 → **優先度判定の絶対基準**。
- 売上・大型クライアント関連 → high
- 主力事業 (オージャスト/Reブース/NEXTForward/東邦鋼業) 案件 → high
- 期限あり・法務・支払・回答期日 → high
- 内部運用・情報共有・広告 → medium/low

## Phase 分割

### Phase 1 (2026-07-06 実装、この turn)
- ソース: **Gmail (kim@orgiast.jp)** + **Discord** + **Drive**
- fetch → 分類 → 下書き生成 → UI 表示
- 実返信の手動ペースト → 差分学習

### Phase 2 (次)
- ソース追加: **LINE** (要 LINE Bot token) / **Chatwork** (要 API token) / **Slack** (要 App token)
- 実返信の自動取得 (Gmail sent folder / Discord message history)

### Phase 3
- **seisaku-team@orgiast.jp** の Gmail/Drive → DwD impersonate 経由
- **freee** の未処理項目 → freee OAuth

## アーキテクチャ

```
[Sources] --fetch--> inbox-items.json  --suggest--> per-item draft + driveUrls
                          |
                          v
                     UI (InboxWidget/Modal)
                          |
                          v
       kim が実際に返信 (現状: modal でペースト) 
                          |
                          v
              learn wrapper が diff 抽出 → reply-rules.md 追記
                          |
                          v
                次回 suggest に feed back
```

## ファイル位置

| ファイル | 用途 |
|---|---|
| `~/.claude/secretary-state/inbox-items.json` | 現状の全アイテム (fetch が上書き) |
| `~/.claude/secretary-state/inbox.jsonl` | 追記ログ (全 fetch history) |
| `~/.claude/secretary-state/reply-rules.md` | 学習ルール (learn wrapper が追記) |
| `~/.claude/secretary-state/inbox-jobs/*.json` | 非同期ジョブ状態 |
| `secretary-pc/scripts/inbox-*-wrapper.ps1` | headless claude ラッパ |
| `secretary-pc/app/api/inbox/*` | Next.js API routes |
| `secretary-pc/components/InboxWidget.tsx` `InboxModal.tsx` | UI |

## トリガー

- **on-demand**: UI 上の「更新」ボタン、または初回表示
- **自動 refresh**: `~/.claude/hooks/secretary-pc-ensure-running.ps1` の SessionStart+UserPromptSubmit で inbox-items.json が >30min stale なら fetch spawn
- 学習: kim が modal で「実際の返信」を貼って save → learn wrapper spawn

## 学習フロー

1. kim が modal で提案下書きを見る
2. 実際に自分で送信する（別ツール）
3. 秘書アプリ modal に戻って「実際の返信」欄にペースト → save
4. `inbox-learn-wrapper.ps1` が (suggested, actual) 比較 → `reply-rules.md` に 1-3 行ルール追記
5. 次回 fetch の suggest 段階で reply-rules.md を context に注入 → 精度向上

**Why:** kim の意思決定パターンをコード化するのではなく、実返信から自然に汲み取って蓄積する。手作業定義ゼロで運用中に判断基準が育つ。

## Gmail deep-link URL 書式（実運用で判明）

Gmail の item URL は **`https://mail.google.com/mail/u/kim@orgiast.jp/#all/{THREAD_ID}`** が正解。
- `/mail/u/0/` は Chrome のデフォルトアカウントに解決される → 個人 Gmail に飛ぶと thread 見つからず inbox にフォールバック
- `#inbox/{ID}` は inbox 外 (アーカイブ済み/label 移動済み) の thread で失敗 → **`#all/{ID}` を使う**
- `?authuser=` は shared URL では禁止だが kim 専用秘書アプリ内なら OK

## Known limits / 依存

- headless `claude -p` cold start 1-2 分 → refresh 完了まで UI は「更新中」表示
- Phase 1 の実返信は kim 手動ペースト（Phase 2 で auto-detect）
- LINE/Chatwork/Slack/freee/seisaku-team はまだ credential 不足 → Phase 2/3 で穴埋め
