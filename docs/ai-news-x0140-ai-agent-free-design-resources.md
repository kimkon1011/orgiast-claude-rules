# X-0140: AIエージェントに無料デザインリソースを渡してUI最適化 — 20のスキルとライブラリでAI生成UIの「スロップ」を排除する

**AIニュース提案 X-0140**: AIエージェント（Claude Code、Codex CLI、Cursor、GitHub Copilotなど）にUIを生成させる際、**無料のデザインリソース（スキル・コンポーネントライブラリ・デザインシステム）を事前に渡す**だけで、出力品質が劇的に向上する。本稿ではPasquale Pillitteri氏の「Claude Code UI/UX Design Skills 20 Best Tools（Dec 2026）」を中心に、Impeccable、Vercel Agent Skills、HyperUI、Magic UI、UI Layoutsなどを含む20のリソースを整理し、「Before building this website, research the following design resources and use them to inform your decisions.」というシンプルな指示でAI生成UIをプロフェッショナル品質に引き上げる方法を解説する。

観測日: 2026-12-13
出典: Pasquale Pillitteri "Claude Code UI/UX Design Skills 20 Best Tools (Dec 2026)", UI Finds, HyperUI, Magic UI, UI Layouts 各公式サイト

---

## 1. 概要

2026年、AIエージェントによるUI生成は「とりあえず動くものを作る」段階から「プロフェッショナル品質のUIを再現性高く作る」段階へ移行した。その鍵となるのが**無料のデザインリソースをAIエージェントに事前に渡す**手法である。

AIエージェントはデフォルトでは「平均的なWebサイト」のパターンで出力する。これが「AIスロップ」（AI生成にありがちな安っぽいUI）の原因である。しかし、適切なデザインリソース（スキル、コンポーネントライブラリ、デザインガイドライン）を事前に与えることで、AIの「参照分布」をシフトさせ、洗練されたUIを生成させられる。

```prompt
Before building this website, research the following design resources and use them to inform your decisions.

[ここにリソース一覧を記載]
```

この1行をAIエージェントへの指示の先頭に追加するだけで、出力品質が変わる。

---

## 2. 20の無料デザインリソース

### カテゴリA: AIエージェントスキル（インストール型）

AIコーディングエージェントにデザイン判断基準を与えるスキル。`npx skills` または `claude skills add` でインストールする。

| # | 名称 | 星数 | スタイル | 一言 |
|---|------|------|---------|------|
| 1 | **Anthropic Frontend Design**（公式） | 158.5k | 洗練されたミニマリズム | AI特有の安っぽい紫色グラデーションやフォントを禁止。初心者の「最初の1本」に推奨 |
| 2 | **UI/UX Pro Max** v2.15 | 161.0k | アダプティブ（プロジェクトに応じて選択） | 80のUIスタイル、194のカラーパレット、194の業種別推論ルール。マルチプラットフォーム向け |
| 3 | **Taste Skill**（Leonxlnx） | 127.0k | 企業サイト＋ブラウザ最終検査 | 4画面幅で100+チェックを通過するまでビルド完了とみなさない `gate.mjs` 機構 |
| 4 | **Impeccable**（Paul Bakaus） | 123.9k | アンチスロップデザイン言語 | 24のコマンド（`polish`, `audit`, `distill` 等）と7つの参照ファイル。**最も推奨** |
| 5 | **Hallmark**（Nutlope / Together AI） | 68.5k | 50テーマ、3段階制御 | Floor（配送阻止）、Reflex（デフォルト制御）、Finish（研磨）の3層。「AI生成に見えない」を徹底 |
| 6 | **Vercel Agent Skills**（Vercel Labs） | 35.7k | 技術品質（アクセシビリティ・パフォーマンス） | Reactベストプラクティス、WCAG、コンポジションパターンなど100+ルールで監査 |
| 7 | **Scroll-Craft**（Nate Herk） | 5.8k | プレミアムスクロール駆動 | 8種類の排他的ページ文法、指紋ゲートで多様性を強制、ヘッドレスブラウザで全スクロール位置を検査 |
| 8 | **Scroll-World**（oso95） | 11.7k | 没入型スクロール3Dカメラ | シーンを連続移動するカメラフライトを生成。動画生成（6シーン1080pで約27ドル） |
| 9 | **Interface Design**（Dammyjay93） | 6.1k | セッション間の一貫性 | デザイン決定を `.interface-design/system.md` に保存し、ボタン・スペーシング・色を長期維持 |
| 10 | **Frontend Design Pro Demo** | 288 | 11の美的スタイル | スイスミニマリズムからサイバーパンクまで11の全く異なるデザイン美学をデモ |
| 11 | **Designer Skills**（Owl-Listener） | 3.6k | プロセス指向（8プラグイン・63スキル） | リサーチからデベロッパーハンドオフまで全設計サイクルをカバー |
| 12 | **Awesome Claude Design**（Rohit Ghumare） | 1.3k | 9の美学ファミリー、ブランド駆動 | 28+のプロダクション準備済み `DESIGN.md` ファイルを提供 |
| 13 | **Bencium UX Designer** | 509 | 二重人格（革新的または統制的） | 28k字以上のUX参考資料＋WCAG文書。大胆な創造性か一貫性かを選択可能 |
| 14 | **Refactoring UI**（LovroPodobnik） | 64 | ビジュアル監査 | 階層・スペーシング・シャドウ・色をRefactoring UIシステムで監査。「UIのバランスがおかしい」で起動 |
| 15 | **UX Heuristics**（wondelai） | 3.2k |  Nielsenの10ヒューリスティクス自動化 | ニールセンとスティーブ・クルークの原則を適用し、重大度スコアを算出 |
| 16 | **Hooked UX**（wondelai） | 3.2k | Hookモデルによるリテンション | Nir EyalのHook Modelを適用し、トリガー・アクション・可変報酬・投資を分析 |
| 17 | **iOS HIG Design**（rshankras） | 909 | Apple HIG準拠 | Safe Area、Dynamic Island、Tab Bar、Dynamic Type、VoiceOverに対応 |

### カテゴリB: 公式Anthropicスキル

| # | 名称 | 説明 |
|---|------|------|
| 18 | **Theme Factory** | 10のキュレーション済みテーマ（CSS変数＋アクセシビリティ確認済みカラー） |
| 19 | **Brand Guidelines** | ブランドカラー・フォント・スペーシング・トーンを一貫適用 |
| 20 | **Skill Creator** | プロジェクト固有のカスタムデザインスキルを構築するメタスキル |

### カテゴリC: フリーコンポーネントライブラリ（スキル不要で直接利用）

スキルとしてインストールしなくても、AIエージェントにURLを渡すだけで参照可能。

| # | 名称 | 特徴 | AI連携 |
|---|------|------|--------|
| 21 | **HyperUI** | 無料・Tailwind CSS v4コンポーネント。WCAG 2.1 AA準拠、ダークモード・RTL対応 | `llms.txt` + MCPサーバー完備。1行プロンプトでAIがコンポーネントを利用可能 |
| 22 | **Magic UI** | React + Tailwind + Motionのアニメーションコンポーネント。マーキー・テキストエフェクト・ベントーグリッド | MCPサーバーで検索・インストール |
| 23 | **UI Layouts** | 100+のReact/Next.jsコンポーネント（Framer Motion + GSAP）。R3F Blob、Image Ripple、アニメーションナビ | コピペで即利用可能 |
| 24 | **Aceternity UI** | ヒーローセクション・視覚的エフェクトに特化したReactコンポーネント | コピペ利用 |
| 25 | **shadcn/ui** | プロダクションアプリの基盤となるReact + Tailwindコンポーネント。デファクトスタンダード | `npx shadcn@latest add` でインストール |
| 26 | **Emil Kowalski Design** | アニメーション・ページトランジション・マイクロインタラクション。63.7k stars | 4つのサブスキルに分割 |

### カテゴリD: 補助ツール

| # | 名称 | 説明 |
|---|------|------|
| 27 | **Playwright CLI** | AIエージェントにブラウザ操作能力を付与。ページリサイズ・スクリーンショット・コンソールエラー読み取り |
| 28 | **awesome-design-md**（137.3k stars） | 有名サイトから抽出した134のDESIGN.mdファイル。`npx getdesign add <name>` でインストール |
| 29 | **AccessLint** | WCAG 2.2準拠の5つのアクセシビリティスキル（スキャン・回帰比較・修正・適合監査・手動チェック） |
| 30 | **shadcn/lint** | Tailwindデザインシステムのエージェントファーストなリントルール |

---

## 3. 使い方: 3つの方法

### 方法1: スキルをインストールして使う（最も強力）

```bash
# Impeccableのインストール
npx skills add paul-bakaus/skills --skill impeccable

# Vercel Web Design Guidelines
npx skills add vercel-labs/agent-skills --skill web-design-guidelines

# 使用時: Claude Code内で /impeccable polish と入力
```

### 方法2: プロンプトでリソースを参照させる（手軽）

AIエージェントへの指示の先頭に以下のブロックを追加する：

```markdown
Before building this website, research the following design resources and use them to inform your decisions:

- **Impeccable** (https://github.com/paul-bakaus/skills) — Anti-slop design language with 24 commands
- **Vercel Agent Skills** (https://github.com/vercel-labs/agent-skills) — Web design guidelines, React best practices
- **HyperUI** (https://hyperui.dev) — Free Tailwind CSS v4 components, WCAG 2.1 AA, MCP server available
- **Magic UI** (https://magicui.design) — Animated React + Tailwind components
- **UI Layouts** (https://ui-layouts.com) — 100+ free React/Next.js components
- **shadcn/ui** (https://ui.shadcn.com) — Production-grade React component library
```

### 方法3: DESIGN.md を参照させる（ブランド一貫性）

`awesome-design-md` から取得した `DESIGN.md` をプロジェクトルートに配置し、AIエージェントに読み込ませる：

```markdown
Refer to DESIGN.md in the project root for visual direction, color palette, typography, and spacing tokens.
```

---

## 4. 組み合わせのベストプラクティス

Pasquale Pillitteri氏の実機テスト（2026年12月8日、Claude Sonnet 5.5 + Claude Code 2.1.339）および業界の知見から、以下の組み合わせが推奨される：

| 目的 | 推奨組み合わせ | 理由 |
|------|--------------|------|
| 汎用Webサイト | Impeccable + Vercel Agent Skills | Impeccableがビジュアル品質、Vercelが技術品質を担当 |
| ランディングページ | Taste Skill + HyperUI | Taste Skillのゲート検査＋HyperUIのアクセシブルなコンポーネント |
| ダッシュボード/管理画面 | UI/UX Pro Max + shadcn/ui | Pro Maxの業種別ルール＋shadcnのプロダクション品質 |
| ブランド厳守のサイト | Brand Guidelines + Awesome Claude Design | ブランドトークンの一貫適用＋実ブランド由来のDESIGN.md |
| アニメーション重視 | Magic UI + Emil Kowalski Design | アニメーションコンポーネント＋マイクロインタラクション |
| スクロールストーリー | Scroll-Craft + Playwright CLI | スクロール駆動＋ブラウザ実機検証 |

**禁止**: 2つのビジュアルスキルを同時に有効にしない（スタイル競合を起こす）。

---

## 5. オージャストへの適用

### 5.1 自社サイト（orgiast.jp）のAI生成時

現在、オージャストでは自社サイトの一部ページをAIエージェントで生成・改善している。この際、以下のリソースを渡すことで、イベント業界向けのプロフェッショナルなUIを再現性高く適用できる。

**適用手順**:

1. **Impeccable をインストール**（全セッションのデフォルトスキルとして）
2. **Vercel Web Design Guidelines を併用**（アクセシビリティとパフォーマンスの技術基準を担保）
3. **プロンプト先頭にリソースリストを固定配置**（毎回同じリソースを参照させる）
4. **DESIGN.md を作成**（自社ブランドカラー・フォント・スペーシングを定義したファイルをプロジェクトルートに配置）
5. **Playwright CLI で実機検証**（生成後にブラウザで表示確認）

### 5.2 展示会ブース紹介ページのAI生成時

展示会ブース紹介ページ（rebooth.co.jp など）では、以下の点が特に重要：

- **信頼感のあるUI**: ブース紹介は企業の顔となるため、Impeccableの `polish` コマンドで最終研磨
- **写真・実績の見せ方**: HyperUIのカードコンポーネント＋Magic UIのアニメーションで、施工事例を魅力的に表示
- **問い合わせ導線**: shadcn/uiのフォームコンポーネントで、コンバージョン率の高い問い合わせフォームを生成

### 5.3 適用による期待効果

| 指標 | 現状 | 期待値 | 手段 |
|------|------|--------|------|
| AI生成UIの手直し回数 | 3〜5回 | 0〜1回 | Impeccable + DESIGN.md で初回品質向上 |
| ブランド一貫性 | 都度調整 | 自動適用 | Brand Guidelines + Awesome Claude Design |
| アクセシビリティ対応 | 後付け | 生成時から対応 | Vercel Web Design Guidelines + HyperUI |
| ページ読み込み速度 | 未測定 | 最適化済み | Vercel React Best Practices |
| デザインの多様性 | 単調になりがち | テーマ切替可能 | Hallmark（50テーマ） |

### 5.4 既存の知見との関係

| 観点 | X-0140（本稿） | 既存関連文書 |
|------|--------------|-------------|
| アプローチ | **外部リソースをAIに渡す**ことで品質向上 | X-0148: 司令塔委譲（リソース配分の最適化） |
| ツール種別 | スキル＋コンポーネントライブラリ＋ガイドライン | X-0150: 未使用プラグインの整理（スキルの取捨選択） |
| 補完関係 | リソースを渡す「何を」の側面 | X-0149: 共通指示の削り（「どう指示するか」の側面） |
| コスト影響 | スキルは常時約400トークン/個 | X-0150実測: 主要スキル約1万トークン/回 |

---

## 6. 注意点

1. **スキルの常時ロードコスト**: 各スキルは常時約400トークンを消費する（X-0150実測）。使用しないスキルは `claude plugin disable` で無効化すること。
2. **ビジュアルスキルの競合**: 2つ以上のビジュアルスキルを同時に有効にすると、互いのスタイル指示が競合し、出力が不安定になる。必ず1つだけ有効にする。
3. **コンポーネントライブラリのバージョン**: HyperUIはTailwind v4、shadcn/uiはTailwind v3/v4の両対応。混在時にTailwindバージョンの衝突に注意。
4. **アクセシビリティはスキルだけでは不十分**: Vercel Web Design GuidelinesやAccessLintで監査はできるが、最終的な確認は人間の目で行うこと。
5. **DESIGN.mdのメンテナンス**: ブランド変更時にはDESIGN.mdも更新する。古いDESIGN.mdを参照し続けると、ブランドから乖離したUIが生成される。

---

## 7. 結論

AIエージェントに無料のデザインリソースを渡すだけで、UI生成品質は劇的に向上する。鍵は以下の3点：

1. **Impeccable** を基本スキルとしてインストールし、AIの「スロップ」を根本から排除する
2. **Vercel Agent Skills** で技術品質（アクセシビリティ・パフォーマンス）を担保する
3. **HyperUI / Magic UI / shadcn/ui** などのコンポーネントライブラリをプロンプトで参照させ、プロダクション品質のUI部品をAIに使わせる

「Before building this website, research the following design resources and use them to inform your decisions.」—— この1行を加えるだけで、AI生成UIの品質は変わる。

### 推奨アクション（優先度順）

1. **今週中**: Impeccable を全開発環境にインストールし、既存のAI生成ページで `npx impeccable detect <url>` を実行して現状のスロップ度合いを測定
2. **今週中**: 自社ブランドの DESIGN.md を作成（カラー・フォント・スペーシング・トーンを定義）
3. **2週間以内**: Vercel Agent Skills を導入し、全AI生成ページのアクセシビリティ監査を自動化
4. **継続的**: 新しいAI生成プロジェクトのプロンプト先頭に「Before building this website, research the following design resources...」ブロックを固定配置

---

## 関連資産

| 資産 | 関係 |
|------|------|
| `docs/ai-news-x0148-agent-delegation-prefix-cache.md` | 司令塔委譲（リソース配分の設計） |
| `docs/ai-news-x0150-unused-plugins-audit.md` | 未使用プラグインの整理（スキルの取捨選択） |
| `docs/ai-news-x0149-common-instruction-trimming.md` | 共通指示の削りと委譲の線引き |
| `docs/ai-news-x0139-append-only-prefix-cache.md` | 追記専用プレフィックス（リソースリストの固定配置に応用） |

## 残TODO

- [ ] Impeccable を011環境にインストールし、既存のAI生成ページでスロップ検出を実行
- [ ] 自社ブランドの DESIGN.md を作成し、auto-session-repo に配置
- [ ] 展示会ブース紹介ページ（rebooth.co.jp）を Impeccable + Vercel Agent Skills で再生成し、品質比較

## 出典

| 内容 | 出典 |
|------|------|
| Claude Code UI/UX Design Skills 20 Best Tools (Dec 2026) | Pasquale Pillitteri（https://pasqualepillitteri.it/en/news/576/claude-code-skills-design-uiux-guide） |
| Impeccable - The Anti-Slop Design Language | Paul Bakaus（GitHub） |
| Vercel Agent Skills | Vercel Labs（GitHub） |
| HyperUI - Free Tailwind CSS Components | hyperui.dev |
| Magic UI - Animated React Components | magicui.design |
| UI Layouts - Free React/Next.js Components | ui-layouts.com |
| UI Finds - Curated UI Resource Directory | uifinds.com |