---
count: 2
name: feedback-booth-perse-height-needs-geometry-base
description: AI ブースパースは文章で高さ指定しても 5〜6m に描かれる。画像モデルの自己測定「2.1倍」も当てにならない。寸法どおりの3D下絵から仕上げ、監督が画素で目測して確かめる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 848ca287-f3d4-4f1a-a8a9-18607f3c9873
  modified: 2026-11-05T12:04:18.001Z
---

2026-11-05 GridBeyond（6m×6m・高さ3.6m）で 管理者 指摘「寸法があってない。高さが6mくらいある」。プロンプトに「3.6m 上限・人物の約2倍」と書き、gemini-2.5-flash で倍率を自己測定させて「2.1倍・合格」と出たが、監督が画素で測ると手前の柱は人物の 2.9〜3.2倍（約5〜5.5m）だった。さらに意味不明な日本語看板も出た。

**Why:** 画像モデルは寸法の文章指示を守らず、別の画像モデルの測定も甘い。管理者 に不合格品を見せる手前だった。

**How to apply:** ブースのパースは、寸法どおりの3D下絵（Blender か three.js、1.7m の人型入り）を参照画像にして、外形を変えずに仕上げさせる。合格判定は下絵との外形の比較（エッジの上端位置）と、監督自身が画素で目測した値で行う。読める文字は社名と英語のタグラインだけにする。関連: [[reference-image-gen-and-drive-upload-limits]]
