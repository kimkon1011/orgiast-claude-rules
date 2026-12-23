---
name: project-event-shop-rental
description: オージャストの機材レンタルサイト（旧 EC-CUBE 刷新想定）。Phase 1 MVP 稼働中だが 2026-08-17 に kim 指示で凍結、event-shop.jp イベント百貨店を優先
metadata:
  node_type: memory
  type: project
  originSessionId: 5a9c81b8-9ef8-4f05-b687-8a6c0715b11a
  modified: 2026-08-28T06:56:56.083Z
---

# 現状 (2026-08-28)

**方針**: 2026-08-17 kim 指示で **凍結**。既存 event-shop.jp（Vercel + Next.js の別サイト、旧 EC-CUBE ではない）のイベント百貨店を優先し、以降の作業は待機。触らない。

## 稼働中の状態

- **Frontend**: [event-shop-rental.vercel.app](https://event-shop-rental.vercel.app) 稼働中（Vercel prod、Next.js 16 App Router + Tailwind + @supabase/ssr）
- **Supabase items**: 公開中 **2478 件**（元 2855 - Fable5 判定 NG 309 - M列所在不明/学会セット 68）
- **カテゴリ**: 15 種類（ステージ・パネル / 電源・配線 / 装飾・展示 / 文具・事務用品 / 映像・撮影機材 / 工具・作業用品 / 家具・什器 / 看板・サイン・POP / 照明・ライト / 衛生・清掃 / キッチン・飲食用品 / 梱包・運搬 / 衣装・コスチューム / その他 / 音響・PA）
- **description**: Slides から Phase A で 53 items 反映済
- **画像**: Drive `/file/d/<ID>/view` を `drive.google.com/thumbnail?id=<ID>&sz=w<size>` で正規化表示

## 構成

- **作業ルート**: `c:\Users\uers\Downloads\CLAUDE.md配布\event-shop-rental\` (gas/, web/, docs/)
- **Supabase project**: `gxgurdozwkgnlaprjfnq` (kimkon's Org Pro Plan, org ID `fhlnkjtpsleiievsnhmn`, Tokyo)
- **データソース (マスター Sheet)**: [備品管理表（全体）](https://docs.google.com/a/orgiast.jp/spreadsheets/d/1QCW86DIri6nryqheFKw8Cr6e9Ce0YRV6FvFFW0zqBnc/edit) / シート「備品在庫管理表」（4187 データ行、row 3 ヘッダ、row 4+ データ）
- **GAS Apps Script**: scriptId `1aHL_y1K4zxnjtyVNHJZeHEUCGhauwNTr7yiCGJwP10dwBKEptlU85z-f`、Web App deployment `AKfycby15vLlL0zzxL3piKIDPUkER_slXqfyw0whWhNBOeuLIf5DwZCgMC-GTJo7QVVRHeb0_w` (MYSELF アクセス、@4 が最新)
- **Drive コマンドキュー**: フォルダ ID `1clF4zHtHlC1VixbsrX-JC9wuxS4G62wc` ([[feedback-gas-command-queue]] 方式)
- **Discord webhook**: `.env.local` と Vercel env に設定済、テスト送信 OK
- **event-shop.jp DNS**: 既に Vercel 別プロジェクト（Next.js の別サイト）を指している。event-shop-rental とは紐付いていない

## GAS Code.js の主要関数（2026-08-10 以降）

- `ping / listCommands / getInventoryHeaders / getInventoryAll / getInventoryRange` — 読取系
- `getRangeFromSpreadsheet / dumpRangeFromSpreadsheet` — 別 Sheet 読取（バックアップコピーからの復元用に追加）
- `markRentalCandidates` — `setValue(r.value || '◯')` で空欄化不可の罠あり
- `markRentalCandidatesBulk` — 空欄セルにのみ書き込む（上書き不可）
- **`setCells(cells)` — read-back verify 付き**（`SpreadsheetApp.flush()` → `getValue()` で実値照合、空文字を許容、任意 row×col×value を粒度自在に書ける主力）
- `syncToSupabase` — stub のまま（Phase B 未実装）

## 列マッピング（実シート確認済）

- C(2)=備品コード / D(3)=品名 / E(4)=倉庫在庫数（現役）/ G(6)=分類（旧、参考用）/ L(11)=倉庫場所（"所在不明"は除外）/ M(12)=倉庫内場所（"所在不明"で除外追加）/ N(13)=備考（社内用）/ Q(16)=画像 / R(17)=サイズ縦 mm / S(18)=サイズ横 mm / T(19)=サイズ高さ mm / V(21)=消耗品◯ / AN(40)=レンタル商品◯ / AO(41)=カテゴリ（新設、稼働中）/ **AP(42)=容積 m³** / AQ(43)=重量(kg)

## AP列（容積 m³）の履歴

1. **Phase A (2026-07-06)**: 私が誤って AP列（元は容積列）を「サイト説明」ヘッダで上書き、53 件の元容積値を消失
2. **2026-08-07**: Sonnet subagent 解析で誤りを検知 → AP列 53 件を空欄化 + ヘッダ削除
3. **2026-08-08**: AP3 ヘッダを「容積」に書き戻し、GAS `setCells` を実装（read-back verify）
4. **2026-08-10**: kim が Sheets バージョン履歴（7/5 17:12）からバックアップコピー作成 → subagent が **item_code キーで突き合わせて 53 件を全復元**（行ズレ 0、verify 全 pass）
5. **2026-08-10**: AP列空欄 103 行を「サイズ列 R×S×T mm 数式 / 品名パース / Sonnet 直接推測 6件」の 3 段で埋め、全 verify pass
6. **2026-08-17**: プロジェクト凍結。**Task 1/2（1527/1535/2060/2075 の R×S×T 再計算 + AP列全体を「数量1個あたり」に統一）は subagent 停止したまま未着手**

## 単位

- サイズ列 (R/S/T) = mm
- AP列 = m³
- 数式: `容積(m³) = R(mm) × S(mm) × T(mm) / 1_000_000_000`
- 検証: ボルトトラス 300×300×600mm → 0.054 m³ で実データと一致

## 凍結時点の未実施タスク（着手する場合は新セッションで）

1. **Task 1 再計算**: 1527 プロジェクタースクリーン200" / 1535 Deckers トロマット W5400×H2000mm 布 / 2060 ホワイトボード / 2075 台車セット5個 — kim が R/S/T mm を入力済なので再計算するだけ。2919 テーブル汎用は触らない
2. **Task 2 「1個あたり」統一**: AP列全体で品名の「N個/枚/本/セット」表記を抽出して `AP÷N` で 1 個あたり容積に置換（例: マジック結束バンド50個 0.005 → 0.0001）
3. **Phase B**: GAS `syncToSupabase` 本実装（Sheet → Supabase items へ日次同期、AP列は対象外、`items.description` は Supabase 単一真方針）
4. **Slides アンマッチ 27件**: モニター系 5 / 冷蔵ショーケース 2 / 商品棚 / アクリルボックス / 等 — Sheet AP列に kim が直接書けば Phase B 実装後に自動同期
5. **AN列◯クリア (Fable5 NG 309 + M列/学会セット 68 = 377件)**: kim 指示で **対応不要**（AN列◯はどうでもいい）
6. **event-shop.jp DNS**: 既に Vercel + Next.js の別サイトが動いているので、そちらに合流するか event-shop-rental を殺すか kim 判断

## 既存 event-shop.jp（別プロジェクト、優先対象）

- DNS: Vercel 216.198.79.1、`server: Vercel`、Next.js 静的サイト（Age 991943 = 12日以上キャッシュ）
- vercel domains ls では event-shop-rental プロジェクトには紐付いていない
- 別途 kim または別担当が管理している Vercel + Next.js プロジェクトが稼働中
- 旧 EC-CUBE `event-shop.jp/admin/` (`eventshop` / `ui32ni87vc`) は Growi Part08 記録の情報だが、現在 DNS は既に Vercel を指しているため EC-CUBE 側は非公開の可能性

## 重要な教訓

- **既存列を上書きする前に必ず列全体を dump して用途を確認**（Phase A の失敗）
- **バックアップコピーからの復元は item_code キーで突き合わせ**（行ズレ吸収）
- GAS setValue には verify（`flush()` → `getValue()`）を必ず付ける（silent ignore 対策、[[feedback-gas-clasp-unified]] rule 3）
- 関連: [[feedback-gas-trigger-code-cache]] — clasp push 後 Web App `?cmd=setup` 再踏み + `clasp deploy --deploymentId <既存ID>` で同一 URL 最新化
- 関連: [[feedback-no-fable5-subagent]] — Fable5 は全用途禁止、Sonnet/Opus/Codex で代替

## 索引の要約
- [[project_visionwatch_lp]] [[project_rebooth_site]] [[project_tanom_ai]] [[project_expo_index]]
