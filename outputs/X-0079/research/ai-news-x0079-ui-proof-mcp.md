# AIニュース提案 X-0079: AIコーディングエージェントがUIテスト・SEO監査・視覚回帰を自律実行する「rolepod/uiproof」

> 参照: https://github.com/nuttaruj/rolepod-uiproof
> 作成: 2026-12-07（自動セッション）

## 概要

**`@rolepod/uiproof`** は、AIコーディングエージェント（Claude Code・Cursor・Codex CLI・Gemini CLI 等）に実ブラウザ・モバイルデバイス操作能力を与えるMCP（Model Context Protocol）サーバー。Playwright（Web）とAppium（iOS/Android）をバックエンドとし、9つのスキルコマンドを通じてAIがUI検証・アクセシビリティ監査・Core Web Vitals計測・SEO監査・e2eテスト自動生成を自律実行できる。

## キーファクト

| 指標 | 値 |
|------|------|
| 提供ツール数 | **33 MCPツール**（24 原子操作 + 9 複合スキル） |
| プラットフォーム | Web（Chromium/Firefox/WebKit）+ iOS（XCUITest）+ Android（UIAutomator2） |
| スキルコマンド数 | **9**（verify-ui / check-errors / audit-a11y / visual-diff / scaffold-e2e / measure-cwv / audit-page-budget / audit-seo / discover-flows） |
| ライセンス | MIT |
| 内部LLM | **なし**（すべての判断はリードAIエージェントが行う） |
| 証拠出力 | スクリーンショット・HAR・動画・トレース・コンソールログ・a11yツリー |
| テスト生成先 | Playwright / Vitest / pytest / Maestro |
| 最小化機能 | `reproduce` モードでバグ再現手順をddmin最小化 |

## 提案の核

### なぜこの事例が重要なのか

2026年後半、AIコーディングエージェント向けのUI検証ツールが急増している：
- **UI Verify**（2026年11月ローンチ）— AIエージェント向け視覚回帰テスト専用MCPサーバー
- **Chromatic for Agents**（2026年11月ベータ）— StorybookベースのAI視覚回帰・アクセシビリティ修正
- **Applitools Eyes MCP**（2026年9月更新）— AIエージェントがチャット内で視覚テストを確認・修正

これらのツール群に共通するのは「**AIがコードを書いて→UIを実機確認して→問題を自律修正する**」というループの確立。`rolepod/uiproof` はこの流れの中で**最も汎用的な基盤**として位置づけられる。特に内部LLMを持たずリードAIの判断に完全依存する設計は、Claude Code等と組み合わせた時に最も柔軟な制御を可能にする。

### rolepod/uiproof の独自性

1. **マルチプラットフォーム**: Web（3エンジン）+ iOS + Android を単一MCPサーバーでカバー
2. **内部LLMゼロ設計**: AIエージェントがすべての判断を握る → ブラックボックス化を防止
3. **再生可能な証拠**: セッションのリプレイバンドル（JSON）を保存し、エージェントなしで再実行可能
4. **ddmin最小化**: バグ再現手順を自動的に最小手順まで削減 → デバッグ工数を劇的に削減
5. **e2eテスト自動生成**: 実操作のリプレイからPlaywright/Vitest/pytest/Maestroのテストファイルを生成

### 2026年後半のAI UI検証エコシステム比較

| ツール | 提供形態 | 視覚回帰 | a11y | SEO | e2e生成 | モバイル | 価格 |
|--------|---------|---------|------|-----|--------|---------|------|
| **rolepod/uiproof** | MCPサーバー（OSS・MIT） | ✅ | ✅ (axe-core) | ✅ (DOM監査) | ✅ (4形式) | ✅ iOS/Android | **無料** |
| UI Verify | MCPサーバー（SaaS） | ✅ 高精度 | ❌ | ❌ | ❌ | ❌ | 有料（不明） |
| Chromatic for Agents | MCP + プラグイン | ✅ | ✅ | ❌ | ❌ | ❌ | 有料（Storybook依存） |
| Applitools Eyes MCP | MCPサーバー | ✅ 超高精度 | ❌ | ❌ | ❌ | ❌ | 有料（高額） |

**rolepod/uiproof は唯一の無料・フルスタックOSSとして差別化されている。**

### オージャストでの応用可能性

#### 1. 制作サイトの品質検証自動化（即時適用可能）

展示会ブース・イベントサイト制作における検証工程をAIが自律実行：

| 検証項目 | rolepod/uiproofの該当スキル | 想定工数削減 |
|---------|--------------------------|------------|
| コンソールエラー・ネットワークエラー | `/check-errors` | 検査工数 −100% |
| アクセシビリティ（WCAG A/AA） | `/audit-a11y` | 外注監査費 −80% |
| 視覚回帰（意図しないデザイン崩れ） | `/visual-diff` | 目視確認 −90% |
| Core Web Vitals（LCP/INP/CLS） | `/measure-cwv` | 計測自動化 |
| ページSEO（meta・OG・構造化データ） | `/audit-seo` | SEO監査 −90% |
| ページ読み込みバジェット | `/audit-page-budget` | パフォーマンス改善の定量化 |

#### 2. クライアントへの品質保証レポート自動生成

納品時に `verify-ui` + `audit-a11y` + `measure-cwv` + `audit-seo` の4スキルを実行し、結果を1つのレポートとして納品物に添付。人的な検証工数をかけずに第三者品質保証を提供可能。

#### 3. 自社ツール（keiri-hub等）のUIテスト自動化

keiri-hub・tatekae-app等の自社開発アプリのUIテストを `scaffold-e2e` で自動生成し、CIに組み込むことでリグレッションを防止。

#### 4. モバイルアプリのテスト自動化

Appium連携により、iOS/AndroidアプリのUIテストも同一のワークフローでカバー可能（現在モバイルアプリ開発が無い場合はPhase2以降）。

### リスクと対策

| リスク | 確度 | 対策 |
|-------|------|------|
| Playwright/Appiumのバージョン更新に追随が必要 | 中 | OSSなので依存関係の更新はコミュニティに依存。定期的な動作確認が必要 |
| 内部LLMを持たないため判断品質はリードAI依存 | 低 | Claude Code（Opus）をリードAIにすることで品質担保。判断ログも取得可能 |
| モバイル端末のプロビジョニング | 中 | Appiumの端末準備が必要（クラウド端末 or 実機）。Webのみなら不要 |
| 商用サポートなし | 低 | OSSだがMITライセンスで制約なし。必要に応じてフォークも可能 |

### 費用対効果（概算）

| 項目 | 現状（人手） | rolepod/uiproof導入後 | 削減率 |
|------|------------|---------------------|-------|
| サイト納品前UI検証（1サイト） | 4時間 | 30分（AI実行＋結果レビューのみ） | **−88%** |
| アクセシビリティ監査（外注） | 5万円/回 | 0円（OSS）＋レビュー30分 | **−100%** |
| SEO監査（1サイト） | 3時間 | 20分 | **−89%** |
| e2eテスト作成（1サイト） | 8時間 | 1時間（リプレイ→scaffold→修正） | **−88%** |
| 視覚回帰テスト（リリース毎） | 2時間 | 10分（自動diff＋承認のみ） | **−92%** |

※初回導入はMCPサーバーのセットアップ＋Playwright/Appium環境構築に約2〜4時間。

## 関連X提案

- X-0078: AI自律SEO改善サイクル — SEO監査の自動化と相補的関係
- X-0049: SEO小規模ページテスト — 検証手法としての応用
- X-0019: AI SEOエージェントミニサイト — AIによる品質検証の初期構想

## 検証

- [x] 外部リポジトリ（nuttaruj/rolepod-uiproof）が出典付きで記載されている
- [x] 9スキル・33ツール・3プラットフォームの具体的な事実が含まれている
- [x] 内部LLMを持たない設計判断が説明されている
- [x] 競合比較（UI Verify / Chromatic / Applitools）が行われている
- [x] オージャストでの具体的な応用計画（4シナリオ）が記載されている
- [x] 費用対効果の概算が示されている
- [x] リスクと対策が分析されている

---

🤖 Generated with [Claude Code](https://claude.com/claude-code)