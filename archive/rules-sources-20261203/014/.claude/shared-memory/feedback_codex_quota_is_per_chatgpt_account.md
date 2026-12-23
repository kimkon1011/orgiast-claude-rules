---
name: feedback_codex_quota_is_per_chatgpt_account
description: Codex の利用枠は ChatGPT アカウント単位。複数PCが同じアカウントで認証していると1つの枠を奪い合う。プランを上げても、そのPCが認証しているアカウントが違えば1円も効かない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8e6bab30-f582-4b61-b135-aadaa03be70d
  modified: 2026-11-08T04:25:02.526Z
---

**Codex の枠は「PCごと」ではなく「ChatGPT アカウントごと」。プランを上げる前に、
そのPCがどのアカウントで認証しているかを必ず確認する。**

2026-09-06、kim が `kim@orgiast.jp` を Pro にしたが、kim-PC の Codex は
`seisaku-team@orgiast.jp`（Plus）で認証していたため **Pro の効果はゼロだった**。
生存3台（kim-PC / 作業用011（kimko-PC）/ nishi-PC）が同じ team アカウントで認証していれば
**1つの Plus 枠を3台で奪い合う**ことになり、2026-09-03〜09-07 の**4日間の枠切れ**はこれで説明がつく
（kim-PC だけで30日 519 回）。

## 確認コマンド（このPCがどのアカウントか）

`~/.codex/auth.json` の `tokens.id_token` は JWT。payload を base64url デコードするだけで分かる:

```
email                                          … 認証しているアカウント
https://api.openai.com/auth.chatgpt_plan_type  … プラン
```

**トークン本体は出力しない。クレームだけ抜く。**

## プラン識別子の実測（2026-09-06）

- Plus = `plus`
- kim が「Pro」として購入したもの = **`prolite`**（`pro` ではない）。
  OpenAI の価格ページ上は Pro が "From $100" で「5x or 20x more usage」と2段になっており、
  下段（$100帯）が `prolite` と思われる。**`pro` と決めつけて報告しない。実際の文字列を見る。**

## 切り替え方（実測・所要30秒）

`codex login` を**こちら側から起動**すると `http://localhost:1455` にローカルサーバが立ち、
承認URLが標準出力に出る。**そのURLを user に渡してクリックさせるだけ**で済む
（user に PowerShell を開かせる必要はない）。完了すると `Successfully logged in` が出る。

- 非対話の切替経路は**無い**。`--with-api-key` / `--with-access-token` は**従量課金のAPIキー経路**で
  ChatGPT の定額枠を使えない。`--device-auth` も結局ブラウザ承認が要る＝OAuth 初回同意は避けられない
- **切り替え前に `~/.codex/auth.json` をバックアップする**（`cp ~/.codex/auth.json ~/.codex/auth.json.bak-<日付>`）。
  戻すのはファイルを書き戻すだけ

## 「refresh token was already used」で codex-do が認証失敗する（2026-11-08 実測）

同一PCで Windows 版 codex が `C:\Users\uers\.codex\auth.json` を refresh すると、WSL の `~/.codex/auth.json`（古いコピー）の refresh token が失効する。
直し方: 両方の `last_refresh` を比べ、新しい Windows 側を WSL 側へコピー（旧版は `.bak-<日付>` で残す）。ブラウザ再ログイン不要。同じ PC・同じアカウント内のコピーなので共有には当たらない。

## 判断の順番（2本目のサブスクを買う前に）

1. 一番重いPCを、既に上げたアカウントへ切り替える（**追加費用ゼロ**）
2. 数日観測する。重いPCが抜けた分、team アカウントの枠は残りのPCだけで使うので足りる可能性がある
3. それでも枠切れが出たら team 側を上げる。枠切れは `~/.claude/executor-usage.jsonl` に残るので**自動検知できる**

⚠️ ChatGPT の個人プランは1人向け。**個人の Pro を他人のPCで使わせない。**
他のPCに枠が要るなら team アカウント側を上げるのが筋。

関連: [[feedback_no_zero_cost_agentic_executor_left]] [[feedback_subscription_plan_is_readable_locally]]
[[feedback_cost_effectiveness_first]] [[feedback_agentic_executor_backends_measured]]
