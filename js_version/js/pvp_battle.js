// PvP（2〜4人の対戦）。星の酒場の PvP の扉 → 対戦の設定（席・個人戦/チーム戦・ステージ・制限時間・何点先取）→ 準備画面（装備）→ 対戦
//
// しくみ（みんな同じ立場。ラウンドの点・時間切れ・終わりだけは「審判」が決めて送る）
//   ほかの人の主人公は PvpOpponent（Enemy を受けつぐ）。敵の人は「敵」として置くので、ナイフ・魔法・ターゲットは今のしくみのまま使える
//   チーム戦の味方は「敵」に入れない（ねらえない・当たらない）。姿と名前だけ出す
//   当たったかは、攻撃した人の画面で決める（PvpOpponent.takeDamage）。だれに当てたか付きで送る（'v' の h）
//   当てられた人は、自分の画面に相手の攻撃が見えてから少しして（HIT_GRACE_MS）自分に当てる
//     その間は足元が赤く光る（敵の攻撃の予告と同じ）。回避が間に合えばよけられて、ジャスト回避になる（スロー・無敵）
//     本当に減った数を送り返す（a）→ みんなの画面で、当てられた人の上に数字が出る（当てた人には「回避！」も）
//   ラウンド制：個人戦は最後まで残った人、チーム戦は残ったチームが1点。先に「何点先取」の点を取った人（チーム）の勝ち
//     2人の個人戦は、今までの1対1と同じ（相手を倒すと1点。相打ちはどちらにも点なし）
//   審判：戦いの参加の順でいちばん前の、まだつながっている人（ふつうはリーダー）。ラウンドの点（rk）と終わり（e）を送る
//   制限時間（ラウンドの間の休みは数えない）が来たら、点の多い方の勝ち。同じ点なら HP の割合（チームは平均）が多い方。同じなら引き分け
//   離脱した人（'x'）・何も届かなくなった人（LOST_MS）は、その戦いから外す。残ったのが1人（1チーム）だけになったら、その勝ち
//   結果はサーバー（hk_mp_finish）に知らせる。PvP に報酬はない
//
// 通信：Realtime のチャンネル hoshinoko-party-<パーティーの id>（協力プレイと同じ）。'v' を 1秒に PvpBattle.TICK_HZ[人数] 回
class PvpBattle {
    constructor(game, tavern, party, pid) {
        this.game = game;
        this.tavern = tavern;
        this.party = party;
        this.battle = party.battle;
        this.pid = pid;
        this.host = !!party.battle.host_is_me;
        this.field = String(this.battle.boss || '').replace(/^pvp:/, '') || party.field || 'arena';
        if (!PvpBattle.FIELDS[this.field]) this.field = 'arena';
        // 対戦の形（個人戦 / チーム戦）と、みんなの席（チーム）
        this.mode = party.mode === 'team' ? 'team' : 'ffa';
        this.roster = PvpBattle.makeRoster(this.battle.members, party.members, this.mode);
        this.me = this.roster.find(r => r.pid === pid) || { pid, name: Account.playerName, gender: Account.gender, seat: 1, team: 'A', side: pid };
        this.others = this.roster.filter(r => r.pid !== pid);
        this.sides = [...new Set(this.roster.map(r => r.side))];
        const n = this.roster.length;
        this.hz = PvpBattle.TICK_HZ[n] || PvpBattle.TICK_HZ[4];
        this.interp = Math.max(PvpBattle.INTERP_MS, Math.round(1000 / this.hz) + 60);
        // 対戦の設定（酒場の対戦の設定の画面でリーダーが決めた物。始まった後は、ホスト＝リーダーの物にそろえる）
        this.setRule(PvpBattle.ruleFor(tavern, party));
        this.state = 'intro';    // 'intro'（カウントダウン） / 'fight' / 'ko'（ラウンドの間） / 'victory' / 'defeat' / 'draw'
        this.round = 1;
        this.points = new Map(this.sides.map(s => [s, 0]));   // 人（チーム）ごとの点
        this.myKo = 0;           // 自分が倒れたラウンド
        this.koRound = new Map();   // pid → 倒れたラウンド（届いた）
        this.left = new Set();      // 戦いから離脱した人
        this.lastSeen = new Map();  // pid → 最後に届いた時刻
        this.opps = new Map();      // pid → PvpOpponent（自分以外の全員。味方も）
        this.koMsg = null;          // 審判：ラウンドの点（送る）
        this.koFor = 0;             // K.O. を出したラウンド
        this.winner = null;
        this.breakT = 0;
        this.deadT = 0;
        this.claims = [];        // 相手に当てた分（送る）
        this.acks = [];          // 当てられた分の、本当に減った数（送る）
        this.casts = [];         // 撃った魔法（ほかの人の画面にも見た目だけ出す）
        this.pending = [];       // 届いた、当てられた分（相手の攻撃が見えてから当てる）
        this.castQ = [];         // 届いたほかの人の魔法（その人の動きに合わせて出す）
        this.pops = [];          // 「回避！」などの文字
        this.seq = 0;
        this.sendT = 0;
        this.atkSeq = 0;
        this.atkAng = 0;
        this.time = 0;
        this.trail = 1;
        this.resultTimer = 0;
        this.ui = PvpBattle.getUI();
        const now = performance.now();
        for (const r of this.others) this.lastSeen.set(r.pid, now);
        // 開始の時刻をサーバーの戦いの始まりにそろえる（みんなのカウントダウンが同じ時に終わるように）
        const elapsed = Number(this.battle.elapsed) || 0;
        this.goAt = now + Math.max(1.2, PvpBattle.COUNTDOWN - elapsed) * 1000;
    }
    
    // 戦いの参加者（参加の順）。席（1〜4）のない人・同じ席の人は、空いている席へ。チーム：席 1・2 = 'A'（赤）/ 3・4 = 'B'（青）
    //   side：点を数える単位（個人戦はその人の pid・チーム戦はチーム）
    static makeRoster(ids, members, mode) {
        const used = new Set();
        const list = (ids || []).map((id) => {
            const m = (members || []).find(x => x.pid === id) || { pid: id, name: '？', gender: 'male' };
            let seat = Number(m.seat);
            if (!(seat >= 1 && seat <= 4) || used.has(seat)) seat = 0;
            if (seat) used.add(seat);
            return { pid: id, name: m.name || '？', gender: m.gender === 'female' ? 'female' : 'male', seat };
        });
        for (const r of list) {
            if (r.seat) continue;
            for (let s = 1; s <= 4; s++) if (!used.has(s)) { r.seat = s; used.add(s); break; }
        }
        for (const r of list) { r.team = r.seat <= 2 ? 'A' : 'B'; r.side = mode === 'team' ? r.team : r.pid; }
        return list;
    }
    // 全体マップの星・名前の色の番号（個人戦は席の色・チーム戦はチームの色）
    static slotOf(r, mode) { return mode === 'team' ? (r.team === 'A' ? 0 : 1) : Math.max(0, (r.seat || 1) - 1); }
    static colorOf(r, mode) { return PvpBattle.SEAT_COLORS[PvpBattle.slotOf(r, mode) % 4]; }
    // 最初の場所（フィールドのまん中から）。個人戦：左・右・上・下 / チーム戦：赤チームが左・青チームが右
    static spawnOffset(r, mode) {
        const T = { 1: [-230, -75], 2: [-230, 75], 3: [230, -75], 4: [230, 75] };
        const F = { 1: [-230, 0], 2: [230, 0], 3: [0, -175], 4: [0, 175] };
        return (mode === 'team' ? T : F)[r.seat] || [0, 0];
    }
    static spawnDir(r, mode) {
        const [x, y] = PvpBattle.spawnOffset(r, mode);
        return Math.abs(x) >= Math.abs(y) ? (x < 0 ? 'right' : 'left') : (y < 0 ? 'down' : 'up');
    }
    static modeText(mode, n) { return mode === 'team' ? 'チーム戦' : n === 2 ? '個人戦（1対1）' : `個人戦（${n}人のバトルロイヤル）`; }
    
    // この パーティーの対戦の設定（tavern.js の pvpCfg）。なければ初めの値
    static ruleFor(tavern, party) {
        const c = tavern && tavern.pvpCfg;
        return PvpBattle.normRule(c && party && c.p === party.id ? c : null);
    }
    static normRule(c) {
        const D = PvpBattle.DEFAULT_RULE;
        const tm = c && PvpBattle.RULE_TIMES.includes(Number(c.tm)) ? Number(c.tm) : D.tm;
        const pt = c && PvpBattle.RULE_POINTS.includes(Number(c.pt)) ? Number(c.pt) : D.pt;
        return { tm, pt };
    }
    static ruleText(r) { return `${r.tm}分・${r.pt}点先取`; }
    setRule(r) {
        this.rule = PvpBattle.normRule(r);
        this.timeLimit = this.rule.tm * 60;
        this.winPoints = this.rule.pt;
    }
    
    // ステージの全体の絵（対戦の設定の画面のステージの選択）：本当のマップを1回だけ描いて小さくする（画像の data URL。作れない時は ''）
    static stageImage(field) {
        const C = PvpBattle._stage || (PvpBattle._stage = {});
        if (C[field] !== undefined) return C[field];
        C[field] = '';
        try {
            const map = field === 'ruins' ? new RuinsMap(createRuinsMapData())
                : field === 'battlefield' ? new BattlefieldMap(createBattlefieldMapData()) : new ArenaMap(createArenaMapData());
            const W = map.width * map.tileSize, H = map.height * map.tileSize;
            const big = document.createElement('canvas');
            big.width = W; big.height = H;
            const g = big.getContext('2d');
            const cam = new Vector2(0, 0);
            map.draw(g, cam);
            const items = map.getDepthDrawables ? map.getDepthDrawables(null) : [];
            items.sort((a, b) => a.sortY - b.sortY);
            for (const it of items) it.draw(g, cam);
            if (map.drawAbove) map.drawAbove(g, cam);
            // 2回に分けて小さくする（細かい模様がざらつかないように）
            let src = big;
            const target = PvpBattle.STAGE_IMG_W;
            while (src.width / 2 > target) {
                const mid = document.createElement('canvas');
                mid.width = Math.round(src.width / 2); mid.height = Math.round(src.height / 2);
                const mg = mid.getContext('2d');
                mg.imageSmoothingQuality = 'high';
                mg.drawImage(src, 0, 0, mid.width, mid.height);
                if (src !== big) src.width = src.height = 0;
                src = mid;
            }
            const out = document.createElement('canvas');
            out.width = target; out.height = Math.round(target * H / W);
            const og = out.getContext('2d');
            og.imageSmoothingQuality = 'high';
            og.drawImage(src, 0, 0, out.width, out.height);
            C[field] = out.toDataURL('image/jpeg', 0.86);
            big.width = big.height = 0;
        } catch (e) {
            console.warn('ステージの絵を作れませんでした:', field, e);
        }
        return C[field];
    }
    
    static getUI() {
        const $ = (id) => document.getElementById(id);
        return {
            hud: $('pvp-hud'), meName: $('pvh-me-name'), meFill: $('pvh-me-fill'), meHp: $('pvh-me-hp'),
            opName: $('pvh-op-name'), opFill: $('pvh-op-fill'), opHp: $('pvh-op-hp'), opTrail: $('pvh-op-trail'),
            timer: $('pvh-timer'), field: $('pvh-field'), round: $('pvh-round'), board: $('pvh-board'),
            plMe: $('pvh-pl-me'), plOp: $('pvh-pl-op'), ptsMe: $('pvh-pts-me'), ptsOp: $('pvh-pts-op'),
            banner: $('battle-banner'), bannerMain: $('battle-banner-main'), bannerSub: $('battle-banner-sub'), count: $('battle-countdown'),
            result: $('pvp-result'), rTitle: $('pvr-title'), rSub: $('pvr-sub'), rStats: $('pvr-stats'), rBack: $('pvr-back')
        };
    }
    
    get isOver() { return this.state === 'victory' || this.state === 'defeat' || this.state === 'draw'; }
    // カウントダウン中・ラウンドの間は、だれも動かない
    get isFrozen() { return this.state === 'intro' || this.state === 'ko'; }
    get isCinematic() { return false; }
    // 2人の個人戦（今までの1対1の表示を使う）
    get isDuel() { return this.mode === 'ffa' && this.roster.length === 2; }
    get other() { return this.others[0] || { pid: '', name: '？' }; }
    get opp() { return this.opps.get(this.other.pid) || null; }
    get mySide() { return this.me.side; }
    sideOf(pid) { const r = this.roster.find(x => x.pid === pid); return r ? r.side : null; }
    isAlly(pid) { return this.mode === 'team' && pid !== this.pid && this.sideOf(pid) === this.me.side; }
    pts(side) { return this.points.get(side) || 0; }
    pointsArr() { return this.sides.map(s => [s, this.pts(s)]); }
    // 離脱した・通信が切れた（lostOk = false：切れたかは見ない）
    gone(pid, lostOk = true) {
        if (pid === this.pid) return false;
        if (this.left.has(pid)) return true;
        return lostOk && performance.now() - (this.lastSeen.get(pid) || 0) > PvpBattle.LOST_MS;
    }
    // このラウンドで、まだ立っている（自分は HP・ほかの人は届いた「倒れた」で決める）
    standing(pid) {
        if (pid === this.pid) return !this.game.player.isDead() && this.myKo !== this.round;
        return !this.gone(pid) && this.koRound.get(pid) !== this.round;
    }
    // 審判：参加の順でいちばん前の、まだいる人
    get referee() { const r = this.roster.find(x => !this.gone(x.pid)); return r ? r.pid : this.pid; }
    get isReferee() { return this.referee === this.pid; }
    sideName(side) {
        if (this.mode === 'team') return PvpBattle.TEAM_NAMES[side] || '？';
        if (side === this.pid) return 'あなた';
        const r = this.roster.find(x => x.pid === side);
        return r ? r.name : '？';
    }
    // 点の文字（1対1：自分 - 相手 / チーム戦：味方 - 相手 / 個人戦：みんなの点）
    pointsText() {
        if (this.isDuel) return `${this.pts(this.me.side)} - ${this.pts(this.other.side)}`;
        if (this.mode === 'team') {
            const theirs = this.sides.find(s => s !== this.me.side);
            return `味方 ${this.pts(this.me.side)} - ${theirs ? this.pts(theirs) : 0} 相手`;
        }
        return this.sides.map(s => `${this.sideName(s)} ${this.pts(s)}`).join('・');
    }
    // HP の割合（0〜1）
    hpRate(pid) {
        if (pid === this.pid) { const p = this.game.player; return p.maxHP ? Math.max(0, p.currentHP) / p.maxHP : 0; }
        const o = this.opps.get(pid);
        return o && o.maxHP ? Math.max(0, o.currentHP) / o.maxHP : 0;
    }
    
    // ---------- 始める・やめる ----------
    begin() {
        const game = this.game;
        this.channel = Net.join(`hoshinoko-party-${this.party.id}`, this.pid, { s: this.pid, n: this.me.name || '' }, {
            v: (m) => this.onRemote(m),
            x: (m) => this.onBye(m)       // 戦いから離脱した人（forfeit）
        });
        game.startPvpBattle(this);
        // 対戦開始を押した人：酒場の人に「対戦している」と知らせる（観戦できるように。watch.js）
        if (this.host && window.WatchBeacon && this.tavern) {
            const start = this.goAt - PvpBattle.COUNTDOWN * 1000;
            this.beacon = new WatchBeacon(this.tavern, () => ({
                p: this.party.id, b: this.battle.id, k: 'pvp', f: this.field, h: this.pid, md: this.mode,
                m: this.roster.map(r => [r.pid, r.name || '', r.gender, r.seat]),
                at: Math.round((performance.now() - start) / 1000), cf: [this.rule.tm, this.rule.pt]
            }));
        }
    }
    
    stopBeacon() {
        if (this.beacon) this.beacon.stop();
        this.beacon = null;
    }
    
    // game.startPvpBattle から：フィールドと主人公を置いた後
    attach() {
        const game = this.game, map = game.map;
        const p = game.player;
        p.setLevel(PvpBattle.LEVEL);
        p.levelLocked = true;
        const w = map.width * map.tileSize, h = map.height * map.tileSize;
        this.center = map.layers && map.layers.pvpCenter ? new Vector2(map.layers.pvpCenter.x, map.layers.pvpCenter.y) : this.fieldCenter(map, w, h);
        const c = this.center;
        this.placeMe();
        // ほかの人：敵の人は「敵」に入れる（ねらえる・当たる）。チーム戦の味方は入れない（姿だけ。getDepthDrawables で描く）
        for (const r of this.others) {
            const pos = map.findFreeSpot(c.add(new Vector2(...PvpBattle.spawnOffset(r, this.mode))), p.getFootBox(), 200);
            const o = new PvpOpponent(this, pos, r.gender, r.name || '？');
            o.pid = r.pid;
            o.ally = this.isAlly(r.pid);
            o.color = PvpBattle.colorOf(r, this.mode);
            o.puppet.direction = PvpBattle.spawnDir(r, this.mode);
            o.map = map;
            this.opps.set(r.pid, o);
            if (!o.ally) game.enemySpawner.enemies.push(o);
        }
        game.camera.snapToTarget();
        this.showHud();
        const sub = `${PvpBattle.FIELDS[this.field].name}　─　${PvpBattle.ruleText(this.rule)}`;
        if (this.isDuel) this.showBanner(`VS ${this.other.name || '？'}`, sub, 'boss');
        else if (this.mode === 'team') this.showBanner('チーム戦', `あなたは${PvpBattle.TEAM_NAMES[this.me.team]}　─　${sub}`, 'boss');
        else this.showBanner(`バトルロイヤル ${this.roster.length}人`, sub, 'boss');
        playBGM('bgm_boss');
    }
    
    // 自分の主人公を最初の場所へ
    placeMe() {
        const map = this.game.map, p = this.game.player;
        p.position = map.findFreeSpot(this.center.add(new Vector2(...PvpBattle.spawnOffset(this.me, this.mode))), p.getFootBox(), 200);
        p.direction = PvpBattle.spawnDir(this.me, this.mode);
    }
    
    // フィールドの、ふつうの出てくる所とまん中の間（壁や門の近くにならないように）
    fieldCenter(map, w, h) {
        const s = map.getPlayerSpawn();
        return new Vector2(w / 2, (s.y + h / 2) / 2);
    }
    
    stop() {
        if (this.stopBeacon) this.stopBeacon();
        if (this.channel) this.channel.leave();
        this.channel = null;
        if (this.ui.hud) this.ui.hud.classList.remove('show');
        if (this.ui.result) this.ui.result.classList.remove('show');
        document.body.classList.remove('battle-result-open');
        this.showCount('');
        if (this.ui.banner) this.ui.banner.className = '';
        document.body.dataset.battle = '';
        document.body.dataset.coop = '';
        document.body.dataset.waves = '';
    }
    
    // ---------- 毎フレーム（game.js が呼ぶ） ----------
    update(dt) {
        const now = performance.now();
        // チーム戦の味方は「敵」に入っていないので、ここで動かす
        for (const o of this.opps.values()) if (o.ally) o.update(dt);
        if (!this.isOver) this.checkPresent();
        if (this.state === 'intro') {
            const left = (this.goAt - now) / 1000;
            if (left <= 0) { this.state = 'fight'; this.showCount('GO!', true); playSE('battle_start'); setTimeout(() => { if (this.state === 'fight') this.showCount(''); }, 700); }
            else if (left <= 3) this.showCount(String(Math.ceil(left)));
        } else if (this.state === 'fight') {
            this.time += dt;
            this.applyIncoming(now);
            if (this.isReferee) this.judgeRound();
            // 時間切れ：審判が決めて送る（届かない時は、それぞれ決める）
            if (this.state === 'fight' && this.time >= this.timeLimit && (this.isReferee || this.time >= this.timeLimit + 3)) this.timeUp();
        } else if (this.state === 'ko') {
            this.breakT -= dt;
            if (this.breakT <= 0) this.endRound();
        } else if (this.isOver && this.resultTimer > 0) {
            this.resultTimer -= dt;
            if (this.resultTimer <= 0) this.showResult();
        }
        this.updateCamera(dt);
        // ほかの人の魔法：その人の動き（少し前の様子）に合わせて出す
        if (this.castQ.length && !this.isOver) {
            const ready = this.castQ.filter(c => c.due <= now);
            if (ready.length) { this.castQ = this.castQ.filter(c => c.due > now); this.showRemoteCasts(ready.map(c => c.c)); }
        }
        for (const p of this.pops) p.t += dt;
        this.pops = this.pops.filter(p => p.t < 0.9);
        this.sendT += dt;
        if (this.sendT >= 1 / this.hz) { this.sendT = 0; this.sendTick(); }
        this.updateHud(dt);
    }
    
    // 残っている人（チーム）が1つだけ：その勝ち（ほかの人がみんな離脱した・通信が切れた）
    // 最初のカウントダウンの間は、通信が切れたかは見ない（読みこみが遅い人がいるので）
    checkPresent() {
        const lostOk = !(this.state === 'intro' && this.round === 1);
        const present = this.sides.filter(s => this.roster.some(r => r.side === s && !this.gone(r.pid, lostOk)));
        if (present.length > 1) return;
        const anyLeft = this.others.some(r => this.left.has(r.pid));
        this.finish(present[0] || this.mySide, anyLeft ? '相手が離脱しました' : '相手の通信が切れました', 'l');
    }
    
    // 審判：立っている人（チーム）が1つ以下になったら、ラウンドの点を決める
    judgeRound() {
        const alive = this.sides.filter(s => this.roster.some(r => r.side === s && this.standing(r.pid)));
        if (alive.length > 1) return;
        const w = alive[0] || '';
        if (w) this.points.set(w, this.pts(w) + 1);
        this.koMsg = { r: this.round, w, p: this.pointsArr() };
        this.startBreak(w);
    }
    
    // 自分が倒れた：少しして、まだ立っている人（味方から）を映す
    updateCamera(dt) {
        const cam = this.game.camera, p = this.game.player;
        if (this.state !== 'fight' || !p.isDead()) { this.deadT = 0; if (cam.target !== p && !this.isOver) cam.follow(p); return; }
        this.deadT += dt;
        if (this.deadT < 1) return;
        const pick = [...this.opps.values()].filter(o => this.standing(o.pid)).sort((a, b) => (b.ally ? 1 : 0) - (a.ally ? 1 : 0))[0];
        if (pick && cam.target !== pick.puppet) cam.follow(pick.puppet);
    }
    
    // 届いた、当てられた分：攻撃が自分の画面に見えた後、時間が来た物を当てる
    // 回避中・ジャスト回避の無敵中なら 0（回避中ならジャスト回避が決まる。game.js の consumeJustDodge）
    applyIncoming(now) {
        if (!this.pending.length) return;
        const p = this.game.player;
        const due = this.pending.filter(x => x.due <= now);
        if (!due.length) return;
        this.pending = this.pending.filter(x => x.due > now);
        for (const { h, from } of due) {
            const [id, dmg, x, y, ult] = h;
            const d = Math.max(0, Math.min(PvpBattle.MAX_HIT, Number(dmg) || 0));
            const before = p.currentHP;
            const dodge = p.isDodging || (p.isGuarded && p.isGuarded());
            const got = p.isDead() ? 0 : p.takeDamage(d, new Vector2(Number(x) || p.position.x, Number(y) || p.position.y), ult ? { ult: true } : null);
            const real = Math.max(0, Math.round(before - p.currentHP)) || (got > 0 ? Math.round(got) : 0);
            this.acks.push([id, real, real <= 0 && dodge ? 1 : 0, from]);
        }
    }
    
    timeUp() {
        if (this.isOver || this.state !== 'fight') return;
        const max = Math.max(...this.sides.map(s => this.pts(s)));
        let top = this.sides.filter(s => this.pts(s) === max);
        if (top.length > 1) {
            // 同じ点：HP の割合（チームは、まだいる人の平均）
            const hp = (s) => { const ms = this.roster.filter(r => r.side === s && !this.gone(r.pid)); return ms.length ? ms.reduce((a, r) => a + this.hpRate(r.pid), 0) / ms.length : 0; };
            const best = Math.max(...top.map(hp));
            top = top.filter(s => Math.abs(hp(s) - best) < 0.005);
        }
        this.finish(top.length === 1 ? top[0] : 'd', '時間切れ', 't');
    }
    
    // 自分の HP が 0（game.js が毎フレーム呼ぶ）。そのラウンドは、立っている人を見て待つ
    onDefeat() {
        if (this.state !== 'fight' || this.myKo === this.round) return;
        this.myKo = this.round;
        this.sendTick();
    }
    
    // ラウンドが決まった（w：点を取った人・チーム。'' は相打ち）：少しの間止めて、K.O. を見せる
    startBreak(w) {
        if (this.state === 'ko' || this.koFor === this.round || this.isOver) return;
        this.koFor = this.round;
        this.state = 'ko';
        this.pending = [];
        this.castQ = [];
        this.breakT = PvpBattle.KO_BREAK;
        this.sendTick();
        const last = this.sides.some(s => this.pts(s) >= this.winPoints);
        const mine = !!w && w === this.mySide;
        let sub;
        if (!w) sub = '相打ち';
        else if (this.isDuel) sub = mine ? `${this.other.name || '相手'}を倒した！` : `${this.other.name || '相手'}に倒された……`;
        else if (this.mode === 'team') sub = mine ? '味方のチームがラウンドを取った！' : '相手のチームがラウンドを取った……';
        else sub = mine ? '最後まで残った！' : `${this.sideName(w)}がラウンドを取った`;
        this.showBanner('K.O.!', last ? sub : `${sub}　${this.pointsText()}`, mine ? 'victory' : 'defeat');
        playSE(mine ? 'boss_down' : 'ui_cancel');
    }
    
    // ラウンドの間が終わった：「何点先取」に届いた人（チーム）がいれば終わり。まだなら次のラウンド
    endRound() {
        const top = this.sides.filter(s => this.pts(s) >= this.winPoints).sort((a, b) => this.pts(b) - this.pts(a));
        if (top.length) { this.finish(top[0], this.pointsText(), 'ko'); return; }
        this.nextRound();
    }
    
    nextRound() {
        const game = this.game, p = game.player;
        this.round++;
        this.koMsg = null;
        // HP・SP を戻して、最初の場所から
        p.currentHP = p.maxHP;
        p.currentSP = p.maxSP;
        if (p.isChanting) p.cancelChant();
        p.readyCast = null;
        p.cancelAttack();
        p.attackCancelled = false;
        p.isDodging = false;
        p.dodgedAttack = false;
        p.justGuardTime = 0;
        p.invincibleTime = 0;
        p.hitStun = 0;
        p.knockTimer = 0;
        p.knockSpeed = 0;
        p.hitChain = 0;
        p.velocity = new Vector2(0, 0);
        this.placeMe();
        game.justDodgeTimer = 0;
        Enemy.slowMotion = false;
        game.magicSystem.clear();
        game.camera.follow(p);
        game.camera.snapToTarget();
        this.pending = [];
        this.castQ = [];
        this.state = 'intro';
        this.goAt = performance.now() + PvpBattle.ROUND_COUNT * 1000;
        this.showBanner(`ROUND ${this.round}`, `${this.pointsText()}　（${this.winPoints}点先取）`, 'boss');
        this.sendTick();
    }
    
    // win：勝った人・チーム（'d' = 引き分け） / why：結果の理由（画面に出す）
    // kind：'t' = 時間切れ・'ko' = 点が決まった・'l' = ほかの人がいなくなった（ほかの人にも同じ結果を送る）
    finish(win, why, kind = '') {
        if (this.isOver) return;
        const result = win === 'd' ? 'draw' : win === this.mySide ? 'victory' : 'defeat';
        this.state = result;
        this.winner = win;
        this.why = why || '';
        this.resultTimer = 2.4;
        this.pending = [];
        if (kind) this.endMsg = { r: win, k: kind, w: why || '' };
        this.sendTick();
        this.stopBeacon();
        const T = { victory: ['WIN!', '勝利！'], defeat: ['LOSE…', '敗北……'], draw: ['DRAW', '引き分け'] }[result];
        const who = result === 'defeat' && !this.isDuel ? `${this.sideName(win)}の勝ち` : '';
        this.showBanner(T[0], who ? `${who}${why ? `（${why}）` : ''}` : (why || T[1]), result === 'victory' ? 'victory' : 'defeat');
        playSE(result === 'victory' ? 'boss_down' : 'ui_cancel');
        if (result === 'victory') playBGM('jingle_victory');
        this.game.camera.follow(this.game.player);
        // サーバーに知らせる（先に知らせた人の結果を使う。報酬はない）
        const p_win = result === 'draw' ? null : result === 'victory';
        Net.rpc('hk_mp_finish', { p_battle: this.battle.id, p_win }).catch((e) => console.warn('PvP の結果をサーバーに送れませんでした:', e.code || e));
    }
    
    // 戦いの途中で離脱する（メニューの「離脱して酒場に戻る」。game.js の leaveOnline）：自分の負け
    // ほかの人には「離脱した」（'x'）を送る（送らないと、8秒たつまで待たせてしまう）。残った人で戦いを続ける
    forfeit() {
        if (this.isOver || !this.channel) return;
        this.state = 'defeat';
        this.stopBeacon();
        const bye = () => { if (this.channel) this.channel.send('x', { s: this.pid }); };
        bye();
        setTimeout(bye, 150);
        // 1対1：相手の勝ちをサーバーに残す（3人以上の時は、残った人の戦いが続くので知らせない）
        if (this.roster.length === 2) Net.rpc('hk_mp_finish', { p_battle: this.battle.id, p_win: false }).catch((e) => console.warn('PvP の結果をサーバーに送れませんでした:', e.code || e));
    }
    
    // ほかの人が離脱した：その人はもういないことにする（ねらえない・点を数えない）
    onBye(m) {
        if (!m || typeof m.s !== 'string' || m.s === this.pid || !this.opps.has(m.s) || this.left.has(m.s)) return;
        this.left.add(m.s);
        const o = this.opps.get(m.s);
        o.currentHP = 0;
        o.dying = true;
        const list = this.game.enemySpawner.enemies, i = list.indexOf(o);
        if (i >= 0) list.splice(i, 1);
        if (!this.isOver) this.toastLeft(m.s);
    }
    toastLeft(pid) {
        const r = this.roster.find(x => x.pid === pid);
        if (r && this.others.length > 1) this.showBanner('離脱', `${r.name || '？'}が離脱しました`, 'defeat');
    }
    
    sendTick() {
        if (!this.channel) return;
        const game = this.game, p = game.player;
        if (p.slashFx && p.slashFx !== this._lastSlash) { this._lastSlash = p.slashFx; this.atkSeq++; this.atkAng = p.slashFx.angle; }
        const msg = {
            s: this.pid, t: Math.round(performance.now()), x: Math.round(p.position.x), y: Math.round(p.position.y), d: p.direction[0],
            mv: p.isMoving ? 1 : 0, ds: p.isDashing ? 1 : 0, as: this.atkSeq, aa: Math.round(this.atkAng * 100) / 100,
            dg: p.isDodging ? 1 : 0, ch: p.isChanting && p.chantMagic ? p.chantMagic.id : '',
            hp: Math.max(0, Math.ceil(p.currentHP)), mhp: p.maxHP, dead: p.isDead() || this.myKo === this.round ? 1 : 0,
            st: this.state === 'ko' ? 'k' : this.state[0], rd: this.round, pt: this.pointsArr(),
            tl: Math.max(0, Math.ceil(this.timeLimit - this.time)),
            h: this.claims.splice(0), a: this.acks.splice(0), c: this.casts.splice(0)
        };
        // 詠唱中の魔法のねらい（ほかの人の画面に赤い範囲で出す）
        const a = game.castAim;
        if (msg.ch && a) {
            const r = (v) => Math.round(v);
            if (a.kind === 'shot' && a.dir) msg.ca = ['s', Math.round(a.dir.x * 100) / 100, Math.round(a.dir.y * 100) / 100, r(a.reach || 300), r(a.radius || 30)];
            else if (a.target) msg.ca = ['t', r(a.target.x), r(a.target.y), r(a.radius || 45)];
        }
        if (this.host) msg.cf = [this.rule.tm, this.rule.pt];
        // 審判：このラウンドの点（ラウンドの間、送り続ける。届かなかった人がいても次で届く）
        if (this.koMsg && this.koMsg.r === this.round && this.state === 'ko') msg.rk = this.koMsg;
        if (this.endMsg) msg.e = this.endMsg;
        this.channel.send('v', msg);
    }
    
    // ---------- 受け取った ----------
    onRemote(m) {
        if (!m || m.s === this.pid) return;
        const o = this.opps.get(m.s);
        if (!o || this.left.has(m.s)) return;
        const now = performance.now();
        this.lastSeen.set(m.s, now);
        o.push(m);
        // ホスト（リーダー）の設定にそろえる（始まる前だけ）
        if (m.s === this.battle.host && !this.host && Array.isArray(m.cf) && this.round === 1 && this.state === 'intro') {
            const r = PvpBattle.normRule({ tm: m.cf[0], pt: m.cf[1] });
            if (r.tm !== this.rule.tm || r.pt !== this.rule.pt) { this.setRule(r); this.updateHud(0); }
        }
        const fromRef = m.s === this.referee && !this.isReferee;
        // 審判の点にそろえる
        if (fromRef && Array.isArray(m.pt)) for (const x of m.pt) if (Array.isArray(x) && this.points.has(x[0])) this.points.set(x[0], Math.max(0, Math.floor(Number(x[1]) || 0)));
        // 自分に当てられた分（味方からの物は使わない）：その人の攻撃が見えてから当てる（それまで足元が赤く光る）
        const due = Math.min(now + PvpBattle.MAX_WAIT_MS, m.t + o.off + this.interp + PvpBattle.HIT_GRACE_MS);
        if (Array.isArray(m.h) && this.state === 'fight' && !this.isAlly(m.s)) {
            for (const h of m.h) if (Array.isArray(h) && (h[5] === this.pid || (h[5] === undefined && this.isDuel))) this.pending.push({ h, due, from: m.s });
        }
        // 当てられた人が返した、本当に減った数：その人の上に数字（自分が当てた物は、音と「回避！」も）
        if (Array.isArray(m.a)) for (const a of m.a) {
            if (!Array.isArray(a)) continue;
            const mine = a[3] === this.pid || (a[3] === undefined && this.isDuel);
            const d = Math.round(Number(a[1]) || 0);
            if (d > 0 && d <= PvpBattle.MAX_HIT) { this.game.damageNumbers.add(d, o); o.hitFlashTimer = 0.12; if (mine) playSE('attack_hit'); }
            else if (mine && a[2]) this.pops.push({ text: '回避！', x: o.position.x, y: o.position.y - 70, t: 0 });
        }
        if (Array.isArray(m.c) && m.c.length && !this.isOver) {
            const cd = Math.min(now + PvpBattle.MAX_WAIT_MS, m.t + o.off + this.interp);
            for (const c of m.c.slice(0, 6)) this.castQ.push({ c, due: cd });
        }
        // 倒れた（このラウンドで）
        if (m.dead && Number(m.rd) === this.round && this.koRound.get(m.s) !== this.round) this.koRound.set(m.s, this.round);
        if (this.isOver) return;
        // 終わり（時間切れ・点が決まった・ほかの人がいなくなった）
        if (m.e && typeof m.e.r === 'string' && (m.e.r === 'd' || this.points.has(m.e.r))) {
            const why = m.e.k === 't' ? '時間切れ' : m.e.k === 'l' ? String(m.e.w || '').slice(0, 30) : this.pointsText();
            this.finish(m.e.r, why);
            return;
        }
        // 審判が決めた、このラウンドの点
        if (m.rk && fromRef && Number(m.rk.r) === this.round && this.koFor !== this.round && (this.state === 'fight' || this.state === 'intro')) {
            if (Array.isArray(m.rk.p)) for (const x of m.rk.p) if (Array.isArray(x) && this.points.has(x[0])) this.points.set(x[0], Math.max(0, Math.floor(Number(x[1]) || 0)));
            this.startBreak(typeof m.rk.w === 'string' && this.points.has(m.rk.w) ? m.rk.w : '');
        }
    }
    
    // 敵の人に当てた（PvpOpponent.takeDamage）。数字は、当てられた人が本当に減った数を返してきた時に出す
    claim(damage, from, kind, target) {
        if (this.state !== 'fight' || !target || this.isAlly(target) || !this.standing(target)) return;
        const id = ++this.seq;
        this.claims.push([id, Math.round(Math.min(PvpBattle.MAX_HIT, damage) * 10) / 10, Math.round(from.x), Math.round(from.y), 0, target]);
    }
    
    // 自分が撃った魔法（game.js が呼ぶ）
    onLocalCast(cast, target) {
        const r = (v) => Math.round(v);
        this.casts.push({ m: cast.magic.id, px: r(cast.position.x), py: r(cast.position.y), dx: Math.round(cast.direction.x * 1000) / 1000,
            dy: Math.round(cast.direction.y * 1000) / 1000, cx: r((cast.circlePos || cast.position).x), cy: r((cast.circlePos || cast.position).y),
            cr: Math.round(cast.circleRadius || 46), tx: target ? r(target.x) : null, ty: target ? r(target.y) : null,
            cs: cast.circleShape ? { sx: cast.circleShape.sx, sy: cast.circleShape.sy } : null });
    }
    
    // ほかの人の魔法：見た目だけ（当たったかは撃った人の画面で決めて、届く）
    showRemoteCasts(list) {
        const ms = this.game.magicSystem;
        for (const c of list) {
            const magic = this.game.player.getMagicData(c.m) || ((window.gameData && gameData.magicCircles) || []).find(x => x.id === c.m);
            if (!magic || magic.category === '治癒') continue;
            const before = { p: ms.projectiles.length, s: ms.strikes.length, t: ms.tornados.length };
            const target = c.tx !== null && c.tx !== undefined ? new Vector2(c.tx, c.ty) : null;
            ms.castMagic(magic, new Vector2(c.px, c.py), new Vector2(c.dx, c.dy), new Vector2(c.cx, c.cy), [], c.cs || undefined, c.cr || 46, target);
            for (const p of ms.projectiles.slice(before.p)) p.remote = true;
            for (const s of ms.strikes.slice(before.s)) s.remote = true;
            for (const t of ms.tornados.slice(before.t)) t.remote = true;
        }
    }
    
    // ---------- 表示 ----------
    // 1対1：上のまん中に相手の HP・点・残り時間（自分の HP は左上のいつもの表示）
    // 3人以上・チーム戦：上のまん中に、みんなの名前・点・HP の札（PvpBattle.buildBoard）
    showHud() {
        const u = this.ui;
        document.body.dataset.battle = 'pvp';
        document.body.dataset.coop = '1';
        document.body.dataset.waves = 'off';  // ウェーブの表示は出さない
        if (u.hud) u.hud.dataset.mode = this.isDuel ? 'play' : 'multi';
        if (this.isDuel) {
            if (u.opName) u.opName.textContent = this.other.name || '？';
            if (u.plMe) u.plMe.textContent = 'あなた';
            if (u.plOp) u.plOp.textContent = this.other.name || '相手';
        } else this.board = PvpBattle.buildBoard(u, this.roster, this.mode, this.pid);
        if (u.hud) u.hud.classList.add('show');
        this._ptsKey = '';
        this.updateHud(0);
    }
    
    updateHud(dt = 0) {
        const u = this.ui;
        if (!u.hud) return;
        if (this.isDuel) {
            const o = this.opp;
            if (!o) return;
            const k = o.maxHP > 0 ? Math.max(0, Math.min(1, o.currentHP / o.maxHP)) : 0;
            // 減った分は白く残って、少しずつ追いつく（ボスの HP と同じ）
            this.trail = k >= this.trail ? k : Math.max(k, this.trail - dt * 0.5);
            if (u.opFill) u.opFill.style.width = (k * 100).toFixed(1) + '%';
            if (u.opTrail) u.opTrail.style.width = (this.trail * 100).toFixed(1) + '%';
            if (u.opHp) { const s = `${Math.ceil(Math.max(0, o.currentHP))} / ${o.maxHP}`; if (u.opHp.textContent !== s) u.opHp.textContent = s; }
            PvpBattle.setPoints(u, this.pts(this.me.side), this.pts(this.other.side), this.winPoints, this);
        } else if (this.board) {
            PvpBattle.updateBoard(this.board, (pid) => this.hpRate(pid), (s) => this.pts(s), this.winPoints, (pid) => this.gone(pid), (pid) => !this.standing(pid) && this.state !== 'intro');
        }
        PvpBattle.setTimer(u, this.timeLimit - this.time, this.state === 'fight');
        const rd = `ROUND ${this.round}`;
        if (u.round && u.round.textContent !== rd) u.round.textContent = rd;
        const f = `${PvpBattle.FIELDS[this.field].name}　${PvpBattle.ruleText(this.rule)}`;
        if (u.field && u.field.textContent !== f) u.field.textContent = f;
    }
    
    // 3人以上・チーム戦の札（上のまん中）を作る。返す物：{ chips: Map(pid → { el, fill }), pips: Map(side → el) }
    //   個人戦：人ごとに 名前・点・HP / チーム戦：赤チーム VS 青チーム（チームの点と、人ごとの名前・HP）
    static buildBoard(u, roster, mode, myPid) {
        const box = u.board;
        const refs = { chips: new Map(), pips: new Map(), key: '' };
        if (!box) return refs;
        box.innerHTML = '';
        const chip = (r, withPips) => {
            const el = document.createElement('div');
            el.className = 'pvb-chip' + (r.pid === myPid ? ' me' : '');
            el.style.setProperty('--c', PvpBattle.colorOf(r, mode));
            el.innerHTML = `<span class="pvb-name"></span>${withPips ? '<span class="pvb-pips"></span>' : ''}<span class="pvb-hp"><i></i></span>`;
            el.querySelector('.pvb-name').textContent = r.pid === myPid ? 'あなた' : (r.name || '？');
            refs.chips.set(r.pid, { el, fill: el.querySelector('.pvb-hp i') });
            if (withPips) refs.pips.set(r.side, el.querySelector('.pvb-pips'));
            return el;
        };
        if (mode === 'team') {
            const me = roster.find(r => r.pid === myPid);
            ['A', 'B'].forEach((t, i) => {
                if (i === 1) { const vs = document.createElement('span'); vs.className = 'pvb-vs'; vs.textContent = 'VS'; box.appendChild(vs); }
                const g = document.createElement('div');
                g.className = 'pvb-team' + (me && me.team === t ? ' mine' : '');
                g.style.setProperty('--c', PvpBattle.TEAM_COLORS[t]);
                g.innerHTML = `<div class="pvb-thead"><b></b><span class="pvb-pips"></span></div><div class="pvb-members"></div>`;
                g.querySelector('b').textContent = PvpBattle.TEAM_NAMES[t] + (me && me.team === t ? '（味方）' : '');
                refs.pips.set(t, g.querySelector('.pvb-pips'));
                const list = g.querySelector('.pvb-members');
                for (const r of roster.filter(x => x.team === t)) list.appendChild(chip(r, false));
                box.appendChild(g);
            });
        } else {
            for (const r of roster) box.appendChild(chip(r, true));
        }
        return refs;
    }
    // 札を今の様子に（HP は毎フレーム・点は変わった時だけ書き直す）
    static updateBoard(refs, hpOf, ptsOf, n, goneOf, downOf) {
        for (const [pid, c] of refs.chips) {
            const k = Math.max(0, Math.min(1, hpOf(pid)));
            const w = (k * 100).toFixed(1) + '%';
            if (c.fill.style.width !== w) c.fill.style.width = w;
            c.el.classList.toggle('gone', !!goneOf(pid));
            c.el.classList.toggle('down', !!downOf(pid));
        }
        const key = [...refs.pips.keys()].map(s => ptsOf(s)).join('|') + '/' + n;
        if (refs.key === key) return;
        refs.key = key;
        for (const [s, el] of refs.pips) el.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < ptsOf(s) ? 'on' : ''}"></i>`).join('');
    }
    
    // 点の印（◆ = 取った点 / ◇ = まだ）
    static setPoints(u, a, b, n, keyOwner) {
        const key = `${a}|${b}|${n}`;
        if (keyOwner._ptsKey === key) return;
        keyOwner._ptsKey = key;
        const pips = (v) => Array.from({ length: n }, (_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('');
        if (u.ptsMe) u.ptsMe.innerHTML = pips(a);
        if (u.ptsOp) u.ptsOp.innerHTML = pips(b);
    }
    static setTimer(u, leftSec, live) {
        if (!u.timer) return;
        const left = Math.max(0, Math.ceil(leftSec));
        const s = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        if (u.timer.textContent !== s) u.timer.textContent = s;
        u.timer.classList.toggle('low', left <= 20 && live);
    }
    
    showBanner(main, sub, kind) {
        const u = this.ui;
        if (!u.banner) return;
        u.bannerMain.textContent = main;
        u.bannerSub.textContent = sub || '';
        u.banner.className = '';
        void u.banner.offsetWidth;
        u.banner.className = 'show ' + (kind || '');
    }
    
    showCount(text, last = false) {
        const el = this.ui.count;
        if (!el || el.dataset.text === text) return;
        el.dataset.text = text;
        el.textContent = text;
        el.className = '';
        if (!text) return;
        void el.offsetWidth;
        el.className = 'show' + (last ? ' go' : '');
        if (!last) playSE('ui_cursor');
    }
    
    
    showResult() {
        const u = this.ui;
        if (!u.result) return;
        const p = this.game.player;
        const T = { victory: ['WIN!', '勝利！'], defeat: ['LOSE…', '敗北……'], draw: ['DRAW', '引き分け'] }[this.state];
        u.rTitle.textContent = T[0];
        const who = this.state === 'defeat' && !this.isDuel && this.winner && this.winner !== 'd' ? `${this.sideName(this.winner)}の勝ち` : T[1];
        u.rSub.textContent = this.why ? `${who}（${this.why}）` : who;
        u.result.classList.toggle('win', this.state === 'victory');
        const t = Math.floor(this.time);
        const hpText = (pid) => {
            if (pid === this.pid) return `${Math.max(0, Math.ceil(p.currentHP))} / ${p.maxHP}`;
            const o = this.opps.get(pid);
            if (!o || this.left.has(pid)) return '離脱';
            return `${Math.max(0, Math.ceil(o.currentHP))} / ${o.maxHP}`;
        };
        const rows = [
            ['フィールド', PvpBattle.FIELDS[this.field].name],
            ['対戦の形', PvpBattle.modeText(this.mode, this.roster.length) + (this.mode === 'team' ? `（あなたは${PvpBattle.TEAM_NAMES[this.me.team]}）` : '')],
            ['ルール', PvpBattle.ruleText(this.rule)],
            [this.isDuel ? '点（あなた - 相手）' : '点', this.pointsText()],
            ['戦った時間', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`]
        ];
        if (this.isDuel) {
            rows.splice(1, 1, ['対戦相手', this.other.name || '？']);
            rows.push(['自分の残りHP', hpText(this.pid)], ['相手の残りHP', hpText(this.other.pid)]);
        } else {
            for (const r of this.roster) rows.push([`${r.pid === this.pid ? 'あなた' : r.name}の残りHP`, hpText(r.pid)]);
        }
        u.rStats.innerHTML = '';
        for (const [k, v] of rows) {
            const d = document.createElement('div');
            const a = document.createElement('span'); a.textContent = k;
            const b = document.createElement('b'); b.textContent = v;
            d.append(a, b);
            u.rStats.appendChild(d);
        }
        u.result.classList.add('show');
        document.body.classList.add('battle-result-open');
        this.nav = new UINav(u.result.querySelector('.battle-panel'), 'vertical');
    }
    
    handleResultKeys(input) {
        if (this.nav) this.nav.handle(input);
    }
    
    // ---------- 描画（game.js の drawWorld） ----------
    // 地面：敵の人の攻撃の範囲（赤）と、当たりそうな時の自分の足元（赤く光る）
    drawGround(ctx, cam) {
        for (const o of this.opps.values()) if (!o.ally && !this.left.has(o.pid)) PvpBattle.drawThreat(ctx, cam, o);
        if (this.pending.length && this.state === 'fight') {
            const p = this.game.player;
            const t = performance.now() / 1000;
            const x = p.position.x - cam.x, y = p.position.y - cam.y + p.drawSize * 0.32;
            ctx.save();
            ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t * 40);
            ctx.fillStyle = 'rgba(255, 40, 40, 0.35)';
            ctx.strokeStyle = '#ff6a6a';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(x, y, 34, 13, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
        // チーム戦：自分と味方の足元に、水色の輪（赤は「攻撃が当たりそう」の色なので使わない）
        if (this.mode === 'team') {
            const ring = (pl, color) => {
                const x = pl.position.x - cam.x, y = pl.position.y - cam.y + pl.drawSize * 0.34;
                ctx.save();
                ctx.globalAlpha = 0.75;
                ctx.strokeStyle = color;
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.ellipse(x, y, 26, 9, 0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            };
            if (!this.game.player.isDead()) ring(this.game.player, PvpBattle.ALLY_RING);
            for (const o of this.opps.values()) if (o.ally && !this.left.has(o.pid) && o.isAlive()) ring(o.puppet, PvpBattle.ALLY_RING);
        }
    }
    
    // チーム戦の味方（「敵」に入っていない）：奥行きの順に描く（game.js の drawWorld）
    getDepthDrawables() {
        const out = [];
        for (const o of this.opps.values()) {
            if (!o.ally || this.left.has(o.pid)) continue;
            out.push({ sortY: o.position.y + o.size * 0.55, draw: (ctx, c) => o.draw(ctx, c) });
        }
        return out;
    }
    
    // 相手の攻撃の予告（敵の攻撃と同じ赤）：ナイフを振った所の扇形・詠唱中の魔法の通り道・落とす場所
    static drawThreat(ctx, cam, o) {
        const p = o.puppet;
        if (!p || !o.isAlive()) return;
        const t = performance.now() / 1000;
        const px = p.position.x - cam.x, py = p.position.y - cam.y + 8;
        ctx.save();
        // ナイフ：振った方向の扇形（短い間）
        const sw = o.swing;
        if (sw && sw.t < sw.life) {
            const k = 1 - sw.t / sw.life;
            const r = (p.weapon && p.weapon.range ? p.weapon.range : 90) + 18;
            const arc = (p.weapon && p.weapon.arc ? p.weapon.arc : Math.PI * 0.8) / 2;
            ctx.globalAlpha = 0.25 + 0.5 * k;
            const g = ctx.createRadialGradient(px, py, 10, px, py, r);
            g.addColorStop(0, 'rgba(255, 60, 60, 0.15)');
            g.addColorStop(1, 'rgba(255, 30, 30, 0.55)');
            ctx.fillStyle = g;
            ctx.strokeStyle = '#ff5050';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.arc(px, py, r, sw.ang - arc, sw.ang + arc);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        // 詠唱中の魔法のねらい
        const a = p.isChanting ? o.aim : null;
        if (a) {
            const pulse = 0.5 + 0.5 * Math.sin(t * 10);
            ctx.globalAlpha = 0.55 + 0.3 * pulse;
            ctx.strokeStyle = '#ff5a5a';
            ctx.fillStyle = 'rgba(255, 40, 40, 0.22)';
            ctx.lineWidth = 2;
            if (a[0] === 's') {
                const ang = Math.atan2(a[2], a[1]), len = Math.min(900, a[3]), w = Math.max(14, a[4] * 1.1);
                ctx.translate(px, py);
                ctx.rotate(ang);
                ctx.fillRect(24, -w, Math.max(0, len - 24), w * 2);
                ctx.setLineDash([10, 8]);
                ctx.lineDashOffset = -t * 40;
                ctx.strokeRect(24, -w, Math.max(0, len - 24), w * 2);
            } else {
                const x = a[1] - cam.x, y = a[2] - cam.y, r = Math.max(20, a[3]);
                ctx.beginPath();
                ctx.ellipse(x, y, r, r * 0.6, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.beginPath();
                ctx.ellipse(x, y, r * (0.3 + 0.7 * pulse), r * 0.6 * (0.3 + 0.7 * pulse), 0, 0, Math.PI * 2);
                ctx.stroke();
            }
        }
        ctx.restore();
    }
    
    
    // ほかの人の名前と HP（頭の上）。味方は水色の名前・緑の HP、敵の人は桃色の名前・赤の HP。名前の左に、その人（チーム）の色の印
    drawWorld(ctx, cam) {
        ctx.save();
        ctx.font = 'bold 15px "DotGothic16", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(10, 6, 20, 0.9)';
        for (const o of this.opps.values()) {
            if (this.left.has(o.pid)) continue;
            const p = o.puppet;
            const x = Math.round(p.position.x - cam.x), y = Math.round(p.position.y - cam.y - p.drawSize / 2 - 6);
            ctx.globalAlpha = o.isAlive() ? 1 : 0.55;
            ctx.strokeText(o.label, x, y - 10);
            ctx.fillStyle = o.ally ? '#a8e6ff' : '#ffb3c0';
            ctx.fillText(o.label, x, y - 10);
            if (!this.isDuel) {
                const tw = ctx.measureText(o.label).width;
                const mx = x - tw / 2 - 9, my = y - 15;
                ctx.fillStyle = o.color || '#ffffff';
                ctx.beginPath(); ctx.moveTo(mx, my - 5); ctx.lineTo(mx + 5, my); ctx.lineTo(mx, my + 5); ctx.lineTo(mx - 5, my); ctx.closePath();
                ctx.fill();
                ctx.lineWidth = 1.5;
                ctx.stroke();
                ctx.lineWidth = 4;
            }
            const w = 60, k = o.maxHP > 0 ? Math.max(0, o.currentHP / o.maxHP) : 0;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            ctx.fillRect(x - w / 2 - 1, y - 6, w + 2, 7);
            ctx.fillStyle = o.ally ? '#5be37a' : k > 0.3 ? '#ff6a7a' : '#ff3a3a';
            ctx.fillRect(x - w / 2, y - 5, w * k, 5);
        }
        ctx.globalAlpha = 1;
        // 「回避！」（自分の攻撃が、相手の回避でよけられた）
        ctx.font = 'bold 20px "DotGothic16", sans-serif';
        for (const q of this.pops) {
            const a = Math.min(1, (0.9 - q.t) / 0.3);
            ctx.globalAlpha = Math.max(0, a);
            const qy = q.y - cam.y - q.t * 30;
            ctx.strokeText(q.text, q.x - cam.x, qy);
            ctx.fillStyle = '#bfefff';
            ctx.fillText(q.text, q.x - cam.x, qy);
        }
        ctx.restore();
    }
}

// 相手の主人公（敵として置く。動きは届いた様子で出す。当たった分は相手へ送る）
class PvpOpponent extends Enemy {
    constructor(pvp, pos, gender, name) {
        super({ name: 'pvp_opponent', enemyId: 'pvp', displayName: name, hp: 1, attack: 0, defense: 0, exp: 0, size: 64, speed: 0 }, pos);
        this.pvp = pvp;
        this.size = 64;            // 主人公の当たり判定と同じ（Enemy.SCALE で変えない）
        this.noBody = true;        // 体はすり抜けられる（通信の遅れで引っかからないように）。体当たりのダメージもない
        this.label = name;
        this.puppet = new Player(pos.x, pos.y, gender);
        this.puppet.setLevel(PvpBattle.LEVEL);
        this.maxHP = this.puppet.maxHP;
        this.currentHP = this.maxHP;
        this.buf = [];
        this.off = Infinity;
        this.as = 0;
        this.chant = '';
        this.rd = 1;
        this.aim = null;           // 詠唱中の魔法のねらい（届いた ca）
        this.swing = null;         // ナイフを振った所（赤い扇形の予告）
        this.lastT = performance.now();
    }
    
    push(m) {
        const now = performance.now();
        this.off = Math.min(this.off, now - m.t);
        // 次のラウンドで最初の場所に戻った：前の位置からすべらせない
        if (m.rd !== undefined && Number(m.rd) !== this.rd) { this.rd = Number(m.rd); this.buf = []; }
        this.buf.push(m);
        if (this.buf.length > 24) this.buf.shift();
        if (typeof m.mhp === 'number' && m.mhp > 0) this.maxHP = m.mhp;
        if (typeof m.hp === 'number') this.currentHP = Math.max(0, m.hp);
        if (m.dead) this.currentHP = 0;
        if (this.currentHP <= 0) { this.dying = true; this.deathReady = false; }
        else this.dying = false;
    }
    
    isAlive() { return this.currentHP > 0 && !this.dying; }
    getDrops() { return { exp: 0, items: [] }; }
    
    // 攻撃した人の画面で当たった：相手へ送る（数字は返事が来た時）
    takeDamage(damage, direction = null, canStagger = true, kind = '', knock = 0) {
        const res = { damage: 0, position: this.position.clone(), staggered: false };
        if (!this.isAlive()) return res;
        const from = this.position.sub(direction && direction.length && direction.length() > 0.01 ? direction.normalize().mult(60) : new Vector2(0, 60));
        this.pvp.claim(damage, from, kind, this.pid);
        return res;
    }
    
    update(dt) {
        const p = this.puppet, b = this.buf;
        // ジャスト回避のスローでも、相手の動きは本当の時間で出す（相手は別の人なので）
        const now = performance.now();
        const rdt = Math.min(0.1, Math.max(0, (now - this.lastT) / 1000));
        this.lastT = now;
        dt = rdt;
        if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
        if (this.swing) this.swing.t += dt;
        if (!b.length) return;
        const dirs = { u: 'up', d: 'down', l: 'left', r: 'right' };
        const rt = now - this.off - (this.pvp.interp || PvpBattle.INTERP_MS);
        let a = b[0], c = b[b.length - 1];
        for (let i = 0; i < b.length - 1; i++) if (b[i].t <= rt && b[i + 1].t >= rt) { a = b[i]; c = b[i + 1]; break; }
        let x = c.x, y = c.y, cur = c;
        if (rt < c.t && c.t > a.t) {
            const k = Math.max(0, Math.min(1, (rt - a.t) / (c.t - a.t)));
            x = a.x + (c.x - a.x) * k; y = a.y + (c.y - a.y) * k;
            cur = k < 0.5 ? a : c;
        }
        const old = p.position;
        p.position = new Vector2(x, y);
        p.velocity = dt > 0 ? new Vector2((x - old.x) / dt, (y - old.y) / dt) : new Vector2(0, 0);
        this.position = p.position;
        p.direction = dirs[cur.d] || p.direction;
        this.direction = p.direction;
        p.isMoving = !!cur.mv;
        p.isDashing = !!cur.ds && p.isMoving;
        p.currentHP = this.currentHP; p.maxHP = this.maxHP;
        if (cur.as !== this.as) {
            const first = this.as === 0 && this.swing === null && cur.as > 1;
            this.as = cur.as;
            if (!first) {
                p.isAttacking = true;
                p.attackAnimTimer = p.attackAnimDuration;
                p.aimVector = new Vector2(Math.cos(cur.aa), Math.sin(cur.aa));
                p.slashFlip = !p.slashFlip;
                p.slashFx = { t: 0, angle: cur.aa, flip: p.slashFlip };
                this.swing = { t: 0, life: 0.32, ang: cur.aa };
            }
        }
        p.updateAttack(dt);
        if (cur.dg && !p.isDodging) { p.isDodging = true; p.dodgeTimer = p.dodgeDuration; }
        if (p.isDodging) { p.dodgeTimer -= dt; if (p.dodgeTimer <= 0 || !cur.dg) p.isDodging = false; }
        if (cur.ch && this.chant !== cur.ch) {
            const m = p.getMagicData(cur.ch);
            if (m) { p.isChanting = true; p.chantMagic = m; p.chantTime = 0; p.chantDuration = (m.chantTime || 1) * Player.CHANT_TIME_MUL; }
        }
        this.chant = cur.ch;
        this.aim = cur.ch && Array.isArray(cur.ca) ? cur.ca : null;
        if (!cur.ch) { p.isChanting = false; p.chantMagic = null; }
        if (p.isChanting) { p.updateChant(dt); p.readyCast = null; if (!p.isChanting && cur.ch) { p.isChanting = true; p.chantMagic = p.getMagicData(cur.ch); } }
        if (p.isDashing) {
            p.dashFrameTimer += dt;
            if (p.dashFrameTimer >= p.dashFrameSpeed) { p.dashFrameTimer = 0; p.dashFrame = (p.dashFrame + 1) % p.actionFrameCount; }
        }
        if (p.isMoving) {
            p.animationTimer += dt;
            if (p.animationTimer >= p.animationSpeed * (p.isDashing ? 0.55 : 1)) { p.animationTimer = 0; p.animationFrame = (p.animationFrame + 1) % 3; }
        } else p.animationFrame = 1;
    }
    
    draw(ctx, cam) {
        ctx.save();
        if (!this.isAlive()) ctx.globalAlpha = 0.5;
        this.puppet.draw(ctx, cam);
        // 当たった時の白い光
        if (this.hitFlashTimer > 0) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.5;
            ctx.fillStyle = '#ffffff';
            const s = this.puppet.drawSize;
            ctx.beginPath();
            ctx.ellipse(this.position.x - cam.x, this.position.y - cam.y, s * 0.28, s * 0.42, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}

PvpBattle.LEVEL = 10;            // みんな、このレベルのステータスで戦う
PvpBattle.RULE_TIMES = [1, 2, 3, 5];    // 選べる制限時間（分）
PvpBattle.RULE_POINTS = [1, 2, 3, 5];   // 選べる「何点先取」
PvpBattle.DEFAULT_RULE = { tm: 3, pt: 3 };
PvpBattle.TIME_LIMIT = 180;      // 初めの制限時間（秒）。観戦で設定が分からない時にも使う
PvpBattle.COUNTDOWN = 5.5;       // 戦いが始まってから GO! までの秒数
PvpBattle.KO_BREAK = 2.6;        // 1点が決まってから次のラウンド（または結果）までの秒数
PvpBattle.ROUND_COUNT = 3.4;     // 次のラウンドの GO! までの秒数
// 送る回数（1秒に・人数ごと）。人が多いほど届く数が増えるので少なく（4人：1人 6回 → みんなで 24 回送って 72 回届く）
PvpBattle.TICK_HZ = { 2: 10, 3: 8, 4: 6 };
PvpBattle.INTERP_MS = 160;       // ほかの人は、この時間だけ前の様子をなめらかに出す（送る間隔が長い時は、それに合わせてのばす）
PvpBattle.HIT_GRACE_MS = 150;    // 相手の攻撃が見えてから当たるまで（この間に回避すればよけられる。ジャスト回避になる）
PvpBattle.MAX_WAIT_MS = 520;     // 届いた攻撃を待つのは、長くてもこの時間まで
PvpBattle.LOST_MS = 8000;        // 相手からこの間なにも届かなかったら、通信が切れたことにする
PvpBattle.MAX_HIT = 300;         // 1回で当てられるダメージの上限（おかしな値を送られても）
PvpBattle.SPAWN_DX = 230;        // まん中から、出てくる所までの横の距離（観戦の 1対1 で使う。PvpBattle.spawnOffset）
PvpBattle.SEAT_COLORS = ['#ff4d5e', '#3d9bff', '#3fd866', '#ffd23f'];   // 席の色（1P 赤・2P 青・3P 緑・4P 黄。全体マップの星と同じ）
PvpBattle.TEAM_COLORS = { A: '#ff4d5e', B: '#3d9bff' };
PvpBattle.TEAM_NAMES = { A: '赤チーム', B: '青チーム' };
PvpBattle.ALLY_RING = '#8fe8ff';   // チーム戦の、自分と味方の足元の輪
PvpBattle.STAGE_IMG_W = 480;     // ステージの全体の絵の横幅（px）
PvpBattle.FIELDS = {
    arena: { name: '星の闘技場', size: 'ふつう', note: 'まん中の広い、四角い闘技場' },
    ruins: { name: '古代星紋遺跡', size: '少し広い', note: '空に浮かぶ、円い遺跡' },
    battlefield: { name: '歴戦の跡地', size: 'とても広い', note: '広い荒れ地。かがり火に炎の魔法で火が灯る' }
};

window.PvpBattle = PvpBattle;
window.PvpOpponent = PvpOpponent;
