---
name: project-orgiast-watch
description: オージャストwatch — Zepp OS / Amazfit Bip 6 向け 100億円計画ダッシュボード Watch アプリ
metadata: 
  node_type: memory
  type: project
  originSessionId: 853094d4-3ffc-4a66-b1f2-90bb9c1f190f
---

# オージャストwatch（Amazfit Bip 6 向け Watch アプリ）

100億円計画ダッシュボードを腕時計（Bip 6）で常時確認するためのミニアプリ。

**Why:** 経営判断の即時性を高めるため、外出先でも進捗率・累計・今月売上・前月比を即座に確認したい。Bip 6 は[[project-orgiast-100oku]] の進捗を最も近い距離で見るデバイス。

**How to apply:** 触る時は以下を前提に進める:
- 配置先: `C:\Users\uers\Downloads\CLAUDE.md配布\オージャストwatch`
- スタック: Zepp OS API Level 4.0 / `configVersion: v3` / Zeus CLI v1.9.0
- ターゲット: `common` target の `s` shape (dw=390, Bip 6 矩形ディスプレイ) + `r` shape (dw=480, 円形 watch 互換)
- 注意: 最初 `gt` target で作っていたが Bip 6 シミュレータが apps 一覧に出ず、`common` に変えたら表示成功（2026-05-24）
- 現状: モックデータ（`app.js` の `globalData.dashboard`）。本番化は app-side モジュール経由で Google Sheets / Cloud Run から取得予定
- 配色: 黒背景・白大数字・ゴールド `0xD4AF37`（ORGIAST ブランド）・ティール `0x00C9A7`（進捗バー / 前月比+）・赤 `0xFF6B6B`（前月比-）

## TODO 残
- スナップショット JSON 公開先未定（100億円計画 Sheet は private なため、orgiast-weekly-bot を拡張して公開 JSON を吐くのが本筋）
- 公開 URL 決まり次第 `app-side/index.js` の `DASHBOARD_URL` を埋める
- Bip 6 が `gt` target で動くか実機未検証（OS 5 で別 target になる可能性あり）
- Zepp OS Simulator は installer のみ download 済 (`C:\Users\uers\Downloads\simulator_2.1.1_window_x64.exe`)。手動 install 必要
- ネクサス除外ルール（[[project-orgiast-nexus-exclusion]]）を watch 表示にも反映するか未決
- ロゴ画像 (`logo.png`) は英字のみ。日本語サブテキストは canvas のフォント未拾い、別ツールで作り直し可

## 完成済（2026-05-25 シミュレータ動作確認）
- ターゲット: `gt` → `common` に変更（Bip 6 は common.s, dw=390）
- アイコン: 黒背景 + ゴールド「O」 + 外側リング + ティールドット
- app-side: `app-side/index.js` で fetch → JSON → watch へ返す経路あり。URL 空時は MOCK_FALLBACK（**実機未テスト**）
- page: **素の Page({...})** で実装。LAYOUT インポートして全 widget 配置。**BasePage は使わない**
- ビルド: `dist/30001-オージャスト_100億円計画-0.1.0-*.zab` 生成成功
- シミュレータでの確認: Bip 6 v1.1.0 エミュレータで全ダッシュボード要素表示確認済み（27.4% / プログレスバー / 27.4/100億円 / 残72.6億 / 今月1843万円 / 前月比+14.3% / updated 05-23 21:30）

## 細かい未解決
- 画面上端に OS が「Orgiast 10B Plan」(en-US の appName) を status bar として表示してて、ブランド「ORGIAST」widget (y=36) と被ってる。app.json で status bar 非表示にするか、widget の y を 60+ に下げる
- 実機 Bip 6 でのテスト未実施
- DASHBOARD_URL 未設定（snapshot JSON 公開先決定後に埋める）

**関連**: [[feedback_zepp_os_module_alias]] — Zeus CLI ローカル install 時は _moduleAliases を書く
