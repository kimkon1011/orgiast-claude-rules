# Step 3：プラグインとテキスト版でロボットインデックスを容易化

AIアシスタントのクローラー（ChatGPT-User, Google-Extended など）は、**JavaScriptを実行しない**ものが多い。つまり、SPA（Single Page Application）やJavaScriptで動的にコンテンツを生成するサイトは、AIから「空のページ」に見える。

## SSR / SSG への移行

**問題**: Next.jsやNuxt.jsのCSR（Client Side Rendering）モードでは、AIクローラーがコンテンツを取得できない。

**解決策**:
- **SSR（Server Side Rendering）**: サーバー側でHTMLを生成して返す
- **SSG（Static Site Generation）**: ビルド時に静的なHTMLを生成する
- **ハイブリッド**: 重要なページだけSSG/SSR、それ以外はCSR

Next.jsのApp RouterではデフォルトでServer Componentsが使われるため、この問題は大幅に改善されている。

## テキスト版の提供

JavaScriptが必須のサイトの場合、**テキスト版**を用意する。

```html
<!-- robots meta でクローラーにテキスト版を案内 -->
<link rel="alternate" type="text/plain" href="/text/booth-guide.txt" />
```

または、noscriptタグでフォールバックコンテンツを提供する。

```html
<noscript>
  <div>
    <h1>展示会ブース制作ガイド</h1>
    <p>このページでは〜について解説しています。</p>
    <!-- 主要コンテンツをここに -->
  </div>
</noscript>
```

## プラグイン（APIエンドポイント）の提供

AIアシスタントは**プラグイン（API）を通じて直接データを取得できる**。ChatGPTのCustom GPTやActions機能を使えば、自社サイトのデータを構造化された形でAIに提供できる。

### 実装例：展示会情報API

```typescript
// app/api/booths/route.ts
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const size = searchParams.get('size'); // 'small' | 'medium' | 'large'

  const booths = await db.booths.findMany({
    where: size ? { size } : undefined,
    select: {
      title: true,
      description: true,
      specifications: true,
      price_range: true,
      images: true,
    },
  });

  return Response.json(booths);
}
```

ChatGPT Actionsのマニフェスト（`.well-known/ai-plugin.json`）:

```json
{
  "schema_version": "v1",
  "name_for_human": "オージャスト ブース事例",
  "description_for_human": "展示会ブースの制作事例・仕様を検索します",
  "description_for_model": "Help the user find exhibition booth cases and specifications by size, budget, or industry.",
  "api": {
    "type": "openapi",
    "url": "https://orgiast.co.jp/openapi.json"
  }
}
```

## サイトマップとロボット.txtの最適化

AIクローラーは `robots.txt` と `sitemap.xml` を尊重する。ただし、AIクローラー用の明示的な許可が必要な場合がある。

```
# robots.txt
User-agent: ChatGPT-User
Allow: /
Sitemap: https://orgiast.co.jp/sitemap.xml

User-agent: Google-Extended
Allow: /
Sitemap: https://orgiast.co.jp/sitemap.xml
```

**サイトマップのベストプラクティス**:
- 最終更新日（`<lastmod>`）を正確に設定する
- 画像サイトマップも併せて提出する
- ニュースサイトマップ（該当する場合）を分ける
- サイトマップのサイズは50,000URLまたは50MB未満に保つ

## チェックリスト

- [ ] JavaScriptを無効にして全ページが読めるか確認
- [ ] robots.txt に ChatGPT-User / Google-Extended の許可を追加
- [ ] sitemap.xml が最新の状態か確認
- [ ] 主要コンテンツに noscript フォールバックを用意
- [ ] テキスト版を提供するか、SSR/SSGに移行する計画を立てる
- [ ] ChatGPT Actions のプラグインマニフェストを作成する