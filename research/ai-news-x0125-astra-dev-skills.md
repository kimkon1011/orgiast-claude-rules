# AIニュース提案 [X-0125]: Astra開発スキル8選 — 自律エージェントループとUI/UX最適化

**観測日:** 2026-12-14
**出典:** 
- Autoresearch — https://github.com/uditgoenka/autoresearch (~6,940 stars)
- Vercel Agent Skills — https://github.com/vercel-labs/agent-skills (~35,800 stars)
- Open Astra — https://openastra.net (agent runtime)
- Superpowers — https://github.com/obra/superpowers (dev methodology)
- superpowers-mcp — https://github.com/Poseidoncode/superpowers-mcp (MCP bridge)
- Playwright MCP — https://github.com/microsoft/playwright-mcp (browser automation)
- Blender MCP Skill — https://github.com/ildargiv/blender-mcp-skill
- Blender Agent — https://github.com/hotspoons/blender-agent

---

## 1. 概要

Astra（Open Astra）をベースに、8つのAI開発スキルを組み合わせるフレームワーク。本ドキュメントでは中核となる **Autoresearch** と **Vercel Agent Skills** を中心に、関連ツールとの統合方法を解説する。

**ゴール:** オージャストの展示会ブースサイトUI改善・ブース3D制作・システム開発に、自律エージェントループと専門スキルを組み合わせて適用する。

---

## 2. 8つのスキル一覧

| # | スキル | Stars | 用途 | オージャスト適用先 |
|---|--------|-------|------|-------------------|
| ① | **Autoresearch** | ~6,940 | 仮説→実装→検証→改善の自律ループ | サイト改善PDCA、SEO最適化、コンテンツ改善 |
| ② | **Astra Agent Runtime** | — | マルチエージェント・永続メモリ・MCP対応 | システム開発の基盤ランタイム |
| ③ | **Superpowers** | ~3,000 | コードエージェントの開発方法論（TDD・レビュー・ブランチ管理） | 制作物の品質管理 |
| ④ | **superpowers-mcp** | — | SuperpowersをMCPサーバーとして提供 | Cursor/Claude Desktopからの利用 |
| ⑤ | **Playwright MCP** | — | ブラウザ自動化（70+ツール、アクセシビリティツリーベース） | E2Eテスト・スクリーンショット検証・UI変更の自動確認 |
| ⑥ | **Vercel Agent Skills** | ~35,800 | UI/UX改善・React最適化・Next.js高速化 | イベントサイトUI改善 |
| ⑦ | **Blender Skills** | ~500 | 3Dモデリング・シーン生成・レンダリング | ブース3Dデザイン・バーチャル展示 |
| ⑧ | **Vercel Deploy** | — | デプロイ自動化 | CI/CDパイプライン |

---

## 3. ① Autoresearch — 自律目標駆動ループ

### 3.1 概要

Autoresearch は Claude Code 上で動作する自律ゴール駆動ループ。Karpathyの原コンセプトを発展させ、**Modify → Verify → Keep/Discard → Repeat** のサイクルで目標に向けて改善を繰り返す。

### 3.2 コアコマンド

| コマンド | 機能 |
|----------|------|
| `/autoresearch` | 目標を入力→自動分類→成功基準導出→ループ開始 |
| `/autoresearch:fix` | バグ修正専用ループ |
| `/autoresearch:security` | セキュリティ診断・修正ループ |
| `/autoresearch:improve` | 品質改善ループ |
| `/autoresearch:debug` | デバッグ専用 |
| Fork-and-flush | プラトー脱出機構（状態をリセットして別アプローチ） |

### 3.3 動作フロー

```
1. 目標と評価基準の設定
   └ ユーザーが自然言語で目標を入力 → 自動分類
   └ 成功基準（KPI・検証方法）をAIが導出
2. 仮説生成
   └ 現状分析 → 改善仮説を1つ生成
3. 実装（1フォーカスチェンジ）
   └ 1つの変更だけを適用
4. 機械的検証
   └ テスト・ビルド・Lintを自動実行
   └ 悪化したらgitで自動revert
5. 結果記録
   └ 各イテレーションの結果をログ
6. ループ
   └ 成功基準達成 or 上限イテレーションまで繰り返し
   └ プラトー時は Fork-and-flush で脱出
```

### 3.4 オージャスト適用例

**展示会ブースサイト改善:**
- 目標: 「ランディングページのCTRを20%向上」
- 評価基準: クリック率・滞在時間・直帰率
- Autoresearchループ: タイトル変更→CTR確認→改善/差し戻し→次の仮説

**SEOコンテンツ最適化:**
- 目標: 「展示会ブース施工事例のAI Overview引用率を3倍に」
- 評価基準: AI Overviewでの表示回数・引用元としての出現数

---

## 4. ⑧ Vercel Agent Skills — UI/UX最適化

### 4.1 概要

Vercel Labsが公開するAIエージェント向けスキル集。React/Next.jsアプリケーションのUI/UX、パフォーマンス、アクセシビリティを包括的に改善する。

### 4.2 内蔵スキル一覧

| スキル | ルール数 | 機能 |
|--------|---------|------|
| **react-best-practices** | 40+ | React/Next.jsパフォーマンスルール（メモ化、バンドル最適化、レンダリング戦略） |
| **web-design-guidelines** | 100+ | UIアクセシビリティ・パフォーマンス・UXルール |
| **vercel-optimize** | — | Vercelプロジェクトのコスト・パフォーマンス・信頼性監査 |
| **writing-guidelines** | 80+ | ドキュメント・プローズ向けライティング手引書 |
| **react-native-guidelines** | 16 | React Native/Expo向けルール |
| **react-view-transitions** | — | View Transition APIアニメーション |
| **composition-patterns** | — | Reactコンポジションパターン集 |
| **deploy-to-vercel** | — | Vercelデプロイ自動化 |

### 4.3 インストール

```bash
npx skills add vercel-labs/agent-skills
```

AIエージェントへの指示例:
```
Before building this website, research the following design resources 
and use them to inform your decisions:
- vercel-labs/agent-skills (web-design-guidelines, react-best-practices)
```

### 4.4 オージャスト適用例

**展示会ブースサイトUI改善:**
1. web-design-guidelinesで既存ページを100+ルールで監査
2. react-best-practicesでレンダリング最適化（SSR/ISR/CSRの適切な選択）
3. vercel-optimizeでコスト・パフォーマンス監査
4. composition-patternsでコンポーネント設計の改善
5. 改善結果をAutoresearchループで継続的に検証

---

## 5. 組み合わせパターン

### 5.1 システム開発: Astra × Superpowers × Playwright MCP

```
Astra Runtime（エージェント基盤）
  ├ Superpowers（開発方法論）
  │   ├ ブレインストーミング → 計画立案
  │   ├ git worktree分離 → サブエージェント駆動開発
  │   ├ TDD（Red/Green） → コードレビュー
  │   └ ブランチ完了処理
  └ Playwright MCP（自動検証）
      ├ アクセシビリティツリーによるUIテスト
      ├ フォーム入力・クリック操作の自動化
      └ スクリーンショット比較による回帰検出
```

**ワークフロー:**
1. Superpowersの `feature-pipeline` で機能追加を計画
2. git worktreeで独立環境を作成
3. Playwright MCPでテスト駆動（Red: テスト作成）
4. Codex/Claude Codeで実装（Green: テスト通過）
5. Playwright MCPでE2E検証
6. Superpowersのレビュープロセスで品質確認
7. ブランチ完了 → マージ

### 5.2 サイト改善: Vercel Skills × Autoresearch

```
Vercel Agent Skills（診断・ルールベース改善案）
  └ web-design-guidelinesで100+項目監査
  └ react-best-practicesでパフォーマンス改善案
       ↓
Autoresearch（自律ループで実装・検証）
  ├ 仮説: 改善案から1つ選択
  ├ 実装: Vercel Skillsのルールに従って変更
  ├ 検証: Playwright MCPでUIテスト / Lighthouseでパフォーマンス計測
  └ ループ: 改善/差し戻しを繰り返し
```

### 5.3 ブース3D: Astra × Blender Skills

```
Astra Runtime
  └ Blender Agent（hotspoons/blender-agent）
      ├ MCP経由でBlenderを操作
      ├ 3Dモデリング・テクスチャ・ライティング
      └ スキルライブラリ（95スキル: modeling, production, pipeline）
           └ オージャストカスタムスキル: 展示会ブース標準サイズ
              (3m×3m, 6m×3m, 9m×6m, etc.) の自動生成
```

---

## 6. 実装手順（オージャスト）

### フェーズ1: 基盤構築

```bash
# 1. Open Astra のインストール
# 公式: https://openastra.net

# 2. Vercel Agent Skills の追加
npx skills add vercel-labs/agent-skills

# 3. Superpowers MCP のセットアップ
# superpowers-mcp を MCP サーバーとして設定

# 4. Playwright MCP の追加
npx @playwright/mcp

# 5. Blender MCP のインストール
# Blenderアドオンとして公式MCPサーバーを追加
```

### フェーズ2: サイト改善パイプライン

1. **監査:** Vercel Skills web-design-guidelinesで既存サイトを100+項目監査
2. **優先順位:** P0/P1の重要項目を特定
3. **改善ループ:** Autoresearchで1項目ずつ改善・検証
4. **検証:** Playwright MCPでUIテスト自動化
5. **デプロイ:** Vercel Deployスキルで自動デプロイ

### フェーズ3: ブース3Dパイプライン

1. **環境:** Blender + MCPアドオン + Blender Agent
2. **標準テンプレート:** 3m×3m/6m×3m/9m×6m のブース標準形状
3. **自動生成:** 過去の施工事例データからAIがブースデザイン生成
4. **カスタマイズ:** クライアント要件に合わせてテクスチャ・色・レイアウト調整
5. **レンダリング:** 高品質レンダリング画像を出力

---

## 7. 品質・コスト管理

### 7.1 コスト制御

| 手法 | 効果 |
|------|------|
| Autoresearch上限イテレーション設定 | 無制限ループ防止 |
| Playwright MCP（アクセシビリティツリーベース） | スクリーンショト不要でトークン節約 |
| Vercel Skillsルールベース監査（LLM呼出最小） | トークン消費を抑えた定量的診断 |
| Superpowers TDD（Red/Green） | 変更の品質を自動保証 |

### 7.2 品質保証

1. Superpowersのレビュープロセス（コードレビュー + アーキテクチャレビュー）
2. Playwright MCPによるE2Eテスト自動化
3. Vercel SkillsルールによるUI/UX監査
4. Autoresearchの機械的検証（テスト通過 + revert自動化）

---

## 8. 関連リソース

| リソース | URL | 用途 |
|----------|-----|------|
| Autoresearch | https://github.com/uditgoenka/autoresearch | 自律改善ループ |
| Vercel Agent Skills | https://github.com/vercel-labs/agent-skills | UI/UX改善 |
| Open Astra | https://openastra.net | エージェントランタイム |
| Superpowers | https://github.com/obra/superpowers | 開発方法論 |
| superpowers-mcp | https://github.com/Poseidoncode/superpowers-mcp | MCP統合 |
| Playwright MCP | https://github.com/microsoft/playwright-mcp | ブラウザ自動化 |
| Blender Agent | https://github.com/hotspoons/blender-agent | 3D自動化 |
| Blender MCP Skill | https://github.com/ildargiv/blender-mcp-skill | Blenderスキル |
| Blender AI Skills | https://github.com/SamuelAsherRivello/ai-skills-blender | AI×Blender |

---

## 9. 既存リソースとの統合

### 9.1 X-0126 Orcaマルチエージェントとの連携

Orcaの権限管理・エージェント連携パターンをAstra上で再現:
- OrcaのCoordinator Loop → Astraの階層的スウォーム
- Orcaの権限4モード → AstraのMCP権限制御
- 既存のOrca研究結果をAstraのメモリシステムに取り込み

### 9.2 X-0128 デザインリソースとの連携

X-0128で作成したDESIGN.md・UI SPECをVercel Skillsのルールと統合:
- DESIGN.mdのブランドガイド → Vercel Skills web-design-guidelinesのオージャストカスタムルール
- event-booth-ui-spec.md → Autoresearchの評価基準として使用
- component-demo.html → Playwright MCPのテストターゲット

### 9.3 X-0129 長文クエリコンテンツとの連携

X-0129のコンテンツ戦略をAutoresearchで継続的最適化:
- Best X for YページのCTR改善ループ
- 比較ページの構造最適化
- 価格ガイドのAI Overview引用率向上

---

## 10. 次のステップ

1. **環境セットアップ:**
   - Open Astraのインストールと動作確認
   - Vercel Agent Skillsの追加
   - Playwright MCPのセットアップ

2. **パイロット:**
   - orgiast.jp展示会ブースサイトでVercel Skills監査を実行
   - P0項目の修正をAutoresearchループで実施
   - Playwright MCPでE2Eテスト自動化

3. **拡張:**
   - Blender + MCPでブース3D自動生成パイプライン
   - Superpowers MCPで開発ワークフロー統一
   - Astra Runtimeで全エージェント統合
