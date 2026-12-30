# STEP1: Midjourneyで8枚の統一スタイル画像を生成

最初に、動画の素材となる8枚の画像をMidjourneyで生成する。**統一感が命**なので、全プロンプトの末尾に以下のスタイル指定を必ず付ける。

## 統一スタイル指定（全プロンプト共通末尾）

```
Mid-century hand-painted 2D animation style, gouache and clean ink outlines, warm color palette, soft lighting, storybook illustration --ar 9:16 --v 6.1
```

`--ar 9:16` でスマートフォン/縦型動画に最適なアスペクト比を指定している。

## 8枚の画像プロンプト

### 1. キャラクターシート（Character Sheet）
```
A friendly exhibition booth staff character design sheet, full-body front view, smiling, wearing a neat navy blue uniform with company logo, holding a tablet, clean character design, simple background --ar 9:16
```
**ブランド名チェック**: ロゴのスペルが「オージャスト / ORGIAST」になっていることを後で確認する。

### 2. 店構え（Booth Exterior）
```
A beautifully designed exhibition booth exterior, modern and inviting, warm glowing lights, clean white walls with wooden accents, visitors walking past, open entrance visible --ar 9:16
```

### 3. 窓（Window Display）
```
A large arched window display inside an exhibition booth, showcasing miniature booth models and design samples, soft spotlight lighting, decorative elements, inviting atmosphere --ar 9:16
```

### 4. 小道具（Props Close-up）
```
Close-up of design tools and materials: fabric swatches, color palette, miniature booth models, sketch papers, neatly arranged on a wooden desk, warm afternoon light --ar 9:16
```

### 5. 動物（Mascot Animal）
```
A cute mascot cat wearing a tiny exhibition staff badge, sitting beside a booth model, curious expression, big bright eyes, whimsical storybook illustration style --ar 9:16
```

### 6. 表情（Expression Sheet）
```
A series of 4 expressive faces of the booth staff character: happy greeting, thoughtful listening, excited presenting, satisfied nodding, arranged in a grid, clean line art --ar 9:16
```

### 7. ポーズ（Pose Sheet）
```
A series of 3 poses of the booth staff character: waving hello, handing out brochures, pointing at a booth display, dynamic yet friendly poses, simple background --ar 9:16
```

### 8. ドア（Door / Entrance）
```
An elegant exhibition hall entrance, double doors slightly open, warm golden light spilling out, inviting visitors in, decorative signage with event name, magical atmosphere --ar 9:16
```

## 生成後の確認ポイント

1. **ブランド名のスペル確認**: 生成された画像内の文字が正しいか必ず確認する。誤字がある場合はプロンプトでスペルを指定して再生成（例: `text "ORGIAST" written correctly` を追加）
2. **スタイルの統一感**: 8枚すべてが同じ画風になっているか確認。ばらつきがあれば共通スタイル指定を調整
3. **9:16比率の確認**: 後でHappy Wanにアップロードする際にアスペクト比が統一されていること
4. **画像のダウンロード**: 全8枚をローカルに保存し、ファイル名を `01_character.png` 〜 `08_door.png` のように整理しておく