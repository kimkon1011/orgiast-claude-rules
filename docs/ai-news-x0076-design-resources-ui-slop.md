# AIニュース提案 [X-0076]: AIエージェントへのデザインリソース渡しでUIスロップ防止

> **出典:** AIニュース提案 X-0076（Design Resources for AI Agents - UI Slop Prevention）  
> **補完:** X-0084（トップサイトセクションのAI再現）・X-0077（AIエージェントでサイト構築・SEO追加）・X-0098（軽量3D連携）  
> **観測日:** 2026-12-17  

---

## 概要

AIエージェントにウェブサイトを生成させる際、「UIスロップ」（味気ない・没個性的・凡庸なUI）が発生しがち。これはエージェントが見本となるデザインリソースを与えられず、平均的なパターンに収束するため。

解決策: 厳選した20のデザインリソース（UIコンポーネントライブラリ、アニメーション、デザインギャラリー、ルール監査ツール）をプロンプトの冒頭でエージェントに渡し、以下の定型文で指示する:

> **「Before building this website, research the following design resources and use them to inform your decisions.」**

---

## 1. 提供する20デザインリソース

### UIコンポーネント・デザインシステム（5）

| # | リソース | 用途 | タイプ |
|---|---------|------|-------|
| 1 | [HyperUI](https://www.hyperui.dev/) | Tailwind CSSコンポーネント（ボタン・カード・フォーム・テーブル等） | コンポーネント |
| 2 | [Magic UI](https://magicui.design/) | アニメーション付きReactコンポーネント（Framer Motionベース） | コンポーネント |
| 3 | [Uiverse](https://uiverse.io/) | コミュニティ投稿のCSS/HTMLコンポーネント（20万件以上） | コンポーネント |
| 4 | [shadcn/ui](https://ui.shadcn.com/) | カスタマイズ可能なReactコンポーネント（Radix UI + Tailwind） | デザインシステム |
| 5 | [Aceternity UI](https://ui.aceternity.com/) | モダンなエフェクト（スポットライト、ランニングライト等） | コンポーネント |

### アニメーション・ビジュアルエフェクト（3）

| # | リソース | 用途 | タイプ |
|---|---------|------|-------|
| 6 | [Framer Motion](https://www.framer.com/motion/) | Reactアニメーション（トランジション・ジェスチャー・レイアウトアニメ） | ライブラリ |
| 7 | [GSAP](https://gsap.com/) | プロダクショングレードのJSアニメーション（スクロールトリガー等） | ライブラリ |
| 8 | [Landing Love](https://www.landing.love/) | ランディングページアニメーション動画ギャラリー（実例参考） | ギャラリー |

### デザインギャラリー・レファレンス（5）

| # | リソース | 用途 | タイプ |
|---|---------|------|-------|
| 9 | [Component Gallery](https://component.gallery/) | 2600+ UIコンポーネント実例（検索・フィルタ可能） | ギャラリー |
| 10 | [Land-book](https://land-book.com/) | ランディングページデザインギャラリー | ギャラリー |
| 11 | [Site Inspire](https://www.siteinspire.com/) | ウェブデザインギャラリー（フィルター検索可能） | ギャラリー |
| 12 | [Awwwards](https://www.awwwards.com/) | 受賞サイトコレクション（トレンド把握） | ギャラリー |
| 13 | [Dribbble](https://dribbble.com/) | UIデザインショット（現行トレンド） | ギャラリー |

### 品質監査・ルール適用（3）

| # | リソース | 用途 | タイプ |
|---|---------|------|-------|
| 14 | [Impeccable](https://impeccable.ai/) | AI生成UIのcritique/polish/audit（自動監査） | 監査ツール |
| 15 | [Vercel Agent Skills](https://agent-skill.vercel.app/) | 100+ルール監査（アクセシビリティ・パフォーマンス等） | ルールセット |
| 16 | [Lighthouse](https://developer.chrome.com/docs/lighthouse/overview) | パフォーマンス・アクセシビリティ・SEO監査 | 監査ツール |

### イベント・展示会用リファレンス（4）

| # | リソース | 用途 | タイプ |
|---|---------|------|-------|
| 17 | [SceneAI](https://www.sceneai.com/) | イベント会場デザインギャラリー | ギャラリー |
| 18 | [Behance 展示会ブース](https://www.behance.net/search/projects?search=exhibition+booth+design) | 展示会ブースデザイン事例 | 事例 |
| 19 | [Pinterest 展示会デザイン](https://www.pinterest.com/search/pins/?q=exhibition+booth+design) | ブースデザインインスピレーション（写真250万+件） | インスピレーション |
| 20 | [Coolors](https://coolors.co/) | カラーパレット生成（一貫性のある配色） | ツール |

---

## 2. エージェントへの渡し方（プロンプトテンプレート）

```markdown
Before building this website, research the following design resources and use them to inform your decisions.

## Design Resources Reference

### UI Components & Design Systems
1. HyperUI (https://www.hyperui.dev/) — Tailwind CSS components: buttons, cards, forms, tables
2. Magic UI (https://magicui.design/) — Framer Motion animated React components
3. Uiverse (https://uiverse.io/) — 200K+ community CSS/HTML components
4. shadcn/ui (https://ui.shadcn.com/) — Customizable React components (Radix UI + Tailwind)
5. Aceternity UI (https://ui.aceternity.com/) — Modern effects: spotlight, running light borders

### Animations & Visual Effects
6. Framer Motion (https://www.framer.com/motion/) — React animation library
7. GSAP (https://gsap.com/) — Production-grade JS animations
8. Landing Love (https://www.landing.love/) — Landing page animation video gallery

### Design Galleries & References
9. Component Gallery (https://component.gallery/) — 2600+ UI component real examples
10. Land-book (https://land-book.com/) — Landing page design gallery
11. Site Inspire (https://www.siteinspire.com/) — Web design gallery with filters
12. Awwwards (https://www.awwwards.com/) — Award-winning site collection
13. Dribbble (https://dribbble.com/) — UI design shots

### Quality Audit & Rules
14. Impeccable (https://impeccable.ai/) — AI-generated UI critique/polish/audit
15. Vercel Agent Skills (https://agent-skill.vercel.app/) — 100+ rule audits
16. Lighthouse (https://developer.chrome.com/docs/lighthouse/overview) — Perf/accessibility/SEO audit

### Event & Exhibition References
17. SceneAI (https://www.sceneai.com/) — Event space design gallery
18. Behance Exhibition Booths (https://www.behance.net/search/projects?search=exhibition+booth+design)
19. Pinterest Exhibition Design (https://www.pinterest.com/search/pins/?q=exhibition+booth+design)
20. Coolors (https://coolors.co/) — Color palette generator

## Design Requirements
- Watch for "UI slop": generic layouts, mismatched spacing, inconsistent typography
- Reference the Component Gallery for real-world examples of each UI element
- Use HyperUI / shadcn components as building blocks (not raw divs everywhere)
- Follow Vercel Agent Skills rules for accessibility and performance
- Use the event/exhibition resources to match industry expectations
- Use Coolors for a cohesive color palette based on the brand
```

---

## 3. オージャストでの適用手順

### 3.1 ブース制作会社サイト更新ワークフロー

**対象サイト**: ブース制作会社のランディングページ・事例ギャラリー・イベント告知ページ

**手順**:

1. **リソースリストを読ませる**: 各サイト生成タスクの冒頭で上記リソースリストを渡す
2. **展示会写真の配置**: SceneAI/Behance/Pinterestで実際の展示会ブース写真を参照し、レイアウト・照明・素材感を写真に合わせる
3. **3Dブース見せ方**: Component GalleryやLand-bookのギャラリーUIを参考に、スライダー・ホバー拡大・ビフォーアフター比較UIを実装
4. **イベント事例UI**: イベント事例のカードレイアウト・タイムライン・実績表示は、Awwwards受賞サイトの事例セクションを参考に
5. **カラーパレット**: Coolorsで業界感（青・テクノロジー系 or 木目調・ナチュラル系）に合ったパレットを生成し一貫適用
6. **品質監査**: Impeccableでcritique → Vercel Agent Skillsで100+ルール監査 → Lighthouseで実測をサイクル

### 3.2 具体的な適用ケース

| ケース | 使うリソース | 期待効果 |
|-------|------------|---------|
| ブース制作TOPページ | HyperUI (hero section), Magic UI (アニメ), Coolors (配色) | 没個性的なヒーローセクションからの脱却 |
| 事例ギャラリー | Component Gallery, Land-book, Pinterest | グリッド・カードデザインの洗練 |
| 3Dブースプレビュー | Framer Motion, GSAP, Landing Love | スムーズな3Dモデル遷移・ホバーエフェクト |
| イベントカレンダー | shadcn/ui, Uiverse | 日付選択・フィルタのUX改善 |
| お問い合わせフォーム | HyperUI, Aceternity UI | スポットライト・バリデーションUIの追加 |
| 全体的な品質 | Impeccable → Vercel Agent Skills → Lighthouse | アクセシビリティ・パフォーマンスの確保 |

### 3.3 プロンプトテンプレート（日本語 オージャスト版）

```
このウェブサイトを構築する前に、以下のデザインリソースを調査し、判断に反映してください。

【UIコンポーネント】
- HyperUI (https://www.hyperui.dev/): Tailwind CSSのボタン・カード・フォーム
- Magic UI (https://magicui.design/): Framer Motionアニメーション付きコンポーネント
- Uiverse (https://uiverse.io/): コミュニティCSS/HTMLコンポーネント
- shadcn/ui (https://ui.shadcn.com/): カスタマイズ可能Reactコンポーネント
- Aceternity UI (https://ui.aceternity.com/): スポットライト・ランニングライト等エフェクト

【品質監査】
- Impeccable (https://impeccable.ai/): AI生成UIの批評・修正
- Vercel Agent Skills (https://agent-skill.vercel.app/): 100+ルール監査
- Lighthouse: パフォーマンス・アクセシビリティ

【展示会・ブース参考】
- SceneAI (https://www.sceneai.com/): イベント会場デザイン
- Pinterest 展示会デザイン: ブース写真からレイアウト参照
- Coolors (https://coolors.co/): カラーパレット生成

禁止: 没個性的なグリッド・余白の不統一・フォントサイズの不整合
```

---

## 4. 期待効果

| 指標 | 現状 | 目標 |
|------|------|------|
| サイトUIの個性・差別化 | AI平均的パターンに収束 | 展示会業界に合った独自のトーン |
| バウンス率 | — | 改善（視覚的一貫性による信頼感向上） |
| 事例ギャラリーのエンゲージメント | — | クリック率・滞在時間向上 |
| アクセシビリティ | Lighthouseスコア不明 | 90以上（Vercel Skills監査通過） |

---

## 5. 参考リンク

- [Impeccable — AI-Generated UI Critique](https://impeccable.ai/)
- [Vercel Agent Skills — 100+ Rule Audit](https://agent-skill.vercel.app/)
- [Component Gallery — 2600+ UI Components](https://component.gallery/)
- [Landing Love — Landing Page Animations](https://www.landing.love/)
- [HyperUI — Tailwind Components](https://www.hyperui.dev/)
- [Magic UI — Animated React Components](https://magicui.design/)
- [Uiverse — Community Components](https://uiverse.io/)
- [SceneAI — Event Space Gallery](https://www.sceneai.com/)

---

*作成: 2026-12-17 Auto Session | 出典: AIニュース提案 X-0076*