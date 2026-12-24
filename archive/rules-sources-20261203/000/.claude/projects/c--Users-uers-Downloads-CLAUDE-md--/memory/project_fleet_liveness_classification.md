---
name: project-fleet-liveness-classification
description: 「無音14台」は3状態の混在だった。壊れて停止は4台のみ(全部 2026-08-19 の webhook 削除が原因)。Discordの沈黙はPCの死ではない。fleet-liveness.mjs が2経路を突き合わせて理由付きで判定する
metadata: 
  node_type: memory
  type: project
  originSessionId: 739b053e-da2a-4e54-80af-2468b230e623
  modified: 2026-08-28T10:08:27.866Z
---

kim「無音14台を直して」(2026-08-27)。**まず測ったら、14台という数字自体が3つの別状態を混ぜたもの**で、
混ぜていたせいで「何を直せばいいか」が誰にも分からず数週間残っていた。PR #82 マージ済み。

## 実測（2026-08-27・同時刻に両経路）

| 経路 | 見えたPC |
|---|---|
| Discord 報告チャンネル 直近7日 | `kim-PC` **のみ** |
| 同 30日 | `kim-PC` / `HP`(9.0日前) / `macBook`(9.3日前) / `owner-PC`(8.1日前) / `百瀬かなうのMacBook Air`(7.6日前) |
| フリートシート(GAS doGet) | `kim-PC`(24h内) / **`古川龍慶のノートブックコンピュータ`(24〜72h)** |

**分解結果**: 生存 1台 / **Discordにだけ届かない 1台** / **壊れて停止 4台** /
報告実績なし(未導入・電源off) 10台 / 手入力データのみ 3台。

## 最重要: Discord の沈黙は「PCが死んだ」ではない
`古川龍慶のノートブックコンピュータ` は**シートには届いているのに Discord には一切現れない**。
webhook が 2026-08-19 に削除され kim機だけ 8/25 に自動復旧したので、他機は死んだURLを持ったまま
＝**生きているのに Discord 経路だけ無音**。1経路だけの digest はこれを「停止」と誤判定する。
→ 生死判定は**必ず2経路（Discord + シート）を突き合わせる**。

Discord に出た4台は**全部 8/18〜8/20 に停止**＝webhook 削除日と一致。原因は既知で、
該当PCで Claude Code を開けば keyserve が新しい webhook を配る（`.ps1` のままのPCは2セッション必要）。

## `never`（報告実績なし）を異常として数えてはいけない
「未導入」と「電源が入っていない」は**区別不能**で、どちらも直せない。
これを「無音」に数えると本物の障害（4台）が10台の中に埋もれる。実際それが起きていた。
`fleet-liveness.mjs` は state を `alive` / `discord-mute` / `broken` / `never` / `legacy-manual` / `uncertain`
に分け、**見出しごとに分けて出す**。

## ツール導入日より前のデータは「機械の報告実績」ではない
`fleet-sheet-report.mjs` がリポに入ったのは **2026-08-20**。それより前の日付は人の手入力なので
`legacy-manual` に分離する（`金功勇PC` / `作業用011` / `作業用004民泊用` の3行）。
分離前はこれを「壊れて停止」に数えていた。定数 `TOOL_INTRODUCED = '2026-08-20'`。

## 構成
- `tools/fleet-discord-audit.mjs` — シートに依存しない独立の真値。`discord-digest.mjs` の
  `fetchMessages` を再利用（HTTPを再実装しない）。label/hostname ごとに first/last/count と
  label↔hostname 対応を出す＝**env コピー混同の検出**にも使える。`--days N`（既定7・30で死亡時期が出る）
- `tools/fleet-liveness.mjs` — 2経路突合。`--json` / `--post`。既存の `fleet-triage-report.mjs`
  （シートのみ）は残してあり、シート読み取りは `fetchFleetSheetRows` として export 済み
- `.github/workflows/fleet-triage.yml` を `fleet-liveness --post` に差し替え（毎日09:23 JST）。
  `DISCORD_BOT_TOKEN` は `~/.claude/orgiast-discord-bot-token.txt` から `gh secret set` 済み
- `fleet-pc-map.json` — **証拠のあるものだけ**書く（推測でマージすると他PCのシート行を奪う）。
  現在 `kim-PC↔DESKTOP-2D0R4LI`（報告本文の `🖥 hostname=` が根拠）と
  `HP↔東邦2階HP`（ラベル名一致）。kim 判断待ちは `_pending` に明記

## 実測で潰したバグ（再発しやすい型）
**Windows で `new URL(import.meta.url).pathname` は `/C:/...` になる**（先頭スラッシュ付き）。
`path.resolve` が `C:\C:\...` を作り `fleet-pc-map.json` を**読めずに空マップ**となり、
統合が黙って効かず重複2台がそのまま残っていた（例外も警告も出ない）。
→ `import.meta.dirname` を使う。`fileURLToPath` でもよい。`tools/version-drift.mjs` は
`if (win32 && /^\/[A-Za-z]:/) pathname.slice(1)` で正しく処理している（こちらが手本）。
Codex はこの症状を2回直せなかったので、実パスを出力させて特定した。

## 共有作業ツリーの事故（今回も発生）
`git add` した直後、**別セッションのコミットに私の staged ファイルが巻き込まれた**（`2d9ef81`）。
結果 PR #82 に相手の GAS 変更（シートに `OSユーザー名`/`実ホスト名`/`Gitメール` 列を足す）が同梱された。
中身は十分にテストされ**補完的**（GAS 側が入れば `fleet-pc-map.json` の手入力が不要になる）だったので、
PR に併合の事実をコメントして1本で通した。分離すると相手のコミットを移す必要があり取り合いが増える。
→ **`git add` から `git commit` までを1コマンドにまとめる**。間に別コマンドを挟むと奪われる。
[[feedback_concurrent_sessions_share_worktree]]

## 未決（kim にしか決められない）
- `古川龍慶のノートブックコンピュータ` は古川未歩のPCか（別セッションも同じ質問を出している）
- シートの `作業用004民泊用` 行に `DESKTOP-2D0R4LI`（kim開発機の実hostname）が入っている一方
  `金功勇PC` 行は hostname 空。**どちらが現在の開発機の行か**決められない

## 判定結果をシートにも書く（PR #95 / #103・2026-08-28）
kim「残り4台は webhook 削除で止まったまま → **これも状況をスプレッドシートに書くようにして**」。
Discord にしか出ていないと、シートを見ても**なぜ空欄なのか**が分からない。
フリートシート右端に `稼働状態` / `状態の理由` / `状態確認日(JST)` の3列を追加した。
毎朝09:23 の GH Actions が `fleet-liveness.mjs --post --post-sheet` で自動更新する。

**壊さないための規則**（人の記入を守るのが最優先）:
- 書き込みは**この3列だけの許可リスト**。A〜E列（人間の手入力）と O列（kim の手書き）には触らない
- 行の突合は既存 `fleetPlanUpsert` と同じ。第1キーは F列完全一致、次に D列一致かつ F列が空。
  **「D列一致だが F列に別ラベル」の行は絶対に触らない**（他PCの行を奪う）
- 応答に `written`（書き込んだ列見出し）を返し、シートを読まずに検証する

### 一致した行は「全部」書く（最初の1行だけだと空欄が残る）
1台が**手入力行と機械書き込み行に分かれて複数存在する**ので、最初の一致で打ち切ると別表記の行が
全部空欄で残り、kim には「生存が2行しかない」ように見えた（実測: `kim-PC` は入るが
`kim-PC(開発機/kim)` と `DESKTOP-2D0R4LI` が空）。**一致する全行を更新する**に直して 2行→6行になった。

### シートに行が無いPCは `--append-unmatched` で追記する
Discord には出るのにシートD列に無いPC（`百瀬かなうのMacBook Air` / `owner-PC` / `macBook`）は、
**推測でどれかの行に紐付けると他人の行を奪う**ので既定では行を作らない。
kim 要望で `--append-unmatched` を付けた時だけ最下部に追記する（F列＋3列の**4列だけ**書き、A〜E は空のまま）。
毎朝の自動実行では**付けない**（勝手に行が増えないように）。

### シート全文を読まずに診断する型
`describeFleetLiveness`（D列/F列と稼働状態3列だけを返す）をコマンドキューに追加した。
「どの行が空か」を1コマンドで確認できる。**巨大なシートを丸ごと読むとコンテキストを食い、
機密列も巻き込む**ので、診断は必ず必要な列だけ返すコマンドを足して行う。

関連: [[project_fleet_status_sheet_sync]] [[project_pc_inventory_sheet]] [[project_orgiast_keyserve]] [[feedback_secret_rotation_needs_client_refresh]] [[feedback_delegation_paths_fail_silently]]

## 索引の要約
- 「無音14台」は3状態の混在。**壊れて停止は4台のみ**(2026-08-19のwebhook削除)。**Discordの沈黙はPCの死ではない**。未導入/電源offを異常に数えない。状態はシート右端3列にも書く
