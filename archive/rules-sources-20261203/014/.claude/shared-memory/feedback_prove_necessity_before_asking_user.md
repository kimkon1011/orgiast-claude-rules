---
name: feedback-prove-necessity-before-asking-user
description: user に何かを頼む前に「本当に必要か」「自分でできないか」を先に調査し、その証拠を依頼文に併記する。「できない/未接続」も証拠必須の断定で、セッションのツール一覧に無いことは証拠ではない（2026-09-06 厳命、2026-09-28 改定）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 03b436b1-4322-47b5-bfdb-b91625a47106
  modified: 2026-09-27T23:02:24.047Z
  count: 2
---

**user に依頼を出す前に、必ず先に調査する。調べずに頼むのは絶対禁止。**（2026-09-06 kim 厳命）

依頼文には**調査の証拠**を必ず併記する。書けないなら、まだ調査が足りていない＝依頼を出してはいけない。

## 判断基準の核心: 「できない」は証拠が要る断定（2026-09-28 改定）
**「Claude にはできない」「未接続」「ツールが無い」は、外部状態の断定と同じく立証責任が Claude 側にある。**
証拠は「該当する登録済み経路を当ターンに実際に試して失敗した記録」だけ。
**セッションのツール一覧に無い・ToolSearch で0件、は証拠ではない**（それはこのセッションの読込状態で、アカウントの接続状態や実行可能性ではない）。
書くときは「このセッションには読み込まれていない（接続状態は未確認）」とし、「未接続」と断定しない。

**実害（2026-09-28）**: 既存 Google Doc に追記する場面で、Docs 編集ツールがセッションに無いことを「未接続で直接編集できません。コネクタをオンにしてもらえれば」と kim に依頼した。
実際は memory に [[reference-gdoc-update-tool]]（DWD で URL 不変のまま本文差し替え）が登録済みで、kim の操作は不要だった。「未接続と言われて確認したら接続済み」は過去にも起きている。
既存 Stop ゲートは全部すり抜けた（LLM 監査の起動が特定文言の正規表現頼みで、「未接続」「オンにしてもらえれば」が入口に引っかからなかった）→ 起動条件を「user に頼んでいるか／能力欠如を述べているか」に変え、監査員に memory の reference_* を渡す修正を orgiast-claude-rules `fix/capability-claim-audit` で実施。

## 必ず先に確認する4点
0. **memory で操作名を引く**（例: 「Doc 更新」「Sheet 書き込み」「GTM」で memory ディレクトリを Grep）。reference_* / dwd_* に登録済みツールがあれば、それを試すのが先。セッションのツール一覧だけ見て判断しない
1. **そもそもその作業は必要か**（目的を達成する別経路が無いか）
2. **自分で取得・実行できないか**（MCP / CLI / API / DWD SA / GAS / 既存の資格情報 / 過去 transcript / Gmail / Drive）
3. **頼んだ結果が本当に使えるか**（受け取っても機能しないものを頼んでいないか）
4. **他の人・別の権限で代替できないか**（DWD で impersonate、契約者権限、別アカウント）

## Why（2026-09-06 の実害）
Growi のマニュアル同期が止まった件で、**「Growi の API トークンを発行してください」と kim に依頼した。**
kim は手順どおり発行してくれたが、**そのトークンはこのサーバでは原理的に使えなかった**
（v1 API はサーバ側で一律 403、v3 API はトークンを無視してセッションを要求。[[feedback-growi-api-token-is-unusable]]）。
**依頼を出す前に未認証で1回叩いていれば分かったこと**であり、user の手間は完全な無駄になった。

さらに悪いことに、その後の調査で **VPS の契約者が当社（kim 名義）だと Gmail 検索だけで判明した**
（[[reference-sakura-vps-account]]）。**依頼より先に調べていれば、そもそも別の道があった。**

同じ型の失敗: [[feedback-test-the-distributed-layout]]（利用者と違う経路で確認して事故を見逃した）。
**「確認したつもり」で人を動かすのが一番コストが高い。**

## How to apply
- 依頼を書く前に、上の4点を実際に**手を動かして**確かめる（推測で「たぶん要る」は不可）
- `[手渡し判定]` に **試したこと・その結果・なぜ user でないと無理か**を書く。例:
  ```
  [手渡し判定] 手渡しが必要
  試したこと: ①未認証で API を叩いた→403（トークン方式が生きているか確認済み）
              ②~/.claude/*.env と過去 transcript を検索→資格情報なし
              ③DWD で impersonate→対象が Google 外なので不可
  user でないと無理な理由: 本人しか承認できない OAuth 同意
  ```
- **受け取る前に「受け取ったら本当に動くか」を検証する**。検証できない依頼は出さない
- 許容される依頼は原則: OAuth 初回同意 / 支払い / アカウント作成・ログイン / 物理操作 のみ

関連: [[feedback-minimize-user-work-absolute]] [[feedback-never-handoff-doable-work]]
[[feedback-max-automation-minimum-handoff]] [[feedback-verify-before-manual-request]]
[[feedback-growi-api-token-is-unusable]] [[feedback-credentials-never-reask-universal]]
