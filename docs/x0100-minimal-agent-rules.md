# X-0100 ブース制作・イベント企画AIの最小ルール

008（イベント企画）と014（展示会ブース制作）は、`config/x0100-minimal-rules.json` の同じポリシーを使う。専門Botへの固定ルーティング、ツール呼び出しごとの監視AI、進展のない自動引き継ぎは使わない。エージェントには案件のゴールと利用可能な根拠を渡し、必要な分担はエージェント自身が判断する。

承認で停止するのは次の5分類だけとする。

1. 支払い・課金変更 (`payment`)
2. 社外公開 (`external_publish`)
3. 社外送信 (`external_send`)
4. 削除・取消 (`delete`)
5. 契約・同意 (`contract`)

社内編集、調査、下書き、テスト、可逆なローカル変更は承認対象にしない。既存の組織全体の安全策を一括変更するものではなく、008/014の生成タスクを比較測定するための限定ポリシーである。

## 検証と実測

ポリシー構造とClaude API禁止を検査する。

```powershell
node tools/x0100-minimal-rules.mjs validate
```

014の保存済み旧ルールと最小プロンプトの入力サイズを比較する。

```powershell
node tools/x0100-minimal-rules.mjs audit
```

同じブース制作またはイベント企画タスクを旧ルールと最小ルールで1回ずつ実行し、実測した所要時間・入出力トークン・費用・成否を記録する。値はプロバイダーの実行ログをそのまま使い、推定値を混ぜない。

```powershell
node tools/x0100-minimal-rules.mjs record --variant baseline --task-id booth-001 --duration-ms 120000 --input-tokens 10000 --output-tokens 3000 --cost-usd 0.42 --success true
node tools/x0100-minimal-rules.mjs record --variant minimal --task-id booth-001 --duration-ms 70000 --input-tokens 3500 --output-tokens 2400 --cost-usd 0.18 --success true
node tools/x0100-minimal-rules.mjs report --input results/x0100-minimal-rules.jsonl
```

比較レポートは平均所要時間、入出力トークン、費用、成功率を別々に出す。コストや速度が下がっても成功率が落ちる場合は最小ルールを採用済みと判定しない。
