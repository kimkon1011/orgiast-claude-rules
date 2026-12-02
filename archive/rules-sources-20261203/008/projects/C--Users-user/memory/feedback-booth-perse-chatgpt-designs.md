---
name: feedback-booth-perse-chatgpt-designs
description: ブースのパースは ChatGPT（OpenAI 画像モデル）にデザインさせ、Claude は細かい指示と寸法の検証に徹する。Blender 自作は寸法下絵だけ（2026-11-06 kim）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 848ca287-f3d4-4f1a-a8a9-18607f3c9873
  modified: 2026-11-09T12:16:30.522Z
---

2026-11-06 GridBeyond で、寸法を守るため Blender で描き込んだ v6 に kim「寸法はあってきたが、提案が急にクオリティが下がった。インパクトのオブジェが大きすぎる。Claude code で細かい指示をだしながら chatGPT にデザインをかんがえてもらってください」。

**Why:** Claude/Blender の自作は見た目の質が落ち、競合と比べられる提案で負ける。寸法は正しくても提案として不合格。

2026-11-09 追記: ChatGPT で作った v7 も kim「パースデザインが全然ダメ。保有機材に制限されすぎないで、クオリティーを追求して」。原因は v6 のトラス枠（Reブース保有機材）を下絵に縛り、トラスむき出しの安っぽい箱になったこと。先方は「トラスむき出しより膜で覆って内側から光る洗練デザイン」と明言していた。→ 寸法は人物比で検証し、造形は保有機材に縛らず一流ブース会社の水準で自由に出させる。案ごとにコンセプトを明確に変え、候補を複数出して選ぶ。

**How to apply:** パースのデザインは ChatGPT（OpenRouter の openai/* 画像モデル。user-PC に OpenAI 直鍵は無い）に作らせる。Claude は案ごとの具体的な指示（造形の寸法上限・素材・光・構図）を書き、Blender は寸法の下絵として参照画像に渡すだけにする。オブジェはブースより小さく、人物の身長と同程度を目安に寸法上限を明記する。関連: [[feedback-booth-perse-height-needs-geometry-base]] [[feedback-flyer-design-use-chatgpt-not-html]]

## 索引の要約
- Claude は細かい指示と寸法検証、Blender は下絵だけ（2026-11-06 kim）
