---
name: feedback-secret-rotation-needs-client-refresh
description: 共有秘密をローテーションする前に「配布クライアントが新値を上書き受領できるか」と「旧値を LEGACY に残したか」を必ず確認する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f3f7dc61-916b-444d-b40f-569ffb0e8dff
  modified: 2026-08-26T04:54:32.700Z
---

秘密（共有シークレット・トークン・APIキー）をサーバ側で張り替える前に、必ず次の2つを先に確認する。

1. **配布クライアントが新しい値を「上書き」で受け取れるか**。配布ツールは事故防止のため
   「既存ファイルがあればスキップ」が既定になりがちで、その既定に**更新されてほしい値**を乗せると、
   張り替えた瞬間に受け取り手が古い値で叩き続け、**永久に自己回復できなくなる**。
2. **旧値を LEGACY 側に残したか**。残していないと、新値を受け取る手段そのものが旧値の認証に依存している場合に
   鶏卵状態になる（新値をもらうには認証が要る／認証には新値が要る）。

**Why:** 2026-08-25 実測。keyserve の `ORGIAST_SHARED_SECRET` を 8/21 に張り替えたところ、
クライアント（`onboarding-sync.mjs` の `provisionKeys`）が `if (fs.existsSync(destination)) continue;` で
`keyserve.env` を絶対に更新しない実装だったため、**全PCが 8/23 以降ずっと HTTP 401** になり自己回復不能だった。
しかも LEGACY 未設定で逃げ道も無く、残っていた一時 enroll トークンだけが唯一通る状態＝
「漏れているトークンを消すと全滅する」という身動きの取れない形になっていた。

**How to apply:**
- ローテーション手順は必ず「①クライアント修正を配布 →②新値へ張り替え＋旧値を一時 LEGACY →③再デプロイ →
  ④受け取り手が新値へ移行したのを実測 →⑤LEGACY を削除」の順にする。②から始めない。
- 移行の実測手段を先に決めておく（受け取り側ログの `refreshed:` 行 / サーバの `auth via legacy` が消えたか）。
- 「既存ならスキップ」と「更新されるべき値」を同じ配布経路に同居させない。更新対象は明示的に上書き分岐を書く。
- 一時トークン（enroll 等）を消す判断は、**代替の復帰経路が実測で通ることを確認してから**。

**同じ失敗の第2形態（2026-08-26 実測・より広い）**: 中央で変わる値が**そもそも配布対象に載っていない**と、
張り替えた瞬間に全PCが静かに死ぬ。Discord webhook `1508767136301191329` が 8/19 に削除され kim が新 webhook へ
移ったが、`cost-reporter.env` は keyserve の配布10本に入っていなかったため、**kim機以外の全PC(9台)の日次自己申告が
8/21以降ゼロ件**になっていた。POST 先が 404 を返すだけで例外も警告も出ないので6日間誰も気づかなかった。
→ 対処: keyserve に `cost-reporter.env` を追加(`ORGIAST_KEYS_JSON_EXTRA3`)し、クライアント側は
`mergeEnvFile()` で**配布キーだけ更新・PC固有の `REPORTER_LABEL` は保護**する形にした(PR #56)。
教訓は2つ: ①**「PC個別設定だから配布しない」と決めた値でも、中央で変わるなら配布対象**にする
②**定期報告の途絶そのものを監視対象にする**（届かないことは自己申告されない）。

[[project-orgiast-keyserve]] [[feedback-distributed-tooling-silent-noop]] [[feedback-distributed-script-cache-and-versioning]] [[project-fleet-status-sheet-sync]]
