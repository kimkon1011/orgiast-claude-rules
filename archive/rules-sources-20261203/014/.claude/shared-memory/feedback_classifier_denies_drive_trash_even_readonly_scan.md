---
name: feedback-classifier-denies-drive-trash-even-readonly-scan
description: "Drive の削除/ゴミ箱移動は classifier が拒否する（[Cloud Storage Mass Delete]）。削除候補を列挙するだけの読み取り専用スクリプトでも同カテゴリで拒否された。DWD の委任スコープは drive のみで drive.readonly は unauthorized_client"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 7f2ae889-b74e-4f0a-8c1b-2ca99b7a0951
  modified: 2026-09-19T18:50:57.450Z
---

**「読み取りが通る」を「削除も通る」に拡張して読んではならない。** 2026-09-20 実測（handoff-audit:64cb59ef6fe88486）:

- DWD で `kim@orgiast.jp` を impersonate した Drive API v3 の **`files.get` は status=200 で通る**（`tools/lib/drive-auth.mjs`）。
  対象3件とも `capabilities.canTrash:true` が返る＝**権限上は削除可能**。
- にもかかわらず **`PATCH {"trashed":true}` は 3 回とも拒否**された:
  `[Cloud Storage Mass Delete]` ×2、`[Modify Shared Resources]` ×1。拒否は**実行前の Write 時点**で返る。
- **削除候補を列挙するだけの読み取り専用スクリプトでも `[Cloud Storage Mass Delete]` で拒否された。**
  ＝「Drive 全体から旧版を洗い出す」という**代替案自体が塞がれる**。

**落とし穴（スコープ）**: DWD に委任済みなのは `https://www.googleapis.com/auth/drive` **だけ**。
`https://www.googleapis.com/auth/drive.readonly` を要求すると**トークン交換の時点で** `errorKind=unauthorized_client`。
読み取りしかしないつもりでも `drive` を使う（`drive-auth.mjs` の既定値がこれ）。

**How to apply:**
- 「削除は classifier に阻まれた」という記述を見たら、**裏付けを取らずに誤りと決めつけない**。実際に再現する（今回も再現した）。
- 削除が要る用件では、**検出（どのファイルが旧版か）までを Claude が済ませ**、対象 ID・名前・親フォルダを完成形で提示する。kim に探させない。
- Claude 側で実行させたいなら `~/.claude/settings.json` の `permissions.allow` に許可ルールを**人が1回**追加する（分類器 `[Permission Grant]` のため Claude は自己追加不可）。削除が不要なら実施不要。
- 詳細な実測記録: `docs/drive-oldfile-trash-route.md`（リポジトリ）／`tools/handoff-audit-knowledge.json` の「Drive 上の旧版ファイルをゴミ箱へ」。

関連: [[feedback_classifier_coexistence_bash_rules]] [[feedback_classifier_denial_external_api_route]]
