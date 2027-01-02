---
name: feedback_no_mass_taskkill_chrome
description: Playwright等の後始末で taskkill /IM chrome.exe を打たない（kimの常用Chromeを巻き添えで閉じる）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 656ade07-85bf-4ce8-9d0a-5a45c6602319
---

Windows の kim 環境では**通常のChromeが常に多数タブで開いている**。Playwright(channel:'chrome')の暴走プロセスやハングを止めるとき `taskkill /F /IM chrome.exe` を打つと、自動化用だけでなく **kim の常用ブラウザも全部閉じてしまう**（2026-07-11 meditation-broadcaster のドライラン無限ループを止める際に実際にやってしまった）。

**Why**: 自動化Chromeと日常Chromeは同じ chrome.exe イメージ名。/IM は名前一致で全プロセスを殺す。

**How to apply**: ハングの後始末は (1) まず該当 `node` プロセスだけを止める(`taskkill /F /IM node.exe` も他のnode作業を巻き添えるので PID 指定が理想) (2) Playwright は launchPersistentContext の profile-dir が分離されているので、そのプロファイルを使う Chrome を PID で特定して個別kill (3) そもそも無限ループを作らない=停止条件が NaN/undefined にならないようガード。全消し taskkill は最終手段。関連: [[project_meditation_broadcaster]] [[project_yahoo_auction_sniper]]

## 索引の要約
- PID指定
