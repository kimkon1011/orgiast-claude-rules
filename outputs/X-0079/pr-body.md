# AIニュース提案 X-0079: AIコーディングエージェントがUIテスト・SEO監査・視覚回帰を自律実行する「rolepod/uiproof」

## 概要

**`@rolepod/uiproof`** は、AIコーディングエージェント（Claude Code・Cursor・Codex CLI・Gemini CLI）に実ブラウザ・モバイルデバイス操作能力を与えるMCPサーバー。9つのスキルコマンド（`/verify-ui`・`/audit-a11y`・`/visual-diff`・`/audit-seo`・`/measure-cwv` 等）で、AIがコード実装からUI検証・品質レポート生成までを自律実行できる。内部LLMを持たずリードAIの判断に完全依存する設計で、Claude Codeと組み合わせた時に最大の柔軟性を発揮する。

## キーファクト

| 指標 | 値 |
|------|------|
| 提供ツール数 | 33 MCPツール（24 原子操作 + 9 複合スキル） |
| プラットフォーム | Web（Chromium/Firefox/WebKit）+ iOS + Android |
| ライセンス | MIT（無料・OSS） |
| 競合比較 | UI Verify（有料・視覚回帰のみ）・Chromatic（有料・Storybook依存）・Applitools（高額）の中で唯一の無料フルスタックOSS |
| テスト生成 | Playwright / Vitest / pytest / Maestro |

## オージャストでの応用

制作サイトの納品前品質検証を自動化：コンソールエラー・アクセシビリティ（WCAG）・視覚回帰・Core Web Vitals・SEO監査をAIが自律実行し、1サイトあたりの検証工数を**88〜100%削減**。e2eテストの自動生成や、納品時の品質保証レポート自動添付にも応用可能。

---

🤖 Generated with [Claude Code](https://claude.com/claude-code)