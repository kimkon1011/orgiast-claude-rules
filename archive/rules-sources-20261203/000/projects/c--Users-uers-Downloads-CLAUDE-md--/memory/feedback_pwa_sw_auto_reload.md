---
name: pwa-sw-auto-reload
description: PWA デプロイ後に kim のスマホ側で新版が反映されない問題は、SW から postMessage で全 tab に reload 指示 + updateViaCache=none + Dashboard タイトルバーに版番号表示で解決
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f2c5599f-869c-4124-9d2a-eee5bb34ef7e
  modified: 2026-08-20T06:37:32.605Z
---

# PWA 更新の自動 reload パターン

Next.js dev で hot reload が反映されて server は新版を配信していても、スマホ PWA 側は SW キャッシュや Chrome HTTP キャッシュで **古い bundle を掴んだまま** になる問題への対策。

## 実装 3 点セット

1. **SW の VERSION 定数 + activate で全 tab に postMessage**
   ```js
   const VERSION = 'vN-YYYY-MM-DD';
   self.addEventListener('install', (e) => { self.skipWaiting(); });
   self.addEventListener('activate', async (e) => {
     await self.clients.claim();
     const tabs = await self.clients.matchAll({ type: 'window' });
     for (const t of tabs) t.postMessage({ type: 'sw-updated', version: VERSION });
   });
   ```

2. **クライアント側: SW register 時に updateViaCache='none' + message listener で自動 reload**
   ```ts
   navigator.serviceWorker.register('/app/sw.js', { updateViaCache: 'none' }).then(reg => {
     reg.update();
     navigator.serviceWorker.addEventListener('message', e => {
       if (e.data?.type === 'sw-updated') window.location.reload();
     });
   });
   ```

3. **Dashboard タイトルバーに版番号を目視表示** (kim が新旧を即判別できる)
   ```tsx
   <h1>秘書 <span className="text-[9px]">v3-08-04</span></h1>
   ```

## Why

2026-08-04 に secretary-pc UI を大幅更新したが kim のスマホ PWA は 2 週間前の bundle を表示していた。SW が network-first でも Chrome HTTP キャッシュ + SW 自体のキャッシュで新版取得が遅延。上記 3 点で「デプロイ即反映」に近い挙動。

## How to apply

- 大きな UI 変更をした時は SW の VERSION を bump ([[project_secretary_pc]] は現在 v3-08-04)
- 新規 PWA を作る時はこの pattern をテンプレとして最初から入れる
- kim が「更新されない」と言ったら、まず版番号タグを目視確認してもらう → 古ければキャッシュ再取得誘導 (SW update 経路)

関連: [[project_secretary_pc]] [[project_claude_mobile]] [[feedback_distributed_script_cache_and_versioning]]

## 索引の要約
- VERSION+postMessage+updateViaCache=none+版タグ表示
