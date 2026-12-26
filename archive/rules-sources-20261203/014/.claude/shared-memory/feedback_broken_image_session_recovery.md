---
count: 2
name: broken-image-session-recovery
description: Claude Code セッションjsonlに壊れた画像が混入したら、画像 content block と toolUseResult を regex で除去。形式が複数あって落とし穴あり
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 37cfabc7-363b-4013-896a-214a6d27ce3d
---

Claude Code のセッション (`~/.claude/projects/<dir>/<uuid>.jsonl`) で「API Error: an image in the conversation could not be processed and was removed」が繰り返し出るときの対処。jsonl は append-only で全 turn が毎回 API に送られるため、一度入った壊れた画像が永続的にエラーを出し続ける。

**Why:** 2026-05-28 ブース制作アプリセッション (15MB) でこの状況が起きた。1 つでも壊れた画像があるとセッション全体が死ぬので、安全策として全画像を text placeholder に置換する。

**How to apply:** 該当 jsonl を特定 → タブを閉じてもらう → バックアップ → regex 置換 → 元に戻す。タブが開いていると VSCode 側の in-memory 状態に上書きされる。

### 落とし穴 3 つ

1. **画像 content block の field 順序が複数ある**:
   - 通常: `{"type":"image","source":{"type":"base64","media_type":"image/png","data":"..."}}`
   - tool_result 内: `{"type":"image","source":{"type":"base64","data":"...","media_type":"image/jpeg"}}` ← media_type が data の **後ろ**
   - `[A-Za-z0-9+/=]*` で base64 を縛ると順序固定になり片方しか拾えない

2. **toolUseResult は別フィールド**: `message.content` 以外に top-level `"toolUseResult":{"type":"image","file":{"base64":"...","dimensions":{...}}}` がある。API には送られない (UI 用) が、ファイル肥大化の主因。中に `dimensions` 等のネスト object があるので 1-level nested regex が必要

3. **PowerShell `[regex]::Replace` で `[^{}]*` が最も安全**: フィールド順序を問わず source / file の中身を全部消せる。ただし子に object があると失敗 → toolUseResult は `(?:[^{}]|\{[^{}]*\})*` で 1-level 対応

### 動く regex (PowerShell)

```powershell
$patternImg = '\{"type":"image","source":\{[^{}]*\}\}'
$replaceImg = '{"type":"text","text":"[image removed during session recovery]"}'
$patternTUR = '"toolUseResult":\{"type":"image","file":\{(?:[^{}]|\{[^{}]*\})*\}[^{}]*\}'
$replaceTUR = '"toolUseResult":{"type":"image","file":{"base64":"","type":"image/removed","originalSize":0}}'
```

queued_command attachment 内 (`"attachment":{"type":"queued_command","prompt":[{"type":"image",...}]}`) も `$patternImg` で同時にカバーされる。

### 復旧手順

1. `Get-Content $jsonl -TotalCount 1` で sessionId / cwd 確認
2. `Copy-Item $jsonl "$jsonl.bak-YYYY-MM-DD"`
3. StreamReader/StreamWriter で line streaming、各行に regex 適用
4. `ConvertFrom-Json -Depth 100` で全行 valid JSON 確認
5. `Move-Item -Force` で本ファイル置換
6. user に「タブ再オープン」依頼

cwd/sessionId は jsonl 1 行目の summary か 2 行目の cwd フィールドで確認可。Claude Code は session-id 単位で resume するので uuid を変えなければ自動継続する。

参考: 2026-05-28 のセッション復旧で画像 35 個 + toolUseResult 7 個除去、16MB → 6.8MB に。
