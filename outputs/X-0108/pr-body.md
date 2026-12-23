## AIニュース提案 X-0108: Modern Web Guidance でネイティブUI

Google Chrome チームが公開する **Modern Web Guidance** スキルをプロジェクトに導入し、
`<dialog>` / `<popover>` などネイティブWebプラットフォームAPIへの移行を推進する提案。

### 主な内容

1. **Modern Web Guidance のインストール** — `npx skills add GoogleChrome/modern-web-guidance`
2. **使い方** — `search → retrieve → implement` の3ステップ
3. **オージャスト適用対象** — `apps/expo-apply/index.html` の div ベースモーダルを `<dialog>` に置き換え
4. **実績数値** — 28,836スター / 12,467スター（ソース）/ 週1,420増 / ベストプラクティス準拠 +37pt

### このPRで行ったこと

- `npx skills add GoogleChrome/modern-web-guidance` でスキルをインストール
- 検索・取得を実測: `search "animate dialog modal backdrop"` → 10件ヒット → `retrieve "dialog,animate-to-from-top-layer,declarative-dialog-popover-control"`
- 提案書 `docs/ai-news-x0108-modern-web-guidance.md` を作成
- 出力一式を `outputs/X-0108/` に配置

### 次のアクション

- [ ] 提案内容の確認（kim / nishi）
- [ ] `expo-apply/index.html` のモーダルを `<dialog>` に書き換え（実装フェーズ）
- [ ] 書き換え後、実ブラウザ表示で見た目確認
- [ ] 残りのアプリにも順次適用

🤖 Generated with [Claude Code](https://claude.com/claude-code)
