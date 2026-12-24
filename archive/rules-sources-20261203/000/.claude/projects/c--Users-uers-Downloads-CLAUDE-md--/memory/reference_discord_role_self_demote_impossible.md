---
name: reference-discord-role-self-demote-impossible
description: bot は自分の最上位ロールを編集できない。Administrator の剥奪は position が上の別 bot（=そのデプロイ環境）からしか通らない
metadata: 
  node_type: memory
  type: reference
  originSessionId: 4921bfa6-32fb-479a-bc42-1f1265a3de78
  modified: 2026-09-17T09:55:20.923Z
---

Discord の permission hierarchy により、**bot は自分の最上位ロールを自分で編集・剥奪できない**（`PATCH /guilds/{g}/roles/{role}` も `DELETE /members/{u}/roles/{role}` も、対象ロールが自分の最上位より下でないと通らない）。「bot に Administrator を付けたまま最小権限へ直す」作業は、**必ず position が上の別主体**が要る。

**オージャストの実測値（2026-09-17 / guild `715211007307284530`）**
- `tanom-bridge`(bot `1519223622781112403`) のロール `1519223968500813927` = position **2**
- 共有コネクタ `clawd-connector`(bot `1511684767546871818`) のロール `1511687036413677648` = position **4**・Administrator あり → **こちらなら編集できる**
- コネクタの `DISCORD_BOT_TOKEN` は Vercel の **sensitive かつ production 限定**。値は読めず preview にも流用できない（[[feedback_vercel_env_pull_hides_values]]）。
  → 解は「token を読む」ではなく **コネクタ本体に tool を足して production へデプロイし、その実行時 env で動かす**。preview 検証は token が無く 503 になるので原理的に不可能で、**本番直デプロイ＋`vercel rollback` 退避**しか経路がない。
- チャンネル閲覧は overwrite で明示付与する運用（`type:1` の member overwrite）。VIEW_CHANNEL は **1024**。view+send+embed+tts = **23552**（22528 は VIEW_CHANNEL 抜けの誤り）。

**How to apply:**
- 「bot の権限を絞る」依頼が来たら、先に `GET /guilds/{g}/roles` で **position の上下**を確認してから経路を決める。上位主体が無ければその時点で人手（サーバー所有者のトグル）が唯一の道になる。
- 30秒のトグル1回に対し、共有本番サービスのデプロイ2回を投じる取引になる場合がある。**費用対効果を1行で提示してから**進める（[[feedback_cost_effectiveness_first]]）。
- 権限変更系は classifier が `Permission Grant` で止める。迂回せず user の実指示を取り、必要なら `permissions.allow` へ委譲コマンドを追加する（[[feedback_minimize_user_work_absolute]] の上限条項）。
