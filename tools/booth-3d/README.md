# booth-3d: 保有機材ライブラリとブース自動組立

Drive 上の保有機材 STL 23 件を、Blender をヘッドレスで動かして「部材 1 点 = 1 アセット」に分割・命名し、
`library.blend`・`library.json`・サムネイル PNG を作る。展示会ブースの 3D パース・図面を自動生成するパイプラインの土台。

## 使い方

```
node tools/booth-3d/build-library.mjs --out <出力フォルダの絶対パス>
```

1. `ensure-blender.mjs` が Blender の場所を確認する（無ければ公式配布から取得）
2. STL が `~/.claude/booth-3d/stl/` に無ければ `fetch-stl.mjs` が Drive から取得する
3. `build-library.py`（Blender 内）が連結成分に分割し、人型を除き、同寸法をまとめ、`asset_id` を付ける
4. `render-thumbs.py`（Blender 内）が各アセットを 600×450 の PNG に描画する
5. アセット数 = PNG 数、`asset_id` が `asset-naming.mjs` の規則どおりかを検査する

単体でも使える: `node tools/booth-3d/ensure-blender.mjs`（パスを 1 行出力）、`node tools/booth-3d/fetch-stl.mjs [--out <dir>]`。
テスト: `node --test tools/booth-3d/`（Blender が無い環境では Blender 依存の 1 件が「測定不能（exit 2 相当）」の TODO 表示になる）。

## 出力

- `library.json`: `{asset_id, source_file, dims_mm:[W,D,H], count_in_stl, faces, inventory, thumb}` の配列。`inventory` は後続段階で在庫数を入れる（現在 null）
- `library.blend`: コレクション `assets/<asset_id>` ごとに 1 オブジェクト。原点は底面中心、単位は 1 = 1mm
- `thumbs/<asset_id>.png`

## 環境変数（移管時に差し替える値）

| 変数 | 既定 | 用途 |
|---|---|---|
| `BOOTH3D_SA_KEY` | `~/.claude/keys/aujust-sheets-reader.json` | Drive 取得に使うサービスアカウント鍵（JSON） |
| `BOOTH3D_DWD_SUB` | `seisaku-team@orgiast.jp` | ドメイン全体委任で成り代わるユーザー。STL はこのアカウントの権限でだけ見える（所有は外部 tunagi5671@gmail.com） |
| `BOOTH3D_BLENDER` | `~/tools/blender/blender.exe` | 既存の Blender のパス |

管理を別アカウントへ移すときは、新アカウントに STL フォルダを共有し、SA 鍵のパスと sub を差し替える。
STL の Drive ID は `stl-sources.json`（id・name・slidePage）。`slidePage` は「【マスター】保有機材リスト」のページ番号で、未確認の間は null。

## 第2段階: ブース JSON → 3D・図面・BOM

```powershell
node tools/booth-3d/build-booth.mjs --spec tools/booth-3d/examples/sample-3x3-rebooth.json --out C:\Users\kimko\.claude\booth-3d\out\sample-3x3
```

既定では `%USERPROFILE%\.claude\booth-3d\library` の `library.json` / `library.blend` を使う。別のライブラリは `--library <絶対パス>` で指定する。入力仕様は `booth-spec.schema.json`、座標は左前角が原点で X=幅、Y=奥行、Z=上、`pos_mm` は底面中心。

処理開始前に境界（許容5mm）・高さ・在庫を検証し、違反時はコード付きJSONを標準出力へ出して exit 1 とする。50mmを超えるAABB重なりは、壁面取付など意図的な重なりを許すため警告のみ。正常時は指定ビューのPNG、寸法線入り正射影図、`scene.blend`、`bom.json`、Excelで開けるUTF-8 BOM付き`bom.csv`を出す。

ライブラリにない `ledup`、`floor_panel`、`system_panel` はパラメトリック生成できる。LEDUPの既定奥行は120mm。`scale_figure_1913` は段階1の再ビルド時にステージSTLから1体だけ抽出する。

## 分割の考え方（STL の実態）

1 ファイルに「在庫全部＋人型スケールフィギュア」が並んで入っている。そのため:

- **cluster（既定）**: 連結成分のバウンディングボックスが 2mm 以内で重なるものを 1 部材へ束ねる（トラスは弦材・斜材・端板が別成分なので、束ねて 1 本にする）
- **grid（ステージ）**: 床板が 2 枚の大きな塊に一体化しているため、1m グリッドで面を切って 1m 角パネルにし、床下の脚・斜材を足元のセルへ寄せる
- **人型除外**: 高さ 1880〜1940mm かつ X・Y 幅がともに 800mm 未満の部材（STL に名前はないので寸法で判定）
- **同一寸法の集約**: 各辺 ±5mm（XY は入れ替え可）を 1 アセットにして `count_in_stl` を数える

## 制約

- STL・Blender 本体は Git に入れない（Drive／公式配布のキャッシュ）。Python は Blender 同梱のみ、Node は標準 API のみ
- `render.filepath` は必ず絶対パス（相対だと Blender がドライブ直下へ書く）
- 自動取得の Blender は Windows x64 のみ。他 OS は `BOOTH3D_BLENDER` で指定

### Dimension-locked image verification and GridBeyond fallback

`check-underlay-edge.py` uses top-left coordinates and reports negative shifts for
lower roofs. The accepted edge range is -25% through +5%. Source images are never
resized on disk. The Sobel result is a screening result: visually verify the entire
roof, signs and hanging features before accepting it. A bright canopy bottom edge
can be stronger than its top edge, so a passing Sobel score alone is insufficient.

Regression check: `python tools/booth-3d/check-underlay-edge.test.py`.

寸法下絵は `blender -b --python tools/booth-3d/render-dimension-underlay.py -- <output.png> <meta.json> --width 13.5 --depth 9 --height 3.6 --open front,right` のように生成する。寸法の既定は 6m × 6m × 3.6m、開放面の既定は `front,left,right`。出力した下絵を `booth-perse-gen.mjs --base <output.png>` に渡すと、同じフォルダの `<base>.json`（画像名に `.json` を付加）、画像と同名の `.json`、または `underlay-meta.json` から寸法・開放面を読み、明示した `--width`、`--depth`、`--open` を優先する。
`--no-truss` を指定すると柱と上部梁を描かず、閉鎖面の壁を `--height` の高さで生成する。

After three rejected image attempts, the deterministic GridBeyond renderer retains
the 6m x 6m x 3.6m envelope and the underlay camera. Use a persistent output directory
outside any disposable worktree, containing `underlay-meta.json` from
`render-dimension-underlay.py`:

```powershell
python tools/booth-3d/make-gridbeyond-noc.py <output-directory>
blender --background --python tools/booth-3d/render-gridbeyond-final.py -- <output-directory> standard
```

Repeat for `premium` and `impact`. Texture generation requires Pillow. The renderer
writes a 1600x900 PNG, a .blend with its NOC texture packed, and a geometry audit.
It asserts the booth bounds and compares the projected roof to the reference
metadata. Its effective pixel aspect matches the 1344x768 reference at 1600x900.
