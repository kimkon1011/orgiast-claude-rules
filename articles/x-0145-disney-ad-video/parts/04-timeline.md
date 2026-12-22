# STEP3: 詳細タイムラインプロンプトの設定

画像アップロード後、Happy Wanのタイムラインプロンプトに以下の詳細設定をペーストする。これにより、各ショットの秒数・カメラワーク・音楽が正確に制御される。

## タイムラインプロンプト（全文コピー用）

```
0.0s-2.0s: [01_character.png] Slow zoom in on character sheet, gentle camera pan up from feet to face, warm golden glow
2.0s-4.0s: [02_booth_exterior.png] Steady wide shot of booth exterior, soft camera dolly forward, inviting atmosphere
4.0s-5.5s: [03_window.png] Medium shot of window display, slow pan right across the display, sparkle effect on glass
5.5s-7.0s: [04_props.png] Close-up push-in on desk with materials, focus rack from front to back
7.0s-8.5s: [05_mascot.png] Medium close-up of mascot cat, gentle head tilt animation, warm smile
8.5s-10.0s: [06_expressions.png] Grid scan of expression sheet, subtle character blinking, friendly vibe
10.0s-12.0s: [07_poses.png] Montage of 3 poses with smooth crossfade transitions, energetic feel
12.0s-15.0s: [08_door.png] Final wide shot of entrance, slow push through doorway, fade to warm golden light

Voiceover (single line, clean American English female voice, warm friendly tone):
"I'm just going to look."

Background music: Soft jazz piano, warm and inviting, mid-tempo, similar to "La La Land" soundtrack style

Sound effects: Gentle page turn (2.0s), soft bell chime (7.0s), door creak (12.0s), warm ambient reverb throughout
```

## プロンプトの解説

| 要素 | 目的 |
|------|------|
| ショット分割 0.0-15.0s | 各画像に割り当てる時間を正確に指定 |
| Slow zoom / pan / dolly | 静止画に動きを与え、アニメーションのように見せる |
| Voiceover 1行 | シンプルなナレーションでストーリー性を付与 |
| Soft jazz piano | 高級感と親しみやすさを両立するBGM |
| Sound effects | シーンチェンジに合った効果音で没入感を向上 |

## オーディオ設定のポイント

**ナレーションは1行だけ**に絞るのがコツ。長いナレーションは動画のテンポを損ねる。展示会ブースのプロモーションでは「I'm just going to look.（ちょっと見てみようかな）」のような気軽な誘い文句が効果的。日本語版を作る場合は「ちょっと覗いてみませんか」などに置き換える。

BGMは**インストゥルメンタル**が必須。歌詞が入ると視聴者の注意が分散する。