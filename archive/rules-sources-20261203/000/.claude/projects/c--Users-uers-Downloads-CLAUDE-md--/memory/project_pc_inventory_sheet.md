---
name: project-pc-inventory-sheet
description: 各PCがハードウェアスペック/開発プロジェクト/成果物を自己申告してシートへ書く仕組み。書込は許可リストでパスワード列に触れない。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 739b053e-da2a-4e54-80af-2468b230e623
  modified: 2026-08-28T10:08:03.986Z
---

kim 指示（2026-08-27〜28）「スペックも管理したい」「各パソコンでどんなプロジェクトの開発をしているかも把握したい。成果物を管理したい」。
PR #86 / #90 / #92 マージ済み。仕様は `docs/pc-inventory-spec.md`。

## 書き込み先は2つの別シート
| 内容 | シート | 経路 |
|---|---|---|
| ハードウェアスペック | **備品管理表関係データ保管用** → `PC管理表` タブ | GAS `kind:'pc-spec'` |
| 開発プロジェクト/成果物 | オージャストAI設定 実施状況＆整合性チェック | 既存の status upsert に3列追加 |

## ⚠️ 対象シートは anyone=編集者 でパスワード列を含む（未対応）
`備品管理表関係データ保管用` は **`anyone` が編集者**のまま、`ユーザ名` / `パスワード` 列を持つ。
オーナーは `seisaku-team@orgiast.jp`（kim ではない）。共有設定の見直しは**未対応**。

→ だから **シート本文を PC 側にも Claude 側にも読ませない**設計にした。
列解決と書き込みは GAS（サーバ側）に閉じ、`describePcInventoryHeaders` が**見出し行だけ**返す。
`doPost` の応答に `written`（書き込んだ列見出し）を返すので、**シートを読まずに**許可リスト遵守を検証できる。
**読まなければ漏らせない**。この型は他の機密シートでも再利用する。

## 書き込みは許可リスト方式（denylist にしない）
`PC_SPEC_FIELDS_` に載るヘッダ ＋ `情報更新日` / `No` / `ﾉｰﾄor ﾃﾞｽｸﾄｯﾌﾟ` だけを書く。
禁止列16種（ユーザ名/パスワード/購入日/購入金額/使用カード/保険/倉庫場所/状態/主な使用者/URL/デバイスID/その他 等）は
**参照すらしない**ので構造的に書けない。取得できなかった項目は**セルに触らない**（空文字で既存値を潰さない）。
検証は**列順を200回シャッフルする敵対的テスト**で行う（禁止列書込0件・空文字上書き0件）。

## 実シートに書いて初めて分かった3点（コードとテストでは出ない）
1. **1行目は見出しではない**。結合されたタイトル行（`レンタル管理表` 等）で、**見出しは2行目**。
   `コンピュータ名` を含む行を探して `PC_INVENTORY_HEADER_ROW` にキャッシュする。
2. **行番号の列は `PC No.` ではなく `No`**。見出しには改行が入る（`VGA\nGPU` 等）ので NFKC＋空白除去で照合する。
3. **`No` と種別を追加時にしか書いていなかった**ので、先に作られた行が永久に空だった。
   → **既存行でも空欄なら埋める**（人の記入は絶対に上書きしない）。

## 夜間ジョブに `--specs` が無く、永久に1台のままだった（2026-08-28 実測・重要）
`fleet-poller` は `fleet-sheet-report.mjs` を**引数なし**で呼んでいたため `--specs` が付かず、
**どのPCもスペックを一度も送っていなかった**。シートの1行は手で叩いた kim機の分だけ。
→ `.mjs` と `.ps1` の両方に `--specs` を追加し、`tools/fleet-poller-specs.test.mjs` で固定（mutation 検証済み）。
**一般則: 新しいフラグを増やしたら、定期実行の呼び出し側にも入っているかを機械で固定する。**
引数が1つ落ちても誰も気付けない。

また `--specs` を付けると payload 自体が `kind:'pc-spec'` になり
**フリートシートの通常更新が黙って止まる**実装だった。別シート宛なので POST を2本に分けた。

## 収集側の実装メモ
- `tools/hardware-spec.mjs` — Windows は `Get-CimInstance`（**`wmic` は使わない**）。
  必ず `Select-Object` してから `ConvertTo-Json` する（付けないと CIM メタデータごと**295KB**になり値が取り出せない）。
  レジストリパスの `\0*` は **JS テンプレートリテラルで NUL 文字**になるので `\\0*` と書く。
  `OSArchitecture` は CP932 で化けるので `normalizeBits()` で `64bit` に正規化する。
  `AdapterRAM` は 32bit 幅で 4GB 以上を表せない（GTX 1070 Ti を 4GB と誤報）→ レジストリの
  `qwMemorySize` を優先し、飽和値なら **VRAM を書かない**（誤値より無い方がよい）。
  有無項目は **あり / なし / 判定不能** の3値。`WmiMonitorConnectionParams` は接続中モニタの方式しか
  返さないので、HDMI が無いことは端子が無い証拠にならない → 断定できない側は `判定不能`。
- `tools/project-inventory.mjs` — **会話内容を一切読まない**。transcript から取るのは `"cwd"` の1フィールドだけ。
  プロジェクト名は **basename のみ**（フルパスには OS ユーザー名が入る）。

## GAS のデプロイ
`gas/fleet-status-sheet/` を `clasp push -f` → `clasp deploy --deploymentId AKfycbwy…` で **URL を維持**。
Script Property は Drive のコマンドキュー（`claude-fleet-status-cmds` フォルダに `cmd_*.json` を置く。
1分間隔のトリガーが処理し `result_*.txt` を書く）経由で投入する＝kim の手作業ゼロ。

**罠**: GAS を変更しても**デプロイしないと何も起きない**。別セッションが追加した3列
（OSユーザー名/実ホスト名/Gitメール）も未デプロイのまま放置されており、
「シートがほとんど変わっていない」の原因になっていた。**push と deploy はセットで行う。**

関連: [[project_fleet_status_sheet_sync]] [[project_fleet_liveness_classification]] [[feedback_delegation_paths_fail_silently]] [[feedback_test_under_real_runtime_conditions]]

## 索引の要約
- 対象シートはanyone編集可でパスワード列あり→**本文を読まずGASに閉じる**。許可リスト書込。見出しは2行目・列は`No`。**定期実行に--specsが無く永久に1台**だった
