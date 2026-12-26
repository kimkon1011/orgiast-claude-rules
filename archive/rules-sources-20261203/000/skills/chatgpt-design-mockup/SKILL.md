---
name: chatgpt-design-mockup
description: 「ChatGPTでデザインさせて」「ChatGPTでモックアップ作って」「ChatGPTに画像デザインを作らせて」と言われたら必ずこのスキルを使う。ChatGPT の Web アプリ(chatgpt.com)が実際にやっている「画面のスクショを見せて→フルページのモックアップ画像を生成→フィードバックで反復」を OpenAI API で再現する手順。Codex CLI(ChatGPT アカウント認証のコード生成 CLI)で代用しない。
---

# ChatGPTに実際にデザインモックアップを作らせる

## 罠（これで失敗する）

- **Codex CLI で代用しない**。Codex は `Logged in using ChatGPT` と出るが、これはコード生成専用の認証であり画像は生成できない。CSSを書き直しても「ChatGPTで作った」にはならない。（[[feedback_codex_chatgpt_login_not_image_api]]）
- **`POST /v1/images/generations`（`gpt-image-1`）だけでも足りない**。テキストプロンプトだけだと抽象的なアート画像にしかならず、chatgpt.com で出てくるような「ヘッダー・カード・表・フォームまで描き込まれたフルページのUIモックアップ画像」にはならない。
- chatgpt.com の Web UI 自体も、任意の URL を裏でブラウズして実ページを見ているわけではない（"このURL先の実ページをこちらで確認できない" と返ってくる）。**実際にやっているのは「渡されたスクリーンショット画像 + テキスト指示」を元にモックアップ画像を生成し、会話の続きで反復修正すること**。

## 正しい手順（Responses API + image_generation tool + マルチターン）

1. 対象ページの現状スクリーンショットを Playwright で取得する（`page.screenshot({fullPage:true})`）
2. `POST https://api.openai.com/v1/responses` を **画像入力付きマルチモーダル** + `tools: [{"type": "image_generation"}]` で呼ぶ：
   ```js
   const res = await fetch("https://api.openai.com/v1/responses", {
     method: "POST",
[REDACTED]
     body: JSON.stringify({
       model: "gpt-4.1", // or gpt-4o / gpt-5
       input: [{
         role: "user",
         content: [
           { type: "input_text", text: "<日本語の詳細なデザイン依頼。含めるセクション・トーン・対象読者を具体的に>" },
           { type: "input_image", image_url: `data:image/png;base64,${screenshotBase64}` },
         ],
       }],
       tools: [{ type: "image_generation" }],
     }),
   });
   const json = await res.json();
   const call = json.output.find(o => o.type === "image_generation_call");
   const pngBase64 = call.result; // base64 PNG
   ```
3. **反復**: 前ターンの `response.id` を次リクエストの `previous_response_id` に渡し、`input` にはテキストの改善指示だけ送る（画像は前ターンの記憶を使うので再送不要）。chatgpt.com で「もっと〜にして」と言うのと同じ体験になる。
4. 気に入ったモックアップが出るまで 1〜3 を繰り返す（目安2〜3ターン。ユーザー自身が chatgpt.com でやると1〜2回のダメ出しで収束することが多い）。
5. **最終モックアップ画像はそのまま本番コードにはならない**。画像1枚なのでレスポンシブでもアクセシブルでもない。Claude 自身が画像を見て（vision）実際の Next.js/React/Tailwind コンポーネントに書き起こす。Codex CLI には画像を渡せない（テキストのみの CLI）ため、このコーディング工程は Claude が直接行うか、モックアップの構造をテキストで詳細に書き出してから Codex に渡す。
6. **書き起こす際にハルシネーション厳禁**（[[feedback_no_hallucination_business_data]]）: モックアップ画像内の数値（顧客満足度%、導入社数、料金プラン額など）はAIが会話の勢いで生成した**架空の数字**であり、実データではない。実装時は「お問い合わせで見積り」「実績は確認済みの実データのみ」に置き換え、画像のレイアウト・トーン・情報設計だけを参考にする。数字を含むセクションをそのまま実装する前に、実在するデータかどうかを必ず確認する。

## 複数枚の画像が必要な時は「1枚のコンタクトシート→切り出し」で作る（重要）

LPの複数箇所（ヒーロー、サービスカード3〜4枚など）に画像が必要な場合、**1枚ずつ個別に`images.generations`を呼ぶと毎回トンマナ（照明・色味・雰囲気）がバラバラになり、画像同士が「同じブランドの写真」に見えない**（2026-08-06、`visionwatch-lp`で発生し「クオリティが落ちている」と指摘された）。

正しいやり方:
1. 必要な画像すべてを**1回のプロンプトで「グリッド分割されたコンタクトシート/モードボード」として1枚生成**する（例:「3列×2行、各パネルの間に細い白いガター、全パネルで同じ色味・照明を厳密に統一」と明記し、各パネルの内容をパネル番号ごとに具体的に指定する）
2. 生成された1枚を`sharp`（`npm`パッケージ、他プロジェクトに既に入っていることが多い）でパネルごとにcrop
3. 必要なら`sharp`の`composite()`で複数パネルを合成（例: 建物入口パネル+サイネージ close-upパネルを横に並べて1つのヒーロー画像にする）

これにより全画像が同一生成・同一指示から来るため統一感が出る。個別に生成し直すのは「もう少し変えたい1箇所だけ」のときに限る。

## 生成画像は「表示枠のアスペクト比」に合わせて作る（切れる事故の防止）

`object-cover` は枠に合わせて**はみ出した分を問答無用で切り落とす**。生成画像の比と表示枠の比がズレていると、一番見せたい被写体が枠外に消える（2026-08-06、2:1の合成ヒーローを約1.15:1の枠に入れてサイネージが42%切れた）。

- 実装前に「枠の実寸比」を計算する（例: `max-w-7xl`(1280) − `px-10`(80) = 1200、`gap-10`(40) を引いて `.95fr` 側 = 約551px、高さ480px → 約1.15:1）
- `gpt-image-1` の size は `1024x1024`(1:1) / `1536x1024`(1.5:1) / `1024x1536`(0.67:1) の3択。**枠比に一番近いものを選び、枠側も `aspect-square` 等で比を合わせる**
- プロンプトに「主要被写体は四辺に十分な余白を取り、フレーム内に完全に収める」と明記する
- 検証は「画像が読み込めたか」では不十分。**枠の実寸比と `naturalWidth/naturalHeight` を比較して crop 率を数値で assert する**（Playwright で `getBoundingClientRect()` と `naturalWidth` を取得）

## 実装を Codex に投げる時の注意（2026-08-06 実測）

- **ブリーフはファイルに書いて `codex exec` にはファイル名だけ渡す**。`codex exec "$(cat brief.md)"` は bash がバッククォートをコマンド置換として食い、コードブロックが空になって Codex が「値が空です」と返す
- **「コマンドを実行するな」と書くと `cat` すら拒否される**。禁止対象は `npm`/`node`/`npx`/ビルドだけだと明記する（/mnt/c 上で Linux 側から node ツールを走らせると Windows ネイティブバイナリが壊れるのが本来の理由 → [[feedback_codex_wsl_corrupts_windows_native_modules]]）
- 生成スクリプトは Codex に**書かせるだけ**にして、実行は Windows 側から自分で行えば node_modules は壊れない

## コスト目安

`gpt-image-1`を裏で使う`responses`呼び出しは画像生成込みで1回あたり数円〜数十円程度（[[feedback_cost_effectiveness_first]]参照、大量反復は避け2〜3ターンに留める）。
