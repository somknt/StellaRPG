// メインストーリー（序章・第1章）の進め方
//
// しくみ
//   - game.js の戦いの流れ（主人公の移動・攻撃・回避・敵・魔法・HUD）をそのまま使う。StoryScene は game.activeBattle になり、
//     マップ（StoryMap は ArenaMap の仲間）の上で、話す・調べる・出口・イベント・クエスト・セーブを受け持つ
//   - 会話・イベントは data/story/*.json の命令の並び（StoryRunner が上から実行する）。イベントの間は isFrozen（だれも動かない）
//   - 進行は Account.data.story（account.js の normalizeStory）に保存する。バトルモードの記録・装備・レベルとは別
//     バトルモードは毎回主人公を作り直すので、ストーリーのレベル・装備は変わらない（ストーリーもバトルモードの物を使わない）
//   - 星力（魔法陣の瞬間展開）は、師匠との修行（第4章）で覚えるまで使えない（魔法を1つも持たない・HUD の MP は「未解放」）

class StoryRunner {
    constructor(scene, cmds, name = '') {
        this.scene = scene;
        this.name = name;
        this.stack = [];
        this.setCmds(cmds);
        this.wait = null;      // 待っている物 { type, ... }
        this.skipping = false;
        this.done = false;
    }
    
    setCmds(cmds) {
        this.cmds = Array.isArray(cmds) ? cmds : [];
        this.i = 0;
        this.labels = {};
        this.cmds.forEach((c, i) => { if (c && c.label) this.labels[c.label] = i; });
    }
    
    goto(label) {
        if (label in this.labels) { this.i = this.labels[label]; return; }
        console.warn('イベントのラベルがありません:', label, this.name);
        this.i = this.cmds.length;
    }
    
    update(dt) {
        let guard = 0;
        while (!this.done && guard++ < 200) {
            if (this.wait) {
                if (!this.checkWait(dt)) return;
                this.wait = null;
            }
            if (this.i >= this.cmds.length) {
                if (this.stack.length) { const s = this.stack.pop(); this.cmds = s.cmds; this.i = s.i; this.labels = s.labels; continue; }
                this.done = true;
                return;
            }
            const c = this.cmds[this.i++];
            if (!c || c.label) continue;
            try { this.wait = this.scene.exec(c, this) || null; }
            catch (e) { console.error('イベントの命令でエラー:', c, e); this.wait = null; }
            // 待つ物は、次のフレームから確かめる（同じフレームで押したキーで進まないように）
            if (this.wait) {
                this.wait.frame = this.scene.frame;
                // 人が歩く・カメラが動く・暗くなる間は、会話の窓をかくす（前の文が残らないように）
                if (['move', 'camera', 'time', 'fade', 'card', 'battle', 'eyes'].includes(this.wait.type)) this.scene.ui.hideDialog();
                return;
            }
        }
    }
    
    checkWait(dt) {
        const W = this.wait, S = this.scene;
        switch (W.type) {
            case 'line': return !!W.ok;
            case 'choice': return W.picked !== undefined;
            case 'time': W.t -= dt; return W.t <= 0 || this.skipping;
            case 'fade': return !S.fade || S.fade.done;
            case 'card': W.t -= dt; if (W.t <= 0 || (this.skipping && W.t < W.total - 0.3)) { S.ui.showCard(null); return true; } return false;
            case 'move': return W.list.every(a => !a.target);
            case 'camera': return !S.camTween;
            case 'eyes':
                if (this.skipping && S.eyeTween) { S.eyeOpen = S.eyeTween.to; S.eyeTween = null; }
                return !S.eyeTween;
            case 'battle': return S.spawned.every(e => !e.isAlive());
            case 'end': return !!W.ok;
        }
        return true;
    }
}

class StoryScene {
    constructor(game) {
        this.game = game;
        this.isStory = true;
        this.active = false;
        this.state = null;
        this.map = null;
        this.actors = [];          // マップの人（maps.json の npcs）
        this.eventActors = new Map(); // イベントで出した人
        this.runner = null;
        this.queue = [];           // あとで始めるイベント
        this.fade = null;          // { from, to, t, dur, done }
        this.fadeA = 0;            // 今の暗さ（0〜1）
        this.cg = null;            // { id, t }
        this.playerVisible = true;
        this.camTween = null;
        this.camTarget = { position: new Vector2(0, 0) };
        this.spawned = [];
        this.focus = null;
        this.frame = 0;
        this.fx = [];
        this.time = 0;
        this.ui = new StoryUI(this);
        this.lightCanvas = null;
        this.eyeOpen = 1;          // まぶた（0：閉じている〜1：開いている）。夢・目を覚ます場面（イベントの eyes）
        this.eyeTween = null;
        this.fog = null;           // 歩いた所だけ見える全体マップ（maps.json の fog）
    }
    
    // ---------- game.js から見た「戦い」の形（activeBattle） ----------
    get isOver() { return false; }
    get isFrozen() { return !!(this.runner || (this.fade && !this.fade.done)); }
    get isCinematic() { return false; }
    get noCombat() { return !!(this.map && this.map.def.safe); }
    get hidePlayer() { return !this.playerVisible; }
    get hideMinimap() { return !this.playerVisible || !!this.cg || !!(this.map && this.map.def.indoor); }
    showPause() {} hidePause() {}
    
    // ---------- 進行のデータ ----------
    static newState(hero) {
        const start = (StoryData.items && StoryData.items.start) || { items: {}, equip: {} };
        return {
            sv: 1, hero: { name: hero.name, gender: hero.gender === 'female' ? 'female' : 'male' },
            chapter: 'prologue', map: 'emma_house', x: 280, y: 445, dir: 'down',
            level: 1, exp: 0, hp: null, sp: null, starStage: 0, magic: [], slots: [null, null, null, null, null],
            equip: { weapon: null, shield: null, head: null, body: null, legs: null, ...start.equip },
            items: { ...start.items }, quests: {}, flags: {}, taken: {}, mapStates: {}, regions: [], tracked: null,
            playTime: 0, day: 1, dayTime: 0, killed: {}, savedAt: null, rev: 0
        };
    }
    
    static savedStory() {
        const A = window.Account;
        const s = A && A.data && A.data.story;
        return s && s.hero ? s : null;
    }
    
    cond(when) { return StoryCond.test(when, this.state, { map: this.map && this.map.id }); }
    setFlag(f, v = true) {
        if (!f) return;
        if (v) this.state.flags[f] = true; else delete this.state.flags[f];
        this.dirty = true;
    }
    
    // ---------- 始める・やめる ----------
    // hero：{ name, gender }（はじめから） / null（つづきから）
    start(hero) {
        if (hero) this.state = StoryScene.newState(hero);
        else this.state = JSON.parse(JSON.stringify(StoryScene.savedStory()));
        const st = this.state;
        st.flags = st.flags || {}; st.quests = st.quests || {}; st.items = st.items || {}; st.taken = st.taken || {};
        st.mapStates = st.mapStates || {}; st.regions = st.regions || [];
        st.killed = st.killed || {}; st.day = Math.max(1, st.day || 1); st.dayTime = st.dayTime || 0;
        this.enter();
        if (hero) {
            this.save(false);
            this.runEvent('prologue');
        } else if (!st.flags.prologueCompleted) {
            this.runEvent('prologue');
        } else {
            this.runEnter();
            this.ui.showArea(this.fill(this.map.def.name));
            this.ui.toast('つづきから始めます', 2);
        }
    }
    
    enter() {
        const game = this.game, st = this.state;
        game.stopBattles();
        game.enemySpawner.clear();
        game.magicSystem.clear();
        game.damageNumbers.clear();
        game.lockTarget = null;
        game.attackBuffer = 0;
        this.active = true;
        this.runner = null;
        this.queue = [];
        this.cg = null;
        this.fade = null;
        this.fadeA = 0;
        this.eyeOpen = 1;
        this.eyeTween = null;
        this.fog = null;
        this.playerVisible = true;
        this.eventActors.clear();
        game.activeBattle = this;
        game.paused = false;
        StoryAssets.start();
        // 主人公（ストーリーの進行から作る。バトルモードの装備・レベルは使わない）
        const p = new Player(st.x, st.y, st.hero.gender);
        // 次のレベルまでの経験値は、ストーリーの表（data/story/levels.json）。バトルモードとは別
        p.expNeed = (lv) => StoryData.expToNext(lv);
        p.setLevel(Math.max(1, st.level || 1));
        p.exp = Math.max(0, st.exp || 0);
        p.levelLocked = false;
        p.starPowerStage = st.starStage || 0;
        p.learnedMagic = [...(st.magic || [])];
        p.magicSlots = [0, 1, 2, 3, 4].map(i => (st.slots && st.slots[i] && p.learnedMagic.includes(st.slots[i]) ? st.slots[i] : null));
        p.selectedMagicIndex = Math.max(0, p.magicSlots.findIndex(Boolean));
        if (Number.isFinite(st.hp) && st.hp > 0) p.currentHP = Math.min(p.maxHP, st.hp);
        if (Number.isFinite(st.sp)) p.currentSP = Math.min(p.maxSP, st.sp);
        game.player = p;
        this.applyEquipStats();
        this.lastLevel = p.level;
        game.playerName = st.hero.name;
        game.selectedGender = st.hero.gender;
        document.body.dataset.hero = st.hero.gender;
        document.body.dataset.mode = 'story';
        document.body.dataset.starpower = String(st.starStage || 0);
        game.gameState = 'playing';
        this.ui.show(true);
        // 名前は出さない（はじめからは序章の夢のあと、目が覚めてから出す。つづきからは start が出す）
        this.loadMap(st.map, { pos: new Vector2(st.x, st.y), dir: st.dir, fromEvent: true, quiet: true });
        game.input.resetAll();
    }
    
    stop() {
        const game = this.game;
        this.active = false;
        this.runner = null;
        this.queue = [];
        if (game.activeBattle === this) game.activeBattle = null;
        game.paused = false;
        game.pauseNav = null;
        game.enemySpawner.clear();
        game.magicSystem.clear();
        game.damageNumbers.clear();
        this.ui.show(false);
        this.spawned = [];
        if (window.soundManager) soundManager.setDuck(false);
        for (const k of ['mode', 'safe', 'starpower', 'stbusy', 'stcine']) delete document.body.dataset[k];
    }
    
    // メニューの「メインメニューへ」：セーブして戻る
    exitToMenu() {
        const screens = this.game.screens;
        if (screens.busy) return;
        this.save(false);
        screens.transition(() => { this.stop(); screens.setScreen('main_menu'); });
    }
    
    // ---------- マップ ----------
    // opts：{ spawn: 名前 | pos: Vector2, dir, fromEvent（イベントの中から。マップに入った時のイベントは出さない） }
    loadMap(id, opts = {}) {
        const def = StoryData.map(id);
        if (!def) { console.warn('マップがありません:', id); return; }
        const game = this.game, st = this.state, p = game.player;
        const mstate = st.mapStates[id] || def.state;
        const same = this.map && this.map.id === id;
        this.storeFog();   // 前のマップの、歩いた所を覚えておく
        this.map = new StoryMap(def, id, mstate);
        this.map.storyCond = (w) => this.cond(w);
        game.map = this.map;
        p.map = this.map;
        let pos = opts.pos, dir = opts.dir;
        if (!pos) {
            const s = this.map.spawn(opts.spawn) || this.map.spawn(Object.keys(def.spawns || {})[0]);
            pos = s ? s.pos : new Vector2(this.map.W / 2, this.map.H / 2);
            dir = dir || (s && s.dir);
        }
        p.position = this.map.findFreeSpot(pos.clone ? pos.clone() : new Vector2(pos.x, pos.y), p.getFootBox(), 120);
        p.direction = dir || p.direction || 'down';
        p.velocity = new Vector2(0, 0);
        p.isDodging = false;
        p.setMoveMode(def.indoor ? 'walk' : 'run');
        game.magicSystem.clear();
        game.magicSystem.setMap(this.map);
        game.damageNumbers.clear();
        game.enemySpawner.clear();
        game.enemySpawner.autoSpawn = false;
        game.enemySpawner.map = this.map;
        game.lockTarget = null;
        this.spawned = [];
        this.spawnEnemies();
        // カメラ
        game.camera = new Camera(0, 0, game.canvas.width, game.canvas.height);
        game.camera.follow(p);
        game.camera.setBounds(this.map.W, this.map.H);
        game.camera.snapToTarget();
        this.camTween = null;
        this.initFog();
        // 人
        if (!same || !opts.keepActors) this.eventActors.clear();
        this.buildActors();
        st.map = id;
        this.setFlag(`visited_${id}`);
        if (def.region && !st.regions.includes(def.region)) st.regions.push(def.region);
        document.body.dataset.safe = def.safe ? '1' : '0';
        this.playMapBgm();
        if (!opts.quiet && !same) this.ui.showArea(this.fill(def.name));
        this.focus = null;
        if (opts.enter) this.pendingEnter = true;
    }
    
    playMapBgm() {
        const def = this.map.def, sb = def.stateBgm || {};
        if (this.map.state in sb) {
            if (sb[this.map.state] === null) { if (window.soundManager) soundManager.stopBGM(); }
            else playBGM(sb[this.map.state]);
        } else if (def.bgm) playBGM(def.bgm);
    }
    
    buildActors() {
        this.actors = [];
        for (const n of (this.map.def.npcs || [])) {
            if (!this.cond(n.when)) continue;
            const a = new StoryActor(n.id, n.char, n.x, n.y, n.dir || 'down');
            a.npc = n;
            a.homeDir = n.dir || 'down';
            if (n.wander) a.wander = { home: new Vector2(n.x, n.y), r: n.wander, t: 1 + Math.random() * 2 };
            this.actors.push(a);
        }
    }
    
    // 条件が変わったら、マップの人を出し直す（イベントの後など）
    refreshActors() {
        const want = (this.map.def.npcs || []).filter(n => this.cond(n.when)).map(n => n.id).join(',');
        const have = this.actors.map(a => a.id).join(',');
        if (want !== have) this.buildActors();
    }
    
    // マップの敵を出す。今日もう倒した敵（state.killed。キーは「マップ:並びの番号」）は、次の日まで出さない
    spawnEnemies() {
        const killed = this.state.killed || {}, day = this.state.day || 1;
        const list = (this.map.def.enemies || []).map((e, i) => ({ ...e, _key: `${this.map.id}:${i}` }))
            .filter(e => this.cond(e.when) && !(killed[e._key] >= day));
        const base = (window.gameData && (gameData.allEnemies || gameData.enemies)) || [];
        for (const e of list) {
            const def = StoryData.enemy(e.e);
            if (!def) continue;
            const b = base.find(x => x.name === def.base) || { name: def.base, hp: 20, attack: 5, defense: 0, exp: 5 };
            const data = { ...b, name: b.name, displayName: def.name, hp: def.hp, attack: def.attack, defense: def.defense, exp: def.exp, dropExp: def.exp };
            if (def.speed) data.speed = def.speed;
            if (def.detectionRange) data.detectionRange = def.detectionRange;
            const en = this.game.enemySpawner.spawnEnemyAt(data, new Vector2(e.x, e.y));
            en._story = e.e;
            en._key = e._key;
            this.spawned.push(en);
        }
    }
    
    getActor(id) {
        if (id === 'player') return null;
        return this.eventActors.get(id) || this.actors.find(a => a.id === id) || null;
    }
    allActors() { return [...this.actors, ...this.eventActors.values()]; }
    
    // マップに入った時のイベント（最初に条件の合う1つ）
    runEnter() {
        const r = StoryCond.pick(this.map.def.onEnter, this.state, { map: this.map.id });
        if (r && r.event) this.runEvent(r.event);
    }
    
    // ---------- イベント ----------
    runEvent(id, cmds = null) {
        const list = cmds || StoryData.script(id);
        if (!list) { console.warn('イベント・会話がありません:', id); return; }
        if (this.runner) { this.queue.push({ id, cmds: list }); return; }
        this.runner = new StoryRunner(this, list, id);
        this.ui.setAct(null);
        document.body.dataset.stbusy = '1';
        this.game.attackBuffer = 0;
        this.runner.update(0);
        if (this.runner && this.runner.done) this.endEvent();
    }
    
    endEvent() {
        this.runner = null;
        this.ui.hideDialog();
        this.camTween = null;
        if (this.game.camera) this.game.camera.follow(this.game.player);
        for (const a of this.allActors()) a.busy = false;
        document.body.dataset.stbusy = '';
        this.game.input.resetAll();
        this.game.attackBuffer = 0;
        this.refreshActors();
        if (this.pendingEnter) { this.pendingEnter = false; this.runEnter(); }
        this.afterChange();
        if (!this.runner && this.queue.length) { const q = this.queue.shift(); this.runEvent(q.id, q.cmds); }
    }
    
    // 1つの命令を実行する。待つ時は { type, ... } を返す
    exec(c, R) {
        const st = this.state, game = this.game, p = game.player;
        // 会話の行（s：話す人・f：表情・t：文 / n：ナレーション）
        if ((!c.cmd && (c.s !== undefined || c.n !== undefined)) || c.cmd === 'say' || c.cmd === 'narr') {
            const isNarr = c.cmd === 'narr' || (!c.cmd && c.n !== undefined);
            const who = isNarr ? null : (c.s || c.who);
            const text = this.fill(isNarr && c.n !== undefined ? c.n : (c.t || c.text || ''));
            const def = who ? StoryData.char(who) : null;
            const name = who ? this.fill((c.name || (def && def.name) || who)) : '';
            // だれかわからない声（夢）：名前・立ち絵なし。[ ] の中はほとんど聞こえない
            const voice = !!(def && def.kind === 'voice');
            this.ui.showLine({ who: voice ? null : who, name, text, face: c.f || c.face, voice, clear: !!c.clear, low: !!c.low });
            if (R.skipping) { this.ui.finishTyping(); return null; }
            this.lineWait = { type: 'line', ok: false };
            return this.lineWait;
        }
        switch (c.cmd) {
            case 'choice': {
                const W = { type: 'choice' };
                R.skipping = false;
                this.ui.showChoices(c.options || [], (i) => {
                    if (W.picked !== undefined) return;
                    W.picked = i;
                    const o = c.options[i] || {};
                    if (o.set) this.setFlag(o.set);
                    if (o.goto) R.goto(o.goto);
                    this.ui.hideDialog();
                });
                return W;
            }
            case 'wait': return { type: 'time', t: c.t || 0.5 };
            case 'eyes': {
                // まぶたを開ける・閉じる（to：0＝閉じる〜1＝開ける / t：秒）
                const to = Math.max(0, Math.min(1, Number(c.to) || 0));
                const dur = R.skipping ? 0 : (c.t !== undefined ? c.t : 0.8);
                if (dur <= 0) { this.eyeOpen = to; this.eyeTween = null; return null; }
                this.eyeTween = { from: this.eyeOpen, to, t: 0, dur };
                return c.wait === false ? null : { type: 'eyes' };
            }
            case 'fade': {
                const to = c.to === 'out' ? 1 : 0;
                const dur = R.skipping ? 0 : (c.t !== undefined ? c.t : 0.6);
                this.fade = { from: this.fadeA, to, t: 0, dur, done: dur <= 0 };
                if (dur <= 0) this.fadeA = to;
                return dur > 0 ? { type: 'fade' } : null;
            }
            case 'map': this.loadMap(c.id, { spawn: c.spawn, pos: c.at ? new Vector2(c.at[0], c.at[1]) : null, dir: c.dir, fromEvent: true, enter: !!c.enter, quiet: !!c.quiet }); return null;
            case 'place': {
                const s = this.map.spawn(c.spawn);
                if (s) { p.position = s.pos.clone(); p.direction = s.dir; game.camera.snapToTarget(); }
                return null;
            }
            case 'move': {
                const target = c.to ? new Vector2(c.to[0], c.to[1]) : (this.map.spawn(c.spawn) || {}).pos;
                if (!target) return null;
                let a;
                if (c.actor === 'player') {
                    a = this.playerMover || (this.playerMover = { target: null, speed: 120 });
                    a.target = target; a.speed = c.speed || 120;
                } else {
                    a = this.getActor(c.actor);
                    if (!a) return null;
                    a.busy = true;
                    a.moveTo(target.x, target.y, c.speed || 80);
                }
                if (R.skipping) { this.finishMove(a, c.actor === 'player'); return null; }
                return c.wait === false ? null : { type: 'move', list: [a] };
            }
            case 'face': {
                if (c.actor === 'player') p.direction = c.dir;
                else { const a = this.getActor(c.actor); if (a) { a.dir = c.dir; a.busy = true; } }
                return null;
            }
            case 'actor': {
                if (c.hide) { this.eventActors.delete(c.id); const a = this.actors.find(x => x.id === c.id); if (a) a.hidden = true; return null; }
                let a = this.getActor(c.id);
                if (c.char || !a) {
                    a = new StoryActor(c.id, c.char || c.id, c.at ? c.at[0] : p.position.x, c.at ? c.at[1] : p.position.y, c.dir || 'down');
                    a.busy = true;
                    this.eventActors.set(c.id, a);
                }
                if (c.pose) a.pose = c.pose;
                if (c.set) { if (c.set.pose) a.pose = c.set.pose; if (c.set.sword !== undefined) a.sword = c.set.sword; }
                if (c.dir) a.dir = c.dir;
                a.hidden = false;
                return null;
            }
            case 'camera': {
                const cam = game.camera;
                if (c.follow === 'player') { cam.follow(p); this.camTween = null; return null; }
                if (c.actor) {
                    const a = c.actor === 'player' ? p : this.getActor(c.actor);
                    if (a) cam.follow(a);
                    this.camTween = null;
                    return null;
                }
                if (c.at) {
                    const from = cam.target ? cam.target.position.clone() : new Vector2(cam.position.x + cam.width / 2, cam.position.y + cam.height / 2);
                    const to = new Vector2(c.at[0], c.at[1]);
                    this.camTarget.position = from.clone();
                    cam.follow(this.camTarget);
                    const dur = R.skipping ? 0 : (c.t || 0);
                    if (dur <= 0) { this.camTarget.position = to; cam.snapToTarget(); this.camTween = null; return null; }
                    this.camTween = { from, to, t: 0, dur };
                    return c.wait === false ? null : { type: 'camera' };
                }
                return null;
            }
            case 'bgm': if (c.stop) { if (window.soundManager) soundManager.stopBGM(); } else if (c.id) playBGM(c.id); return null;
            case 'se': if (c.id) playSE(c.id); return null;
            case 'cg': this.cg = c.hide ? null : { id: c.id, t: 0 }; document.body.dataset.stcine = this.cg ? '1' : (this.playerVisible ? '' : '1'); return null;
            case 'card': case 'time': {
                const t = c.t || 3;
                this.ui.showCard({ title: this.fill(c.title || c.text || ''), sub: this.fill(c.sub || ''), time: c.cmd === 'time' });
                return { type: 'card', t: R.skipping ? 0.3 : t, total: t };
            }
            case 'chapter': st.chapter = c.id; return null;
            case 'flag': this.setFlag(c.set, c.value === undefined ? true : !!c.value); return null;
            case 'quest': {
                if (c.start) this.startQuest(c.start);
                if (c.complete) this.completeQuest(c.complete);
                if (c.id && c.state) { st.quests[c.id] = { ...(st.quests[c.id] || { n: {} }), s: c.state }; }
                return null;
            }
            case 'item': this.addItem(c.id, c.n || 1); return null;
            case 'mapState': {
                st.mapStates[c.map] = c.state;
                if (this.map && this.map.id === c.map) this.loadMap(c.map, { pos: p.position.clone(), dir: p.direction, fromEvent: true, keepActors: true, quiet: true });
                return null;
            }
            case 'region': if (c.unlock && !st.regions.includes(c.unlock)) st.regions.push(c.unlock); return null;
            case 'unlock': {
                if (c.starStage !== undefined) { st.starStage = Math.max(st.starStage || 0, c.starStage); p.unlockStarPower(st.starStage); document.body.dataset.starpower = String(st.starStage); this.setFlag('starPowerUnlocked'); }
                if (c.magic) { for (const id of [].concat(c.magic)) if (!st.magic.includes(id)) { st.magic.push(id); p.learnMagic(id); } }
                return null;
            }
            case 'battle': {
                for (const e of (c.enemies || [])) {
                    const def = StoryData.enemy(e.e);
                    if (!def) continue;
                    const base = (gameData.allEnemies || []).find(x => x.name === def.base) || { name: def.base };
                    const en = game.enemySpawner.spawnEnemyAt({ ...base, displayName: def.name, hp: def.hp, attack: def.attack, defense: def.defense, exp: def.exp, dropExp: def.exp }, new Vector2(e.at[0], e.at[1]));
                    en._story = e.e;
                    this.spawned.push(en);
                }
                return null;
            }
            case 'save': this.save(false, true); return null;
            case 'if': if (this.cond(c.when)) { if (c.goto) R.goto(c.goto); } else if (c.else) R.goto(c.else); return null;
            case 'goto': R.goto(c.label || c.to); return null;
            case 'end': R.i = R.cmds.length; R.stack = []; return null;
            case 'run': {
                const sub = StoryData.script(c.event);
                if (sub) { R.stack.push({ cmds: R.cmds, i: R.i, labels: R.labels }); R.setCmds(sub); }
                return null;
            }
            case 'player': this.playerVisible = c.show !== false; document.body.dataset.stcine = this.playerVisible && !this.cg ? '' : '1'; return null;
            case 'hint': this.showHint(c.id); return null;
            case 'area': if (this.map) this.ui.showArea(this.fill(this.map.def.name)); return null;
            case 'nextDay': this.nextDay(true); return null;
            case 'heal': p.currentHP = p.maxHP; p.currentStamina = p.maxStamina; p.currentSP = p.maxSP; return null;
            case 'emote': {
                const a = c.actor === 'player' ? this.playerEmoteHolder() : this.getActor(c.actor);
                if (a) a.emote = { icon: c.icon || '!', t: 0 };
                if (c.icon === '!') playSE('target_lock');
                return R.skipping ? null : { type: 'time', t: 0.7 };
            }
            case 'shake': game.addShake(c.power || 6, c.t || 0.3); return null;
            case 'respawn': this.respawn(); return null;
            case 'chapterEnd': {
                const ch = StoryData.chapter(c.id) || { no: '', title: '' };
                const next = StoryData.chapters.chapters[StoryData.chapters.chapters.indexOf(ch) + 1];
                this.save(false, true);
                // 章の終わりの短い曲（ファイルを置いた時だけ。ない間は、今の曲のまま）
                if (window.soundManager && soundManager.resolve && soundManager.resolve('jingle_chapter_end')) playBGM('jingle_chapter_end');
                this.ui.showEnd({
                    title: `${ch.no}　${ch.title}　― 完 ―`,
                    text: next ? `${next.no}「${next.title}」は、今後追加予定です。ここまでの進行はセーブしました。` : 'ここまでの進行はセーブしました。'
                });
                this.endWait = { type: 'end', ok: false };
                return this.endWait;
            }
        }
        console.warn('知らないイベントの命令:', c);
        return null;
    }
    
    finishMove(a, isPlayer) {
        if (!a || !a.target) return;
        if (isPlayer) this.game.player.position = a.target.clone();
        else a.position = a.target.clone();
        a.target = null;
    }
    
    playerEmoteHolder() { return this.playerEmote || (this.playerEmote = { emote: null }); }
    
    // {player} → 主人公の名前
    fill(s) { return String(s || '').replace(/\{player\}/g, this.state ? this.state.hero.name : ''); }
    
    // 会話を進める（クリック・タップ・Enter など）
    advance() {
        const R = this.runner;
        if (!R || !R.wait) return;
        if (R.wait.type !== 'line') return;
        if (this.frame <= (R.wait.frame || 0)) return;
        if (!this.ui.typingDone) { this.ui.finishTyping(); return; }
        R.wait.ok = true;
        playSE('ui_move');
    }
    
    // スキップ：次の選ぶ物か、イベントの終わりまで会話をとばす
    skipDialog() {
        const R = this.runner;
        if (!R) return;
        R.skipping = true;
        if (R.wait && R.wait.type === 'line') { this.ui.finishTyping(); R.wait.ok = true; }
        if (R.wait && R.wait.type === 'move') for (const a of R.wait.list) this.finishMove(a, a === this.playerMover);
        if (this.fade && !this.fade.done) { this.fade.t = this.fade.dur; }
        if (this.camTween) this.camTween.t = this.camTween.dur;
    }
    
    afterChapterEnd(toMenu) {
        if (!this.endWait) return;
        this.endWait.ok = true;
        this.endWait = null;
        this.ui.showEnd(false);
        if (toMenu) {
            this.runner = null;
            this.exitToMenu();
            return;
        }
        // このまま続ける：暗いままなら明るくする
        if (this.fadeA > 0) this.fade = { from: this.fadeA, to: 0, t: 0, dur: 1, done: false };
    }
    
    // ---------- 毎フレーム（game.js の戦いの流れの中から） ----------
    update(dt) {
        if (!this.active) return;
        this.frame++;
        this.time += dt;
        this.state.playTime = (this.state.playTime || 0) + dt;
        // ゲームの中の日：遊んだ時間で進む（ベッドで休んでも次の日になる）。日が変わると、倒した敵がまた出る
        this.state.dayTime = (this.state.dayTime || 0) + dt;
        if (this.state.dayTime >= StoryScene.DAY_SEC) this.nextDay(false);
        this.map.update(dt);
        this.ui.layout();
        const game = this.game, input = game.input, p = game.player;
        // 暗くする・明るくする
        if (this.fade && !this.fade.done) {
            this.fade.t += dt;
            const k = this.fade.dur > 0 ? Math.min(1, this.fade.t / this.fade.dur) : 1;
            this.fadeA = this.fade.from + (this.fade.to - this.fade.from) * k;
            if (k >= 1) this.fade.done = true;
        }
        if (this.cg) this.cg.t += dt;
        // まぶた
        if (this.eyeTween) {
            const T = this.eyeTween;
            T.t += dt;
            const k = Math.min(1, T.t / T.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            this.eyeOpen = T.from + (T.to - T.from) * e;
            if (k >= 1) this.eyeTween = null;
        }
        this.revealFog();
        // カメラの移動
        if (this.camTween) {
            const T = this.camTween;
            T.t += dt;
            const k = T.dur > 0 ? Math.min(1, T.t / T.dur) : 1;
            const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            this.camTarget.position = T.from.add(T.to.sub(T.from).mult(e));
            if (k >= 1) this.camTween = null;
        }
        // 人
        for (const a of this.allActors()) a.update(dt, this.map);
        this.map.dynamic = this.actors.filter(a => !a.hidden).map(a => a.footRect());
        this.updatePlayerMover(dt);
        if (this.playerEmote && this.playerEmote.emote) { this.playerEmote.emote.t += dt; if (this.playerEmote.emote.t > 1.6) this.playerEmote.emote = null; }
        for (const f of this.fx) f.t += dt;
        this.fx = this.fx.filter(f => f.t < f.life);
        this.checkKills();
        // レベルが上がった：知らせて、防具の分を足し直す（表のステータスに戻るので）
        if (p.level !== this.lastLevel) {
            if (p.level > this.lastLevel) {
                // 画面のまん中の上に大きく出す（上がった強さも）
                const row = (lv) => (window.gameData && gameData.playerStatsTable || []).find(s => s.level === lv) || Player.statsForLevel(lv);
                const a = row(this.lastLevel), b = row(p.level);
                this.ui.showLevelUp(this.lastLevel, p.level, { hp: b.hp - a.hp, attack: b.attack - a.attack, defense: b.defense - a.defense });
            }
            this.lastLevel = p.level;
            this.applyEquipStats();
        }
        // イベント中
        if (this.runner) {
            this.ui.setAct(null);
            this.ui.updateTyping(dt);
            if (this.ui.logOpen) {
                if (input.isKeyPressed('Escape') || input.isKeyPressed('KeyL')) this.ui.openLog(false);
                else if (this.ui.logNav) this.ui.logNav.handle(input);
            } else if (this.ui.endNav && !this.ui.el.end.hidden) {
                this.ui.endNav.handle(input);
            } else if (this.ui.choiceNav && !this.ui.el.choices.hidden) {
                this.ui.choiceNav.handle(input);
            } else {
                if (input.isKeyPressed('Enter') || input.isKeyPressed('Space') || input.isKeyPressed('KeyE') || input.isKeyPressed('KeyF')) this.advance();
                if (input.isKeyPressed('KeyL') && this.runner.wait && this.runner.wait.type === 'line') this.ui.openLog(true);
            }
            this.runner.update(dt);
            if (this.runner && this.runner.done) this.endEvent();
            return;
        }
        if (this.fade && !this.fade.done) return;
        if (this.queue.length) { const q = this.queue.shift(); this.runEvent(q.id, q.cmds); return; }
        // 歩いている時
        if (this.dirty) this.afterChange();
        this.updateQuestUI();
        if (this.checkExits()) return;
        if (this.checkTriggers()) return;
        this.findFocus();
        const magicReady = p.magicSlots && p.magicSlots.some(Boolean);
        const ok = input.isKeyPressed('Enter') || input.isKeyPressed('KeyF') || (!magicReady && input.isKeyPressed('KeyE')) || (this.noCombat && input.isKeyPressed('Space'));
        if (ok && this.focus) this.interact();
    }
    
    // イベントで主人公を歩かせる
    updatePlayerMover(dt) {
        const M = this.playerMover, p = this.game.player;
        if (!M || !M.target) return;
        const d = M.target.sub(p.position), len = d.length(), step = M.speed * dt;
        if (len <= step || len < 1) { p.position = M.target.clone(); M.target = null; p.isMoving = false; p.animationFrame = 1; return; }
        p.position = p.position.add(d.mult(step / len));
        p.setDirectionFromVector(d);
        p.isMoving = true;
        p.animationTimer += dt;
        if (p.animationTimer >= p.animationSpeed) { p.animationTimer = 0; p.animationFrame = (p.animationFrame + 1) % 3; }
    }
    
    // ---------- 出口・きっかけ ----------
    feet() { const p = this.game.player; return new Vector2(p.position.x, p.position.y + p.drawSize * 0.36); }
    
    checkExits() {
        const f = this.feet();
        for (const e of this.map.exits) {
            const r = e.rect;
            if (f.x < r[0] || f.x > r[0] + r[2] || f.y < r[1] || f.y > r[1] + r[3]) continue;
            if (e.blocked) {
                const rule = StoryCond.pick(e.blocked, this.state, { map: this.map.id });
                const now = performance.now();
                if (rule && now - (this._blockedAt || 0) > 1500) { this._blockedAt = now; this.ui.toast(this.fill(rule.text), 3); }
                // 押し返す（四角の外の、まん中から遠い方へ）
                const p = this.game.player;
                const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2;
                const away = r[2] < r[3] ? new Vector2(cx < this.map.W / 2 ? 1 : -1, 0) : new Vector2(0, cy < this.map.H / 2 ? 1 : -1);
                p.moveBy(away.mult(24));
                return false;
            }
            if (e.to) {
                if (e.when && !this.cond(e.when)) continue;
                this.goMap(e.to, e.spawn);
                return true;
            }
        }
        return false;
    }
    
    // 歩いて別のマップへ（暗くする → 移る → セーブ → 明るくする → 入った時のイベント）
    goMap(to, spawn) {
        this.runEvent('_go', [
            { cmd: 'fade', to: 'out', t: 0.35 },
            { cmd: 'map', id: to, spawn, enter: true },
            { cmd: 'save' },
            { cmd: 'fade', to: 'in', t: 0.35 }
        ]);
    }
    
    checkTriggers() {
        const f = this.feet();
        for (const t of (this.map.def.triggers || [])) {
            const r = t.rect;
            if (f.x < r[0] || f.x > r[0] + r[2] || f.y < r[1] || f.y > r[1] + r[3]) continue;
            if (!this.cond(t.when)) continue;
            this.runEvent(t.event);
            return true;
        }
        return false;
    }
    
    // 条件で自動で始まるイベント（events.json の watchers）・クエストの目標
    afterChange() {
        this.dirty = false;
        if (!this.state) return;
        this.checkQuests();
        for (const w of ((StoryData.events && StoryData.events.watchers) || [])) {
            if (this.cond(w.when) && !this.queue.some(q => q.id === w.event) && !(this.runner && this.runner.name === w.event)) this.runEvent(w.event);
        }
        this.refreshActors();
    }
    
    // ---------- 調べる・話す ----------
    findFocus() {
        const f = this.feet();
        let best = null, bd = Infinity;
        const check = (kind, ref, x, y, r, label) => {
            const d = Math.hypot(f.x - x, f.y - y);
            if (d <= r && d < bd) { bd = d; best = { kind, ref, x, y, label }; }
        };
        for (const a of this.actors) if (!a.hidden && a.npc && a.npc.talk) check('npc', a, a.feet.x, a.feet.y, 96, '話す');
        for (const d of (this.map.def.doors || [])) if (this.cond(d.when)) check('door', d, d.x, d.y, d.r || 60, d.label || '調べる');
        for (const o of (this.map.def.objects || [])) {
            if (!this.cond(o.when)) continue;
            if ((o.k === 'herb' || o.k === 'berry') && this.state.taken[`${this.map.id}:${o.id}`]) continue;
            check('object', o, o.x, o.y, o.r || 64, o.label || ((o.k === 'herb' || o.k === 'berry') ? '採取' : '調べる'));
        }
        this.focus = best;
        this.ui.setAct(best ? best.label : null);
    }
    
    interact() {
        const F = this.focus;
        if (!F || this.runner) return;
        const p = this.game.player;
        if (F.kind === 'npc') {
            const a = F.ref, n = a.npc;
            // 向かい合う
            const d = p.position.sub(a.position);
            a.dir = Math.abs(d.x) > Math.abs(d.y) ? (d.x < 0 ? 'left' : 'right') : (d.y < 0 ? 'up' : 'down');
            p.setDirectionFromVector(a.position.sub(p.position));
            a.busy = true;
            if (a.wander) a.target = null;
            this.setFlag(`talked_${n.id}`);
            playSE('ui_select');
            // 報告できるクエスト
            for (const [id, q] of Object.entries(this.state.quests)) {
                const def = StoryData.quest(id);
                // report は人の id か、キャラの id（夜の村の人など、同じ人の別の立ち位置でも報告できる）
                if (q.s === 'reportable' && def && (def.report === n.id || def.report === n.char) && def.reportEvent) { this.runEvent(def.reportEvent); return; }
            }
            const rule = StoryCond.pick(n.talk, this.state, { map: this.map.id });
            if (rule && rule.d) this.runEvent(rule.d);
            return;
        }
        if (F.kind === 'door') {
            playSE('ui_select');
            if (F.ref.to) this.goMap(F.ref.to, F.ref.spawn);
            else if (F.ref.d) this.runEvent(F.ref.d);
            return;
        }
        const o = F.ref;
        if (o.k === 'herb' || o.k === 'berry') { this.gather(o); return; }
        playSE('ui_select');
        if (o.d) this.runEvent(o.d);
    }
    
    gather(o) {
        const key = `${this.map.id}:${o.id}`;
        if (this.state.taken[key]) return;
        this.state.taken[key] = 1;
        this.addItem(o.item, o.n || 1);
        playSE('coin_get');
        this.fx.push({ kind: 'sparkle', x: o.x, y: o.y - 20, t: 0, life: 0.8 });
        const r = StoryCond.pick(this.map.def.onGather, this.state, { map: this.map.id });
        if (r && r.event) this.runEvent(r.event);
        this.dirty = true;
    }
    
    // ---------- 持ち物・装備 ----------
    addItem(id, n = 1) {
        const it = StoryData.item(id);
        if (!it) return;
        const st = this.state;
        st.items[id] = Math.max(0, (st.items[id] || 0) + n);
        if (!st.items[id]) delete st.items[id];
        if (n > 0) {
            // 右上の全体マップの下に出す。クエストで集めている物は、数も出す
            let prog = null;
            for (const [qid, q] of Object.entries(st.quests)) {
                if (q.s !== 'active') continue;
                const def = StoryData.quest(qid);
                const o = def && (def.objectives || []).find(x => x.type === 'item' && x.item === id);
                if (o) prog = { have: st.items[id] || 0, need: o.count };
            }
            this.ui.showGet(id, it, n, prog);
        }
        this.dirty = true;
    }
    
    // 進めているクエストで、まだ足りない持ち物か
    questNeeds(id) {
        for (const [qid, q] of Object.entries(this.state.quests)) {
            if (q.s !== 'active') continue;
            const def = StoryData.quest(qid);
            for (const o of ((def && def.objectives) || [])) if (o.type === 'item' && o.item === id && (this.state.items[id] || 0) < o.count) return true;
        }
        return false;
    }
    
    useItem(id) {
        const it = StoryData.item(id), p = this.game.player;
        if (!it || it.type !== 'consumable' || !(this.state.items[id] > 0)) return;
        if (it.heal && p.currentHP >= p.maxHP) { this.ui.toast('HP は満タンだ'); playSE('ui_error'); return; }
        p.currentHP = Math.min(p.maxHP, p.currentHP + (it.heal || 0));
        this.state.items[id]--;
        if (!this.state.items[id]) delete this.state.items[id];
        playSE('heal');
        this.ui.toast(`${it.name}を使った。HP が ${it.heal} 回復した！`);
        this.game.ui.updatePlayerStats(p);
        this.ui.renderMenuHero();
        this.ui.openTab('items');
    }
    
    // その場所に装備できる、持っている物
    ownedFor(slot) {
        return Object.keys(this.state.items).filter(id => { const it = StoryData.item(id); return it && it.type === slot && this.state.items[id] > 0; });
    }
    
    cycleEquip(slot) {
        const list = [null, ...this.ownedFor(slot)];
        const cur = this.state.equip[slot] || null;
        const next = list[(list.indexOf(cur) + 1) % list.length];
        this.state.equip[slot] = next;
        this.applyEquipStats();
        const it = next && StoryData.item(next);
        this.ui.toast(it ? `${it.name}を装備した` : '外した');
        playSE('ui_select');
    }
    
    // 装備の分を主人公の強さに足す（武器 → ナイフの威力、防具 → 防御）
    applyEquipStats() {
        const p = this.game.player, E = this.state.equip;
        if (!p) return;
        const w = E.weapon && StoryData.item(E.weapon);
        p.weapon.power = w ? (w.power || 0) : 0;
        p.weapon.name = w ? w.name : '素手';
        const table = (window.gameData && gameData.playerStatsTable || []).find(s => s.level === p.level) || Player.statsForLevel(p.level);
        let armor = 0;
        for (const s of ['shield', 'head', 'body', 'legs']) { const it = E[s] && StoryData.item(E[s]); if (it) armor += it.def || 0; }
        p.defense = table.defense + armor;
    }
    
    statsSummary() {
        const p = this.game.player, E = this.state.equip;
        const table = (gameData.playerStatsTable || []).find(s => s.level === p.level) || Player.statsForLevel(p.level);
        const w = E.weapon && StoryData.item(E.weapon);
        let armor = 0;
        for (const s of ['shield', 'head', 'body', 'legs']) { const it = E[s] && StoryData.item(E[s]); if (it) armor += it.def || 0; }
        return { baseAttack: p.attack, weapon: w ? w.power || 0 : 0, attack: p.attack + (w ? w.power || 0 : 0), baseDefense: table.defense, armor, defense: table.defense + armor };
    }
    
    // ---------- 敵 ----------
    checkKills() {
        if (!this.spawned.length) return;
        for (const e of this.spawned) {
            if (e.isAlive() || e._counted) continue;
            e._counted = true;
            // 今日はもう出さない（次の日になったら、マップに入った時にまた出る）
            if (e._key) { this.state.killed = this.state.killed || {}; this.state.killed[e._key] = this.state.day || 1; }
            const def = StoryData.enemy(e._story) || {};
            // クエストでまだ足りない物は、かならず落とす（集めるクエストが運で終わらない、ということがないように）
            for (const d of (def.drops || [])) if (this.questNeeds(d.item) || Math.random() < (d.chance || 0)) this.addItem(d.item, 1);
            for (const [qid, q] of Object.entries(this.state.quests)) {
                if (q.s !== 'active') continue;
                const qd = StoryData.quest(qid);
                for (const o of ((qd && qd.objectives) || [])) {
                    if (o.type !== 'kill' || (o.enemy && o.enemy !== e._story)) continue;
                    q.n = q.n || {};
                    q.n[o.enemy || 'any'] = (q.n[o.enemy || 'any'] || 0) + 1;
                }
            }
            const r = StoryCond.pick(this.map.def.onKill, this.state, { map: this.map.id });
            if (r && r.event) this.runEvent(r.event);
            this.dirty = true;
        }
        this.spawned = this.spawned.filter(e => e.isAlive() || this.game.enemySpawner.enemies.includes(e));
    }
    
    // 次の日にする（遊んだ時間が StoryScene.DAY_SEC になった時・ベッドで休んだ時）。倒した敵の記録を消す
    // 今いるマップの敵は、そのマップに入り直した時に出る（目の前に急にわかないように）
    nextDay(rest) {
        const st = this.state;
        st.day = (st.day || 1) + 1;
        st.dayTime = 0;
        st.killed = {};
        this.dirty = true;
        if (rest) this.ui.toast(`${st.day}日目の朝になった`, 2.6);
    }
    
    // 主人公の HP が 0（game.js が毎フレーム呼ぶ）
    onDefeat() {
        if (this.runner && this.runner.name === '_defeat') return;
        const D = (StoryData.events && StoryData.events.defeat) || {};
        this.runEvent('_defeat', [
            { n: D.text || '目の前が暗くなった……。' },
            { cmd: 'fade', to: 'out', t: 1.0 },
            { cmd: 'respawn' },
            { cmd: 'heal' },
            { cmd: 'wait', t: 0.4 },
            { cmd: 'fade', to: 'in', t: 1.0 },
            { n: D.wake || '……気がつくと、見なれた場所にいた。' }
        ]);
    }
    
    respawn() {
        const r = StoryCond.pick(this.map.def.respawn, this.state, { map: this.map.id }) || { map: 'emma_house', spawn: 'bed' };
        this.loadMap(r.map, { spawn: r.spawn, fromEvent: true, quiet: true });
    }
    
    // ---------- クエスト ----------
    startQuest(id) {
        const def = StoryData.quest(id);
        if (!def) return;
        const cur = this.state.quests[id];
        if (cur && cur.s !== 'locked' && cur.s !== 'available') return;
        this.state.quests[id] = { s: 'active', n: {} };
        this.ui.toast(`${StoryQuests.cat(StoryQuests.catOf(def)).name}開始：${def.name}`, 3);
        this.dirty = true;
    }
    
    completeQuest(id) {
        const def = StoryData.quest(id);
        if (!def) return;
        const q = this.state.quests[id] || { n: {} };
        if (q.s === 'done') return;
        q.s = 'done';
        this.state.quests[id] = q;
        for (const [it, n] of Object.entries(def.take || {})) this.addItem(it, -n);
        const rw = def.reward || {};
        if (rw.exp) this.game.player.gainExp(rw.exp);
        for (const [it, n] of Object.entries(rw.items || {})) this.addItem(it, n);
        if (def.type !== 'main' || id === 'main_006') this.ui.toast(`クエスト完了：${def.name}${rw.exp ? `（EXP +${rw.exp}）` : ''}`, 3);
        this.dirty = true;
    }
    
    checkQuests() {
        for (const [id, q] of Object.entries(this.state.quests)) {
            const def = StoryData.quest(id);
            if (!def || q.s === 'done' || q.s === 'locked' || q.s === 'available') continue;
            const met = StoryQuests.allMet(this.state, def);
            if (q.s === 'active' && met) {
                if (def.report) { q.s = 'reportable'; this.ui.toast(`${def.name}：${def.reportText || '報告しよう'}`, 3); }
                else {
                    q.s = 'achieved';
                    if (def.onAchieve) this.runEvent(def.onAchieve);
                }
            } else if ((q.s === 'reportable' || q.s === 'achieved') && !met) {
                q.s = 'active';
            }
        }
    }
    
    // 上のまん中に出す、今のメインクエスト
    currentMainQuest() {
        const order = ['active', 'reportable', 'achieved'];
        let best = null;
        for (const [id, q] of Object.entries(this.state.quests)) {
            const def = StoryData.quest(id);
            if (!def || def.type !== 'main' || !order.includes(q.s)) continue;
            if (!best || id > best.id) best = { id, def, q };
        }
        if (!best) return null;
        const rows = best.q.s === 'reportable'
            ? [{ text: best.def.reportText || '報告する', met: false }]
            : StoryQuests.visibleObjectives(this.state, best.def).map(r => ({ text: StoryQuests.objectiveText(r), met: r.met }));
        return { ...best, rows };
    }
    
    questList() {
        const out = [];
        for (const [id, q] of Object.entries(this.state.quests)) {
            const def = StoryData.quest(id);
            if (!def) continue;
            out.push({ id, def, state: q.s, rows: StoryQuests.visibleObjectives(this.state, def).map(r => ({ text: StoryQuests.objectiveText(r), met: r.met })) });
        }
        const rank = (s) => (s === 'reportable' ? 0 : s === 'active' || s === 'achieved' ? 1 : 2);
        out.sort((a, b) => rank(a.state) - rank(b.state) || (a.def.type === 'main' ? -1 : 1) - (b.def.type === 'main' ? -1 : 1) || (a.id < b.id ? 1 : -1));
        return out;
    }
    
    // 左上に出すクエスト：追跡しているクエスト（終わっていなければ）。なければ今のメインクエスト
    trackedQuest() {
        const id = this.state.tracked;
        const q = id && this.state.quests[id];
        const def = id && StoryData.quest(id);
        if (q && def && ['active', 'reportable', 'achieved'].includes(q.s)) {
            const rows = q.s === 'reportable'
                ? [{ text: def.reportText || '報告する', met: false }]
                : StoryQuests.visibleObjectives(this.state, def).map(r => ({ text: StoryQuests.objectiveText(r), met: r.met }));
            return { id, def, q, rows, tracked: true };
        }
        return this.currentMainQuest();
    }
    
    setTracked(id) {
        this.state.tracked = id || null;
        this.updateQuestUI();
        const def = id && StoryData.quest(id);
        this.ui.toast(def ? `追跡：${def.name}` : '追跡をやめました（メインクエストを出します）', 2.2);
    }
    
    updateQuestUI() {
        const q = this.trackedQuest();
        const kind = q ? `${StoryQuests.cat(StoryQuests.catOf(q.def)).name}${q.tracked ? '・追跡中' : ''}` : '';
        this.ui.setQuest(q ? { kind, name: q.def.name, rows: q.rows, tracked: !!q.tracked } : null);
    }
    
    showHint(id) {
        const h = StoryData.hint(id);
        if (!h) return;
        const touch = document.body.classList.contains('touch');
        this.ui.showHint(touch ? h.touch : h.pc);
    }
    
    // ---------- セーブ ----------
    snapshot() {
        const st = this.state, p = this.game.player;
        this.storeFog();
        if (p) {
            st.x = Math.round(p.position.x); st.y = Math.round(p.position.y); st.dir = p.direction;
            st.level = p.level; st.exp = Math.floor(p.exp);
            st.hp = Math.max(1, Math.ceil(p.currentHP)); st.sp = Math.floor(p.currentSP);
            st.starStage = p.starPowerStage || 0;
            st.magic = [...p.learnedMagic];
            st.slots = [...p.magicSlots];
        }
        st.savedAt = new Date().toISOString();
        st.rev = (st.rev || 0) + 1;
        st.playTime = Math.round(st.playTime || 0);
        return JSON.parse(JSON.stringify(st));
    }
    
    // manual：メニューから / auto：イベントの自動セーブ（小さく知らせる）
    save(manual = false, auto = false) {
        if (!this.state) return false;
        const snap = this.snapshot();
        const A = window.Account;
        let ok = false;
        if (A && A.loggedIn && A.update) ok = A.update({ t: 'story', story: snap });
        if (!ok) { try { localStorage.setItem('hoshinoko.story.guest', JSON.stringify(snap)); ok = true; } catch (e) { /* 保存できない端末 */ } }
        if (auto && ok) this.ui.toast('オートセーブしました', 1.6);
        return ok;
    }
    
    // ---------- メニュー（一時停止） ----------
    // game.js の togglePause から（Esc・P・右上の ‖ ボタン）
    // force：true＝開く / false＝閉じる / 省略＝切りかえ
    // mode：'bag'（左下のバッグ・I キー）/ 'quest'（左上のクエスト・一時停止のクエスト）/ 'pause'（右上の ‖・Esc・P。省略した時もこれ）
    // tab：開く中身（クエストのメニューは 'qcat:main' など）
    toggleMenu(force, mode, tab) {
        const game = this.game, ui = this.ui;
        if (ui._logFromMenu && ui.logOpen) {
            // メニューから開いた会話ログ：閉じてメニューに戻る
            ui._logFromMenu = false;
            ui.openLog(false);
            ui.showMenu(true, 'pause', null);
            game.input.resetAll();
            return;
        }
        if (this.isFrozen && !game.paused) return;
        if (ui.menuOpen) {
            // 開いている時：別の種類を頼まれたら切りかえる・中身を頼まれたら開く
            if (force === true || (mode && mode !== ui.menuMode)) {
                if (force === false) return this.closeMenu();
                ui.showMenu(true, mode || ui.menuMode, tab);
                playSE('ui_select');
                game.input.resetAll();
                return;
            }
            // 一時停止のメニューで中の画面（クエストなど）を開いている時の Esc：最初の画面に戻る
            if (force === undefined && !mode && ui.menuMode === 'pause' && ui.menuTab) { ui.openTab(null); playSE('ui_cancel'); return; }
            this.closeMenu();
            return;
        }
        if (force === false) return;
        game.paused = true;
        if (window.soundManager) soundManager.setDuck(true);
        playSE('ui_pause');
        ui.showMenu(true, mode || 'pause', tab);
        game.input.resetAll();
    }
    
    closeMenu() {
        const game = this.game;
        if (!this.ui.menuOpen) return;
        game.paused = false;
        if (window.soundManager) soundManager.setDuck(false);
        playSE('ui_pause');
        this.ui.showMenu(false);
        game.pauseNav = null;
        game.input.resetAll();
    }
    
    // ---------- 描く ----------
    // キャラと一緒に奥行きの順で描く物（人・薬草）
    getDepthDrawables() {
        const out = [];
        for (const a of this.allActors()) if (!a.hidden) out.push({ sortY: a.position.y + a.drawSize * 0.36, draw: (ctx, cam) => a.draw(ctx, cam) });
        for (const o of (this.map.def.objects || [])) {
            if (o.k !== 'herb' && o.k !== 'berry') continue;
            if (this.state.taken[`${this.map.id}:${o.id}`] || !this.cond(o.when)) continue;
            out.push({ sortY: o.y, draw: (ctx, cam) => this.drawNode(ctx, cam, o) });
        }
        return out;
    }
    
    drawNode(ctx, cam, o) {
        const x = Math.round(o.x - cam.x), y = Math.round(o.y - cam.y);
        const img = StoryAssets.get(`props.${o.k}`);
        if (img) { ctx.drawImage(img, x - 24, y - 44, 48, 48); return; }
        const t = this.time + o.x * 0.01;
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(x, y, 16, 5, 0, 0, Math.PI * 2); ctx.fill();
        if (o.k === 'herb') {
            ctx.fillStyle = '#3e8a3a';
            for (let i = 0; i < 5; i++) { ctx.save(); ctx.translate(x, y - 2); ctx.rotate(-1 + i * 0.5 + Math.sin(t * 2 + i) * 0.06); ctx.beginPath(); ctx.ellipse(0, -12, 5, 13, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
            ctx.fillStyle = '#9af08a';
            for (let i = 0; i < 5; i++) { ctx.save(); ctx.translate(x, y - 2); ctx.rotate(-1 + i * 0.5 + Math.sin(t * 2 + i) * 0.06); ctx.beginPath(); ctx.ellipse(-1, -14, 2, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
        } else {
            ctx.fillStyle = '#3e7a32'; ctx.beginPath(); ctx.arc(x, y - 12, 16, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#e0405a'; for (const [dx, dy] of [[-6, -14], [5, -18], [7, -8], [-3, -6]]) { ctx.beginPath(); ctx.arc(x + dx, y + dy, 3.5, 0, Math.PI * 2); ctx.fill(); }
        }
        // 光（見つけやすいように）
        const a = 0.35 + 0.25 * Math.sin(t * 3);
        const g = ctx.createRadialGradient(x, y - 14, 2, x, y - 14, 34);
        g.addColorStop(0, `rgba(220, 255, 200, ${a})`); g.addColorStop(1, 'rgba(220, 255, 200, 0)');
        ctx.fillStyle = g; ctx.fillRect(x - 34, y - 48, 68, 68);
        ctx.fillStyle = `rgba(255, 255, 230, ${0.6 + 0.4 * Math.sin(t * 5)})`;
        ctx.fillRect(x + Math.sin(t * 1.7) * 12, y - 30 + Math.cos(t * 2.1) * 6, 3, 3);
        ctx.restore();
    }
    
    drawGround(ctx, cam) {
        // 古い魔法陣・光る花がうすく光る
        for (const t of this.map.terrain) {
            if (t.t === 'magic_circle') {
                const a = 0.18 + 0.12 * Math.sin(this.time * 1.5);
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                ctx.translate(t.x - cam.x, t.y - cam.y); ctx.scale(1, 0.55);
                const g = ctx.createRadialGradient(0, 0, 10, 0, 0, t.r * 1.1);
                g.addColorStop(0, `rgba(150, 200, 255, ${a})`); g.addColorStop(1, 'rgba(150, 200, 255, 0)');
                ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, t.r * 1.1, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
            }
        }
    }
    
    drawWorld(ctx, cam) {
        const t = this.time;
        // 煙突のけむり・暖炉の火
        for (const p of this.map.props) {
            if (p.k === 'house' && p.chimney && this.map.state === 'day') {
                const x = p.x + (p.w || 240) * 0.22 + 13 - cam.x, y = p.y - (p.h || 210) - 22 - cam.y;
                for (let i = 0; i < 3; i++) {
                    const k = ((t * 0.35 + i / 3) % 1);
                    ctx.fillStyle = `rgba(240, 240, 240, ${0.35 * (1 - k)})`;
                    ctx.beginPath(); ctx.arc(x + Math.sin(k * 5 + p.x) * 8, y - k * 70, 7 + k * 12, 0, Math.PI * 2); ctx.fill();
                }
            }
            if (p.k === 'fireplace' && this.map.state === 'normal') {
                const x = p.x - cam.x, y = p.y - 26 - cam.y;
                const f = 1 + Math.sin(t * 12) * 0.1 + Math.sin(t * 7.3) * 0.08;
                ctx.fillStyle = '#ff8a2a'; ctx.beginPath(); ctx.ellipse(x, y - 10 * f, 22, 26 * f, 0, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#ffd860'; ctx.beginPath(); ctx.ellipse(x, y - 4 * f, 12, 16 * f, 0, 0, Math.PI * 2); ctx.fill();
            }
        }
        // 月光蝶・光の粒（ツインムーンの森）
        const fx = this.map.def.fx;
        if (fx) this.drawForestFx(ctx, cam, fx);
        // 調べられる物の印・人の名前
        const F = this.focus;
        if (F && !this.runner) {
            const x = F.x - cam.x, y = (F.kind === 'npc' ? F.ref.position.y - 84 : F.y - 70) - cam.y + Math.sin(t * 5) * 4;
            ctx.save();
            ctx.fillStyle = '#ffe9a0'; ctx.strokeStyle = '#3a2412'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(x - 9, y - 10); ctx.lineTo(x + 9, y - 10); ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); ctx.stroke();
            if (F.kind === 'npc') {
                const def = StoryData.char(F.ref.charId) || {};
                ctx.font = 'bold 16px "DotGothic16", sans-serif'; ctx.textAlign = 'center';
                ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10, 6, 20, 0.9)'; ctx.strokeText(def.name || '', x, y - 18);
                ctx.fillStyle = '#ffe9a0'; ctx.fillText(def.name || '', x, y - 18);
            }
            ctx.restore();
        }
        // 報告できる人の上の「！」
        if (!this.runner) for (const a of this.actors) {
            if (a.hidden || !a.npc) continue;
            const has = Object.entries(this.state.quests).some(([id, q]) => { const d = StoryData.quest(id); return q.s === 'reportable' && d && d.report === a.npc.id; });
            if (!has) continue;
            const x = a.position.x - cam.x, y = a.position.y - 86 - cam.y + Math.sin(t * 4) * 3;
            ctx.save(); ctx.font = 'bold 28px sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#3a2412'; ctx.strokeText('！', x, y); ctx.fillStyle = '#ffd040'; ctx.fillText('！', x, y); ctx.restore();
        }
        // 気持ちの印（！・？・…）
        const em = [...this.allActors().map(a => [a.emote, a.position]), [this.playerEmote && this.playerEmote.emote, this.game.player.position]];
        for (const [e, pos] of em) {
            if (!e) continue;
            const k = Math.min(1, e.t * 6);
            const x = pos.x - cam.x + 28, y = pos.y - 70 - cam.y - k * 8;
            ctx.save();
            ctx.globalAlpha = e.t > 1.3 ? Math.max(0, (1.6 - e.t) / 0.3) : 1;
            ctx.fillStyle = '#fffdf2'; ctx.strokeStyle = '#3a2412'; ctx.lineWidth = 2;
            StoryArt.roundRect(ctx, x - 18, y - 24, 36, 30, 8); ctx.fill(); ctx.stroke();
            ctx.fillStyle = e.icon === '!' ? '#d8384a' : '#3a2412';
            ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(e.icon, x, y - 9);
            ctx.restore();
        }
        // 小さなきらめき（摘んだ時）
        for (const f of this.fx) {
            if (f.kind !== 'sparkle') continue;
            const k = f.t / f.life;
            ctx.save(); ctx.globalAlpha = 1 - k; ctx.fillStyle = '#fff6b0';
            for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.fillRect(f.x - cam.x + Math.cos(a) * k * 30 - 2, f.y - cam.y + Math.sin(a) * k * 30 - 2 - k * 10, 4, 4); }
            ctx.restore();
        }
    }
    
    drawForestFx(ctx, cam, fx) {
        if (!this._bugs) {
            const rnd = storyRandom(7);
            const spots = this.map.terrain.filter(t => t.t === 'glowflowers');
            this._bugs = [];
            for (let i = 0; i < (fx.butterflies || 0); i++) { const s = spots[i % Math.max(1, spots.length)] || { x: 1200, y: 800, w: 200, h: 100 }; this._bugs.push({ x: s.x + rnd() * s.w, y: s.y + rnd() * s.h - 30, p: rnd() * 10, k: 'bug' }); }
            for (let i = 0; i < (fx.motes || 0); i++) this._bugs.push({ x: rnd() * this.map.W, y: rnd() * this.map.H, p: rnd() * 10, k: 'mote' });
            this._bugsFor = this.map;
        }
        if (this._bugsFor !== this.map) { this._bugs = null; return; }
        const t = this.time;
        for (const b of this._bugs) {
            const x = b.x + Math.sin(t * 0.6 + b.p) * 40 - cam.x, y = b.y + Math.cos(t * 0.8 + b.p * 1.3) * 22 - cam.y;
            if (x < -30 || y < -30 || x > ctx.canvas.width + 30 || y > ctx.canvas.height + 30) continue;
            if (b.k === 'bug') {
                const flap = Math.abs(Math.sin(t * 9 + b.p));
                ctx.fillStyle = 'rgba(200, 235, 255, 0.85)';
                ctx.beginPath(); ctx.ellipse(x - 4 * flap, y, 5 * flap + 1, 4, -0.4, 0, Math.PI * 2); ctx.fill();
                ctx.beginPath(); ctx.ellipse(x + 4 * flap, y, 5 * flap + 1, 4, 0.4, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, y - 2, 2, 5);
            } else {
                ctx.fillStyle = `rgba(210, 240, 255, ${0.3 + 0.3 * Math.sin(t * 2 + b.p)})`;
                ctx.fillRect(x, y, 3, 3);
            }
        }
    }
    
    // 画面全体に重ねる物：時間の明るさ（夕方・夜・明け方）→ 一枚絵 → 暗転
    drawScreen(ctx) {
        const W = ctx.canvas.width, H = ctx.canvas.height;
        if (this.map && !this.cg) this.drawLighting(ctx, W, H);
        if (this.cg && this.cg.id === 'dream') {
            this.drawDream(ctx, W, H);
        } else if (this.cg) {
            const img = StoryAssets.get(`cg.${this.cg.id}`) || StoryArt.cg(this.cg.id);
            const k = 1 + Math.min(1, this.cg.t / 14) * 0.05;   // ゆっくり寄る
            const a = Math.min(1, this.cg.t / 0.6);
            ctx.save();
            ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
            ctx.globalAlpha = a;
            const w = W * k, h = H * k;
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
            ctx.restore();
        }
        if (this.eyeOpen < 0.999) this.drawEyelids(ctx, W, H, this.eyeOpen);
        if (this.fadeA > 0) {
            ctx.save(); ctx.globalAlpha = Math.min(1, this.fadeA); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.restore();
        }
    }
    
    // まぶた（上と下から黒い影。開いている所は目の形。ふちはぼかす）
    drawEyelids(ctx, W, H, k) {
        ctx.save();
        ctx.fillStyle = '#000';
        if (k <= 0.001) { ctx.fillRect(0, 0, W, H); ctx.restore(); return; }
        const cy = H / 2, h = k * H * 0.62;   // まん中の開き（半分）
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 60;
        for (const s of [-1, 1]) {
            const edge = H * 0.5 * s;   // 上（-）・下（+）のはし
            ctx.beginPath();
            ctx.moveTo(-80, cy + edge * 2.2);
            ctx.lineTo(W + 80, cy + edge * 2.2);
            const side = h * (0.15 + 1.2 * k * k * k);   // 目じり（開くほど、はしも開く）
            ctx.lineTo(W + 80, cy + s * side);
            ctx.quadraticCurveTo(W / 2, cy + s * h * 2, -80, cy + s * side);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
        // ほとんど閉じている時は、全体も少し暗く
        if (k < 0.5) { ctx.save(); ctx.globalAlpha = (0.5 - k) * 1.2; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
    }
    
    // 序章の夢：主人公の目から見た、真っ暗な森。木の影と、ぼんやりにじむ明かりだけ（正式な絵 cg/dream.png があれば、それをぼかして使う）
    drawDream(ctx, W, H) {
        const t = this.cg.t;
        if (!this._dream) {
            // 木の影（下から上へのびる幹と、上の葉の影）を一度だけ描いて、何度かずらして重ねてぼかす
            const [c, g] = StoryArt.canvas(W + 200, H + 200);
            const rnd = storyRandom(404);
            const sky = g.createRadialGradient((W + 200) / 2, (H + 200) * 0.35, 20, (W + 200) / 2, (H + 200) * 0.35, (W + 200) * 0.7);
            sky.addColorStop(0, '#16223a'); sky.addColorStop(0.5, '#0a1020'); sky.addColorStop(1, '#03040a');
            g.fillStyle = sky; g.fillRect(0, 0, W + 200, H + 200);
            const shape = (gg) => {
                gg.fillStyle = '#020306';
                // 幹（下のはしから、まん中の上へ集まるように）
                for (let i = 0; i < 9; i++) {
                    const bx = (i / 8) * (W + 200), tx = (W + 200) / 2 + (bx - (W + 200) / 2) * 0.35, w = 40 + rnd() * 60;
                    gg.beginPath(); gg.moveTo(bx - w, H + 220); gg.lineTo(bx + w, H + 220); gg.lineTo(tx + w * 0.2, -40); gg.lineTo(tx - w * 0.2, -40); gg.closePath(); gg.fill();
                }
                // 葉の影（まわりを囲む）
                for (let i = 0; i < 46; i++) {
                    const a = rnd() * Math.PI * 2, d = 0.55 + rnd() * 0.5;
                    const x = (W + 200) / 2 + Math.cos(a) * (W + 200) * 0.55 * d, y = (H + 200) * 0.4 + Math.sin(a) * (H + 200) * 0.6 * d;
                    gg.beginPath(); gg.arc(x, y, 80 + rnd() * 140, 0, Math.PI * 2); gg.fill();
                }
            };
            const [s, sg] = StoryArt.canvas(W + 200, H + 200);
            shape(sg);
            for (let i = 0; i < 6; i++) { g.globalAlpha = 0.22; g.drawImage(s, Math.cos(i) * 14, Math.sin(i) * 14); }
            g.globalAlpha = 1;
            const lights = [];
            for (let i = 0; i < 26; i++) lights.push({ x: rnd(), y: 0.15 + rnd() * 0.8, r: 18 + rnd() * 46, p: rnd() * 9, warm: false });
            for (let i = 0; i < 6; i++) lights.push({ x: 0.1 + rnd() * 0.8, y: 0.62 + rnd() * 0.2, r: 26 + rnd() * 30, p: rnd() * 9, warm: true });
            this._dream = { c, lights };
        }
        const D = this._dream;
        ctx.save();
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
        // 少しゆれる（ぼんやりした目線）
        const sx = Math.sin(t * 0.37) * 18, sy = Math.cos(t * 0.29) * 12;
        const img = StoryAssets.get('cg.dream');
        const blur = 3 + 2 * Math.sin(t * 0.6);
        if ('filter' in ctx) ctx.filter = `blur(${blur.toFixed(1)}px)`;
        if (img) ctx.drawImage(img, -100 + sx, -100 + sy, W + 200, H + 200);
        else ctx.drawImage(D.c, -100 + sx, -100 + sy);
        if ('filter' in ctx) ctx.filter = 'none';
        // にじんだ明かり（青白い花の光・遠くの暖かい火）
        ctx.globalCompositeOperation = 'lighter';
        for (const L of D.lights) {
            const pulse = 0.55 + 0.45 * Math.sin(t * (L.warm ? 2.3 : 0.9) + L.p);
            const x = L.x * W + sx * 1.4 + Math.sin(t * 0.25 + L.p) * (L.warm ? 30 : 14), y = L.y * H + sy * 1.4 + Math.cos(t * 0.3 + L.p) * 10;
            const r = L.r * (1 + 0.12 * Math.sin(t + L.p));
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            const a = (L.warm ? 0.32 : 0.26) * pulse;
            g.addColorStop(0, L.warm ? `rgba(255, 170, 80, ${a})` : `rgba(170, 215, 255, ${a})`);
            g.addColorStop(0.45, L.warm ? `rgba(255, 120, 40, ${a * 0.5})` : `rgba(120, 170, 255, ${a * 0.45})`);
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
        ctx.globalCompositeOperation = 'source-over';
        // まわりを暗く
        const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.62);
        v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.92)');
        ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
        ctx.restore();
    }
    
    // ---------- 歩いた所だけ見える全体マップ（fog）----------
    // マップを StoryScene.FOG_CELL px の四角に分けて、主人公のまわり（fogRadius）に入った四角を「見た」にする
    // 見た四角は、セーブの explored（マップごとに、ビットを base64 にした文字）に残す
    initFog() {
        const def = this.map.def;
        this.fog = null;
        if (!def.fog) return;
        const C = StoryScene.FOG_CELL, cols = Math.ceil(this.map.W / C), rows = Math.ceil(this.map.H / C);
        const bits = new Uint8Array(Math.ceil(cols * rows / 8));
        const saved = this.state.explored && this.state.explored[this.map.id];
        if (saved) {
            try { const s = atob(saved); for (let i = 0; i < Math.min(s.length, bits.length); i++) bits[i] = s.charCodeAt(i); } catch (e) { /* こわれた物は使わない */ }
        }
        this.fog = { id: this.map.id, cols, rows, bits, canvas: null, dirty: true, changed: false };
        this.revealFog();
    }
    
    revealFog() {
        const F = this.fog, p = this.game.player;
        if (!F || !p || F.id !== (this.map && this.map.id) || !this.playerVisible) return;
        const C = StoryScene.FOG_CELL, R = this.map.def.fogRadius || StoryScene.FOG_RADIUS;
        const x0 = Math.max(0, Math.floor((p.position.x - R) / C)), x1 = Math.min(F.cols - 1, Math.floor((p.position.x + R) / C));
        const y0 = Math.max(0, Math.floor((p.position.y - R) / C)), y1 = Math.min(F.rows - 1, Math.floor((p.position.y + R) / C));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const i = y * F.cols + x;
            if (F.bits[i >> 3] & (1 << (i & 7))) continue;
            if (Math.hypot((x + 0.5) * C - p.position.x, (y + 0.5) * C - p.position.y) > R) continue;
            F.bits[i >> 3] |= 1 << (i & 7);
            F.dirty = true; F.changed = true;
        }
    }
    
    explored(x, y) {
        const F = this.fog;
        if (!F) return true;
        const C = StoryScene.FOG_CELL, cx = Math.floor(x / C), cy = Math.floor(y / C);
        if (cx < 0 || cy < 0 || cx >= F.cols || cy >= F.rows) return false;
        const i = cy * F.cols + cx;
        return !!(F.bits[i >> 3] & (1 << (i & 7)));
    }
    
    // セーブに入れる（マップを移る時・セーブの時）
    storeFog() {
        const F = this.fog;
        if (!F || !this.state) return;
        this.state.explored = this.state.explored || {};
        let s = '';
        for (const b of F.bits) s += String.fromCharCode(b);
        this.state.explored[F.id] = btoa(s);
        F.changed = false;
    }
    
    // minimap.js から：見ていない所を暗くする小さな絵（1マス＝1px。ぼかして伸ばすので、ふちがやわらかい）
    minimapFog(map) {
        const F = this.fog;
        if (!F || !this.map || map !== this.map || F.id !== this.map.id) return null;
        if (F.dirty || !F.canvas) {
            const [c, g] = F.canvas ? [F.canvas, F.canvas.getContext('2d')] : StoryArt.canvas(F.cols, F.rows);
            const img = g.createImageData(F.cols, F.rows);
            for (let i = 0; i < F.cols * F.rows; i++) {
                const seen = F.bits[i >> 3] & (1 << (i & 7));
                img.data[i * 4] = 8; img.data[i * 4 + 1] = 6; img.data[i * 4 + 2] = 20; img.data[i * 4 + 3] = seen ? 0 : 245;
            }
            g.putImageData(img, 0, 0);
            F.canvas = c;
            F.dirty = false;
        }
        return { canvas: F.canvas, cell: StoryScene.FOG_CELL };
    }
    
    drawLighting(ctx, W, H) {
        const st = this.map.state;
        const dark = { night: 'rgba(6, 10, 38, 0.78)', dusk: 'rgba(60, 22, 44, 0.40)', dawn: 'rgba(40, 40, 90, 0.30)', ransacked: 'rgba(26, 10, 26, 0.55)' }[st];
        if (!dark) return;
        if (!this.lightCanvas) { this.lightCanvas = document.createElement('canvas'); }
        const L = this.lightCanvas;
        if (L.width !== W || L.height !== H) { L.width = W; L.height = H; }
        const g = L.getContext('2d');
        g.globalCompositeOperation = 'source-over';
        g.clearRect(0, 0, W, H);
        g.fillStyle = dark; g.fillRect(0, 0, W, H);
        const cam = this.game.camera.position;
        const lights = [];
        const p = this.game.player;
        if (this.playerVisible) lights.push([p.position.x, p.position.y, st === 'night' ? 190 : 150, 0.85]);
        for (const pr of this.map.props) {
            if (pr.k === 'lamp') lights.push([pr.x, pr.y - 100, 150, 0.95]);
            if (pr.k === 'house' && st === 'night') lights.push([pr.x, pr.y - 50, 80, 0.45]);
            if (pr.k === 'great_tree') lights.push([pr.x, pr.y - 60, 300, 0.6]);
            if (pr.k === 'cave') lights.push([pr.x, pr.y - 50, 140, 0.7]);
        }
        for (const t of this.map.terrain) {
            if (t.t === 'glowflowers') lights.push([t.x + t.w / 2, t.y + t.h / 2, Math.max(t.w, t.h) * 0.9, 0.75]);
            if (t.t === 'magic_circle') lights.push([t.x, t.y, t.r * 1.6, 0.6]);
        }
        if (this.map.def.room) { const R = this.map.def.room; lights.push([R.x + 175, R.y - 60, 260, 0.6]); lights.push([R.x + R.w - 255, R.y - 60, 260, 0.6]); }
        for (const a of this.allActors()) if (!a.hidden && a.def.look && a.def.look.torch) lights.push([a.position.x + 20, a.position.y - 24, 200, 1]);
        for (const a of this.allActors()) if (!a.hidden && a.def.kind === 'star') lights.push([a.position.x, a.position.y, 120, 0.5]);
        g.globalCompositeOperation = 'destination-out';
        for (const [x, y, r, s] of lights) {
            const sx = x - cam.x, sy = y - cam.y;
            if (sx < -r || sy < -r || sx > W + r || sy > H + r) continue;
            const gr = g.createRadialGradient(sx, sy, 0, sx, sy, r);
            gr.addColorStop(0, `rgba(0,0,0,${s})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = gr; g.fillRect(sx - r, sy - r, r * 2, r * 2);
        }
        ctx.drawImage(L, 0, 0);
        // 夕方は少し赤く、明け方は少し桃色に
        if (st === 'dusk') { ctx.save(); ctx.fillStyle = 'rgba(255, 120, 50, 0.16)'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
        if (st === 'dawn') { ctx.save(); ctx.fillStyle = 'rgba(255, 190, 170, 0.12)'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
    }
}

StoryScene.FOG_CELL = 80;     // 歩いた所を覚える四角の大きさ（px）
StoryScene.FOG_RADIUS = 330;  // 主人公のまわりの、見えるようになる広さ（px。maps.json の fogRadius で変えられる）
StoryScene.DAY_SEC = 20 * 60; // ゲームの中の1日＝遊んだ時間で 20 分（メニュー・設定を開いている間は進まない）。ベッドで休んでも次の日

window.StoryScene = StoryScene;
window.StoryRunner = StoryRunner;
