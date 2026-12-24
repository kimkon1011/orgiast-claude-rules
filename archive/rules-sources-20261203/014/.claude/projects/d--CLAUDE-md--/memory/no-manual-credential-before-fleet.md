---
name: no-manual-credential-before-fleet
description: APIキー等の秘密が無いとき、userへpaste依頼する前に必ずフリート/keyserve/配布経路を試し切る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6e5fd284-c4cc-48a9-a0e4-fec0a0f0ea21
---

配布物のキー（OpenRouter 等）がこのPCに無いとき、**userにキーを貼らせる手作業を依頼してはならない**。登録済みの自動配布経路を当ターンで試し切るのが先。

**Why:** 2026-11-02 GridBeyond ブース案件で、OpenRouter キーがこのPC（seisaku-team@）に無いと分かった時点で、keyserve enroll/フリート委譲を試さず kim に「キーを貼って」と credential の手入力を依頼した。user から「しゅとくできるはず／そちらで／手間をかけるな／ルール違反／再発防止」と指摘された。ONBOARDING の「手作業依頼前に代替経路を調査・証拠提示」「Claude にできることを部分最適で user へ回すのは絶対禁止」「未試行のまま user に設定・接続を頼まない」に違反。

**How to apply:** キー不在を検知したら、paste 依頼の前に次を順に試し、各失敗を証拠として記録する。
1. このPCの全パスを走査して実キーの有無を確認（プレースホルダ `sk-test`/`sk-or-1` は除外）。
2. keyserve 配布: `keyserve-status.mjs` を見て、enroll 済みなら `onboarding-sync.mjs --force` でキー群を取得。
3. 未enroll（keyserve.env 無し＝primary 無し）なら、**自力でenrollトークンは発行できない**ので、フリート経由で primary PC（kim-PC 等）に (a) enroll トークン発行、または (b) その処理自体（例: ブースパース生成）を委譲する。transport は fleet-mail / Discord。
4. どうしても自動経路が全滅した証拠が揃ったときだけ、理由と試行ログを添えて user に最小の1手を依頼する。

秘密そのもの（キー文字列）を user にチャットへ貼らせるのは最後の手段。関連: [[booth-perse-3patterns]]
