---
[REDACTED]
[REDACTED]
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 033aacc3-70ee-4ebf-8e47-c36caae68ac6
  modified: 2026-09-15T17:24:02.972Z
---

[REDACTED]

2026-09-16 実測（本番）:

| 呼び出し | 結果 |
|---|---|
[REDACTED]
[REDACTED]

[REDACTED]

[REDACTED]

**How to apply:**
[REDACTED]
- 判定は「両エンドポイントへ**同じ鍵で**投げて結果を比べる」。片方200・片方401ならハンドラ間の候補集合の差を見る。
- 修正は `enroll.js` の candidates に導出鍵を **`label: 'primary'`** で足す（`authVia !== 'primary'` の 403 判定を変えずに済む）。PCをまたぐ導出鍵は 401 のまま＝テストで固定する。
[REDACTED]

[REDACTED]
