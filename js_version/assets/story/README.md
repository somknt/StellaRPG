# メインストーリーの絵の置き場所

ここに絵を置くと、次にメインストーリーを遊ぶ時から、仮の絵（コードで描いた物）の代わりに使います。
置き場所とファイル名は `js_version/data/story/assets.json` で決めています。
ないファイルは仮の絵のままで、ゲームは止まりません。

## 立ち絵（会話の窓の左）

`portraits/<人>_<表情>.png`（縦長・胸から上。おすすめ 600×680。下のまん中に合わせて出します）

- 人：hero_male, hero_female, emma, serena, leon, chief, shopkeeper, farmer, granny, kid, woodcutter, girl, hooded
- 表情：normal（ふつう）, smile, sad, pain, surprised, fear, angry, worry, smile_weak（弱い笑顔）
- `_normal` があると、ほかの表情も読みます。ない表情は `_normal` を使います。

## 人の絵（マップの上）

`actors/<人>/<向き>_<1〜3>.png`（向き：down, up, left, right。正方形、主人公の絵と同じ大きさ）

- 人：emma, serena, leon, baby, chief, shopkeeper, farmer, granny, kid, woodcutter, girl, pursuer, hooded
- ポーズ：`actors/<人>/sit.png`（座る）, `lying.png`（横になる）, `hold.png`（赤ん坊を抱く）
- `down_2.png` があると、ほかの絵も読みます。

## 一枚絵（回想・大事な場面）

`cg/<名前>.png`（1280×720）

dream（序章の夢・暗い森を見上げた景色。ゲームがぼかしとまぶたを重ねる）, emma_last（エマの最期）, chapter1_end

物語の終わりの方の回想で使う（まだ使わない）：twin_moons（ツインムーンの夜空）, war（戦争）, life_together（二人の暮らし）, baby_born（誕生）, pursuers（追手）, hide_baby（大樹の根元）, emma_finds（エマが見つける）

作るためのプロンプトは、`ChatGPT_メインストーリー素材プロンプト.txt`（いちばん上のフォルダ）にあります。

## マップの地面（マップ全体の1枚絵）

`maps/<マップ>_<状態>.png`（マップと同じ大きさ。置いたら、その地面だけ差しかわります。家・木などの置き物は別）

- tium_day / tium_dusk / tium_night（2560×1920）
- emma_house_normal / emma_house_ransacked（1280×800）
- herb_forest_day（2400×1600）
- twinmoon_forest_day / twinmoon_forest_night（2400×1800）

## 置き物

`props/<種類>.png`（下のまん中＝足元。仮の絵と同じ大きさに伸ばして出します）

house, tree, tree_moon, bush, rock, well, lamp, bench, sign, barrel, crate, stall, haystack, scarecrow, woodpile, planter, cart, fence_broken, bed, fireplace, stove, cupboard, table, chair, shelf, chest, plant, log, stump, mushroom, great_tree, cave, herb（薬草）, berry（森イチゴの茂み）

## 持ち物のアイコン

`icons/<持ち物>.png`（正方形）

healing_herb, rabbit_horn, wolf_fang, wild_berry, bread, old_knife, cloth_clothes
