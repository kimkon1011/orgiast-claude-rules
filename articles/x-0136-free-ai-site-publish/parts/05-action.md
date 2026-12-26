# 今すぐ始める3ステップ

## Step 1: AIでサイトを生成する

お好みの生成AI（Claude、ChatGPT、Geminiなど）に、以下のようなプロンプトを入力する。

```markdown
# プロンプト例：ブースデザインサンプルページ
あなたは展示会ブースのデザイナーです。
3m×3mのブースデザインサンプルページを1枚のHTMLファイルとして作成してください。

要件：
- モダンでクリーンなデザイン
- ヘッダーに「BOOTH DESIGN SAMPLE」のロゴ
- メインセクションにブースの3Dイメージ（ダミー画像でOK）
- 特徴を3つのカードで表示（素材・照明・レイアウト）
- フッターに「Sample by Orgiast」
- すべて1ファイルにインラインCSSで収める
- 日本語対応

出力は完全な1つのHTMLファイルとしてください。
```

**ポイント**: AIに「1ファイルのHTMLとして出力」「すべてインラインCSS」と指示すると、1つのファイルにまとまった状態で生成されるので、アップロードが最も簡単になる。

## Step 2: ClickForMoreにアップロードする

1. **ブラウザで [https://clickformore.info](https://clickformore.info) にアクセス**
2. **アカウント登録**（メールアドレスとパスワードのみ。無料）
3. **「Upload」または「Create Site」をクリック**
4. **HTMLファイルをドラッグ＆ドロップ**（またはZIPファイル）
5. **「Publish」をクリック**

以上で完了。生成されたURL（例: `https://boothsample.clickformore.info`）がライブで公開される。

### 複数ファイルがある場合のZIP作成

HTML＋CSS＋画像など複数ファイルになる場合は、以下の手順でZIPにまとめる。

```bash
# 例：サイト用フォルダを作成してZIPに
mkdir my-site/
mv index.html styles.css images/ my-site/
cd my-site/
# ZIP作成（index.htmlが最上位にあることを確認）
zip -r ../my-site.zip ./*
# → my-site.zip をClickForMoreにアップロード
```

## Step 3: URLを共有する

生成されたURLを、クライアントやチームに共有する。**メールにもチャットにもそのまま貼れる**。相手はクリックするだけでページを開ける。

```markdown
---
件名: ブースデザインサンプルのご提案

株式会社オージャストでございます。

このたびはお問い合わせいただきありがとうございます。
3m×3mブースのデザインサンプルを3案ご用意しました。

▼ 案A（モダン）
https://booth-a.clickformore.info

▼ 案B（ナチュラル）
https://booth-b.clickformore.info

▼ 案C（ハイテク）
https://booth-c.clickformore.info

ご不明な点がございましたら、お気軽にご連絡ください。
```

## 応用：社内ワークフローに組み込む

毎回同じ手順を踏むなら、スクリプト化してワンクリックで公開できるようにするのも手だ。

```bash
# 公開スクリプト例（macOS/Linux）
#!/bin/bash
# publish-site.sh — AI生成サイトをClickForMoreに公開

echo "=== サイトをZIPにまとめています ==="
zip -r /tmp/site.zip ./*

echo "=== ブラウザでClickForMoreを開きます ==="
open "https://clickformore.info"

echo "公開が完了したらURLをコピーしてください。"
```

## 制約と対策

| 制約 | 対策 |
|------|------|
| 無料プランは1サイトのみ | 古いサンプルを削除して新しいものをアップロード。有料プランなら5サイト以上可能 |
| ファイル上限25MB | 画像は圧縮する。動画は外部埋め込み（YouTube等）にしてHTMLを軽量化 |
| 静的サイトのみ | DBやサーバーサイド処理が必要な場合は別サービス（Vercel、Netlify、Cloudflare Pages）を検討 |
| ClickForMoreブランディング表示 | クライアントに見せるサンプルとしては問題にならないケースが多い。気になる場合は有料プラン |

## まとめ

- **AIで生成した静的サイトは3クリックで無料公開できる**
- **ドメイン・サーバー・FTP・SSL——全て不要**
- **クライアントへの提案スピードが数百倍になる**
- **サンプル・プロトタイプ・社内確認には無料プランで十分**
- **ZIPのトップレベルにindex.htmlを置くことだけが唯一の注意点**

まずは1つのHTMLファイルを生成し、ClickForMoreにアップロードして、URLを誰かに送ってみよう。**「作ったらすぐ見せられる」という体験が、次のアクションを変える。**

---

*この記事で紹介したClickForMore（https://clickformore.info）は、静的サイト無料ホスティングサービスです。2026年12月時点の情報に基づきます。*