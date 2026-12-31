# 星の子：メインストーリーのしくみ

## ファイル

| ファイル | 内容 |
|---|---|
| `js_version/js/story_data.js` | データの読みこみ（StoryData）、絵の読みこみ（StoryAssets）、条件（StoryCond）、クエストの数え方（StoryQuests） |
| `js_version/js/story_map.js` | マップ（StoryMap）、仮の絵（StoryArt）、登場人物（StoryActor） |
| `js_version/js/story_ui.js` | 画面の表示（会話の窓、メニュー、クエストの目標、操作の説明、章の札） |
| `js_version/js/story_scene.js` | 進め方（StoryScene）、イベントの実行（StoryRunner）、セーブ |
| `js_version/data/story/*.json` | 章・人物・クエスト・会話・イベント・マップ・持ち物・敵・絵の置き場所 |

## 遊び方の流れ

1. メインメニュー →「メインストーリー」で、はじめから・つづきから・メニューに戻る。
   - セーブがない時は「つづきから」を選べません。
   - セーブがある時の「はじめから」は、上書きの確認が出ます。
2. はじめから：主人公（男の子・女の子）と名前を決める → 序章 → 第1章（エマの家から）。
3. つづきから：保存した場所・レベル・装備・持ち物・クエスト・フラグから再開します。

## 操作

| | PC | スマホ |
|---|---|---|
| 移動 | WASD / 矢印キー | 左のスティック |
| 話す・調べる・摘む | E / Enter / F（村・家では Space も） | 近くに出るボタン |
| 攻撃 | 左クリック / Space | 剣のボタン |
| 回避 | 右クリック / C | 回避のボタン |
| 会話を進める | Enter / Space / クリック | 画面をタップ |
| 会話のログ | L / ログのボタン | ログのボタン |
| 会話をとばす | スキップのボタン | スキップのボタン |
| バッグ（持ち物・装備・魔法） | I / B / 左下のバッグのボタン | スティックの右下のバッグのボタン |
| メニュー（クエスト・ワールドマップ・会話ログ・セーブ・設定・メインメニューへ） | Esc / P / 右上の ‖ | 右上の ‖ |
| クエストのくわしい内容・追跡 | 左上のクエストの枠をクリック | 左上のクエストの枠をタップ |

- 村と家の中では、攻撃と魔法はしません。
- 家の中は歩き、外は走ります。
- バッグ・メニューを開いている間は止まります。スマホのスティック・右上のボタン・バッグのボタンは、その間は出しません（メニューのボタンを押せるように）。会話ログ・設定の間も同じです。
- 左上のステータス（HP・ST・星力・レベル）の下に、今のクエスト → 操作の説明 → 知らせ の順に出します。主人公が重なると、うすくなります。
- クエストのメニュー：上に選んだクエストのくわしい内容（説明・目標・報告する人・ごほうび・追跡のボタン）、下に一覧。追跡したクエストが左上に出ます（やめるとメインクエスト）。追跡はセーブされます。
- スマホ：スティックの場所（画面の左半分）の上にある押せる物（`data-tap`。クエストの枠・説明の ✕）は、スティックを出さずに押せます（touch_controls.js）。

## 戦い

- バトルモードと同じ戦いのしくみ（移動・攻撃・回避・ジャスト回避・スタミナ・敵の動き）を使います。
  - StoryScene は `game.activeBattle` になり、StoryMap は ArenaMap の仲間です。
- 敵の強さ・経験値・落とす物は `data/story/enemies.json` で決めます。バトルモードの値は変えません。
  - 敵の動き・絵は `base` のバトルモードの敵（角ウサギ・草原狼）を使います。
  - 系統（`group`）は8つです：1 野生生物・通常魔物 / 2 星力生物・精霊系 / 3 星喰い侵蝕生物 / 4 盗賊・傭兵・犯罪者 / 5 白暁騎士団 / 6 魔導機械・古代兵器 / 7 戦争の遺物・星喰いの残響 / 8 星喰いの異形・特殊個体。
- 主人公は Lv.1 から始まります。ステータスは `data/player_stats_table.json` のとおりです（Lv.1：HP 100・攻撃 15・防御 5）。
  - 経験値でレベルが上がります。
  - 装備の分を足します（古いナイフ 攻撃+5、布の服 防御+1）。
- HP が 0 になると「目の前が暗くなった……」の後、決まった場所（`respawn`）で HP が満タンになって起きます。罰はありません。

## 星力・魔法陣

- 星力の段階は `starStage`（0：未解放、1〜4 は STAR_POWER_SYSTEM.md）です。0 の間は次のとおりです。
  - 魔法を1つも持たず、パレットも開きません。
  - HUD の MP は「星力　未解放」と出ます。スマホの魔法のボタンも出しません。
- レベルでは解放しません。イベントの命令 `{ "cmd": "unlock", "starStage": 1, "magic": [...] }` で、修行のイベント（第4章）から解放します。
- 魔法陣の探索の効果（火炎陣で松明に火をつける等）は、これから `magic_circles.json` に `explore`（探索の効果）を足して、戦いの効果と別に持たせる予定です（TODO）。

## クエスト

- 種類：main（メイン）・sub（サブ）・hunt（討伐）・gather（採集）・explore（探索）・training（修行）。
- 状態：locked（未解放）→ available（受注可能）→ active（進行中）→ achieved（目標達成）→ reportable（報告可能）→ done（完了）。
- 目標（`objectives`）の種類：
  - `flag`：フラグ
  - `flags`：フラグをいくつ
  - `item`：持ち物の数
  - `talk`：話した人の数
  - `kill`：倒した数
  - `map`：行った
- `seq: true` のクエストは、目標を上から1つずつ出します。
- 目標がそろうと、`report` がある時は「報告可能」になります（その人の頭に「！」）。ない時は「目標達成」で、`onAchieve` のイベントが始まります。
- 数（薬草の5つなど）は `quests.json` を変えるだけで変わります。

## 会話・イベントの命令

会話（`dialogues.json`）もイベント（`events.json`）も、命令の並びです。

| 命令 | 内容 |
|---|---|
| `{ "s": 人, "f": 表情, "t": 文 }` | 話す（名前・立ち絵・文字送り）。表情：normal・smile・sad・pain・surprised・fear・angry・worry・smile_weak |
| `{ "n": 文 }` | ナレーション |
| `choice` | 選ぶ物。`options: [{ text, goto, set }]` |
| `label` / `goto` / `if` | 行き先の印・そこへ飛ぶ・条件で飛ぶ（`when`、`goto`、`else`） |
| `end` / `run` | イベントを終わる・ほかのイベントを続けて行う |
| `{ "s": "voice", "t": "[……]ごめん[……]ね" }` | だれかわからない声（夢）。名前・立ち絵なし、ぼんやりした字。`[ ]` の中はほとんど聞こえない。`clear: true` ははっきり大きく、`low: true` は遠くの低い声 |
| `wait` / `fade` | 待つ（`t` 秒）・暗くする（`to: out`）／明るくする（`to: in`） |
| `eyes` | まぶた（`to`：0＝閉じる〜1＝開く・`t`：秒）。目を覚ます場面・夢 |
| `map` / `place` | マップを移る（`id`・`spawn`・`at`）・主人公を置き直す |
| `move` / `face` | 人・主人公を歩かせる（`actor`・`to`・`speed`・`wait`）・向きを変える |
| `actor` | イベントの人を出す・消す・変える（`char`・`at`・`pose`：stand / sit / lying / hold・`hide`・`set`） |
| `player` | 主人公を出す・かくす（`show`） |
| `camera` | カメラを動かす（`at`・`t`）・人を追う（`actor`）・主人公に戻す（`follow: player`） |
| `bgm` / `se` | BGM を変える・止める（`stop`）・効果音 |
| `cg` | 一枚絵を出す（`id`）・消す（`hide`） |
| `card` / `time` | 章の札・時が流れる札 |
| `emote` / `shake` | 頭の上の印（！・？・…）・画面の揺れ |
| `flag` / `quest` / `item` | フラグ（`set`・`value`）・クエスト（`start`・`complete`）・持ち物（`id`・`n`。マイナスで減らす） |
| `mapState` / `region` / `chapter` | マップの見た目の状態・行ける地域・今の章 |
| `unlock` | 星力・魔法陣を解放する（`starStage`・`magic`） |
| `battle` | 敵を出す（`enemies: [{ e, at }]`） |
| `heal` / `respawn` | HP を満タンにする・目を覚ます所へ |
| `hint` | 操作の説明（`events.json` の hints） |
| `save` / `chapterEnd` | オートセーブ・章の終わりの画面 |

## 条件（when）

```json
{ "flag": "a" }                     // a がある（["a","b"] なら全部）
{ "notFlag": "a" }                  // a がない
{ "quest": { "main_003": "active" } } // クエストの状態（["active","reportable"] でどれか）
{ "questNot": { "id": "done" } }
{ "item": { "healing_herb": 5 } }   // 5つ以上持っている
{ "map": "tium" }
{ "any": [条件, 条件] }             // どれか
```

## ストーリーのフラグ（第1章）

| フラグ | 意味 |
|---|---|
| prologueCompleted | 序章を見終わった |
| emmaMorningTalkCompleted | 朝のエマとの会話 |
| herbQuestAccepted / herbQuestCompleted | お使いを受けた・薬草がそろった |
| duskNoticed / brokenFenceSeen / returnedHome | 帰り道のイベント |
| emmaDeathEventCompleted | エマの最期（この後は、家に入っても同じイベントは出ない） |
| clue_boots / clue_cupboard / clue_testimony / cluesFound | 事件の手がかり |
| villageDepartureCompleted | 村を出た（第1章の終わり） |
| menuItemsChecked / menuEquipChecked | メニューで持ち物・装備を見た |
| forestTutorial / dodgeHintShown / gatherHintShown | 森のチュートリアル |
| talked_<人> / visited_<マップ> | 話した・行った |
| mentorEncountered / starPowerUnlocked / magicCircleExpansionUnlocked | これから使う（第4章） |

## セーブ

- 保存先は `Account.data.story`（js/account.js の `normalizeStory`）です。
  - オンラインのアカウントはサーバーにも、この端末だけのアカウントはブラウザに保存します。
  - サーバーの SQL は変えていません。セーブ全体の 64KB の中に入ります。
- 保存する物：
  - 主人公の名前・見た目（男の子・女の子）、レベル・経験値・HP・MP
  - 星力の段階・覚えた魔法陣・パレット、装備・持ち物
  - 今のマップと場所・向き、クエスト・フラグ・摘んだ物
  - マップの状態、行ける地域、遊んだ時間
- 自動でセーブする時：
  - マップを移った時
  - 大事なイベントの後（`save` の命令）
  - 章の終わり
  - メインメニューに戻る時
- メニューの「セーブ」でも保存できます。
- バトルモードとは別です。
  - バトルモードのレベル（ボスごとに固定）・装備（魔法パレット）・コインは、ストーリーに影響しません。
  - ストーリーの進行も、バトルモードに影響しません。
- PC とスマホで交互に遊んだ時は、あとに保存した方が残ります。

## 全体マップ（右上）

- 村・家の中は、前のまま全部見えます。
- `maps.json` で `fog: true` のマップ（薬草の森・ツインムーンの森。これから作るフィールドも）は、歩いた所だけ見えます。まだ行っていない所は暗く、敵もかくれます。
- 主人公のまわり 330px（`fogRadius` で変えられる）に入った 80px の四角を「見た」にして、セーブの `explored` に残します。

## 曲

`音楽プロンプト_メインストーリー.txt` に、曲の名前と作るためのプロンプトがあります。`js_version/assets/sounds/bgm/` に置くと流れます。

| 名前 | 場面 | ない間 |
|---|---|---|
| bgm_story_dream | 序章の夢 | 静か |
| bgm_emma_house | エマの家（朝） | bgm_tium |
| bgm_tium | ティウム（昼） | bgm_field |
| bgm_tium_dusk | 夕方の村・森 | 静か |
| bgm_tium_night | 事件の後の夜・荒らされた家 | 静か |
| bgm_herb_forest | 薬草の森 | bgm_battle |
| bgm_twinmoon_forest | ツインムーンの森 | bgm_field |
| bgm_story_sad | エマの最期 | 静か |
| bgm_story_resolve | 復讐の決意・旅立ち | 静か |
| bgm_story_memory | 回想（物語の終わりの方） | 静か |
| jingle_chapter_end | 章の終わり（1回だけ） | 今の曲のまま |

## 正式な絵の差しかえ

`js_version/assets/story/README.md` を見てください。ファイルを置くだけで、次に遊ぶ時から仮の絵の代わりに使います。
ないファイルは仮の絵のままで、止まりません。

## TODO

- [ ] 魔法陣の探索の効果（戦いの効果と別に持つ）
- [ ] 師匠との修行のイベント（第4章）
- [ ] 店（買い物）・宿（今は家のベッドで休める）
- [ ] 会話の自動送り
- [ ] PC とスマホで同時に遊んだ時に、進行を合わせる方法（今は、あとに保存した方）
