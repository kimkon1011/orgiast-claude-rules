---
count: 2
name: claude-mobile-addreply-multiple-entry-points
description: Claude Mobile の addReply は /api/mirror POST だけでなく /api/share-draft POST（画面キャプチャ共有経路）からも呼ばれる。自動 spawn 等のフックは lib/mirror.ts の addReply 内に置く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f2c5599f-869c-4124-9d2a-eee5bb34ef7e
---

# Claude Mobile の addReply は複数経路から呼ばれる

スマホ → PC の reply 投入経路は最低 2 系統ある:

1. **直接返信**: PWA 内テキスト/画像入力 → `POST /api/mirror` → `addReply()`
2. **Android Web Share Target**: 画面キャプチャ等を OS の共有から → `POST /share` (multipart) → `addShareDraft()` → 後で `POST /api/share-draft` (commit) → `addReply()`

**Why:** 2026-05-30、`/api/mirror` POST だけに auto-spawn を仕込んだら、画面キャプチャ共有経路で送ったメッセージは `/api/share-draft` ルート経由なので spawn が発火せず詰まった。route 層にフックを置くと将来追加されるルートで穴になる。

**How to apply:** addReply 後に何かさせたい時（auto-spawn, 通知, ロギング等）は `lib/mirror.ts` の `addReply` 関数内に組み込む。ルートハンドラ側に書かない。スポーン処理の診断ログは `scripts/spawn-poller.log` に集約。

関連: [[project_claude_mobile]]
