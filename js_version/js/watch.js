// 観戦（星の酒場）
//
// しくみ
//   戦っているパーティーのホスト（協力プレイのホスト・PvP の対戦開始を押した人）が、酒場のルームの観戦のチャンネル
//   hoshinoko-watch-<ルーム> に「この戦いをしている」と WatchBeacon で知らせる（CoopBattle.BEACON_SEC 秒ごと）
//   酒場にいて、パーティーに入っていない人は、扉を調べると今の戦いの一覧が出る。選ぶと、その戦いのチャンネル
//   hoshinoko-party-<パーティーの id> に入って、送られてくる様子を見るだけ（自分からは何も送らない）
//     協力プレイ：CoopBattle をミラー（ホスト以外の人と同じ）で動かし、自分の主人公は出さない（mp_battle.js の spectator）
//     PvP：PvpWatch（2人の主人公を、届いた様子で動かす）
//   1つの戦いを観戦できるのは CoopBattle.MAX_WATCH 人まで（Realtime の上限のため）。presence の入った順で決める
//   データベースには何も書かない。観戦しても報酬・記録はない

// ---------- ホスト：酒場へ「戦っている」と知らせる ----------
// 酒場の観戦のチャンネル（TavernScene.ensureWatchCh。戦いの間もつないだまま）で送る
class WatchBeacon {
    constructor(tavern, info) {
        this.tavern = tavern;
        this.info = info;   // () => 知らせる中身
        this.on = true;
        this.timer = setInterval(() => this.send(), CoopBattle.BEACON_SEC * 1000);
        setTimeout(() => this.send(), 500);
    }
    
    channel() { return this.tavern && this.tavern.active ? this.tavern.ensureWatchCh() : null; }
    
    send() {
        if (!this.on) return;
        const ch = this.channel();
        const m = this.info();
        if (ch && m) ch.send('b', m);
    }
    
    // 戦いが終わった：一覧から消してもらう
    stop() {
        if (!this.on) return;
        this.on = false;
        clearInterval(this.timer);
        const ch = this.tavern && this.tavern.watchCh;
        const m = this.info();
        if (ch && m) ch.send('x', { p: m.p });
    }
}

// ---------- 届いた知らせを確かめる（おかしな物は捨てる） ----------
const WatchInfo = {
    LIFE_MS: 10000,   // この間なにも届かなかった戦いは、一覧から消す
    
    parse(m) {
        if (!m || typeof m !== 'object') return null;
        const id = (v) => typeof v === 'string' && /^[0-9a-f-]{8,40}$/i.test(v);
        if (!id(m.p) || !id(m.b) || !id(m.h)) return null;
        if (m.k !== 'coop' && m.k !== 'pvp') return null;
        if (!Array.isArray(m.m) || m.m.length < 2 || m.m.length > 4) return null;
        const members = [];
        for (const x of m.m) {
            if (!Array.isArray(x) || !id(x[0])) return null;
            const name = window.Account ? Account.cleanName(String(x[1] || '')) : String(x[1] || '').slice(0, 12);
            members.push({ pid: x[0], name: name || '？', gender: x[2] === 'female' ? 'female' : 'male' });
        }
        if (!members.some(x => x.pid === m.h)) return null;
        const out = { p: m.p, b: m.b, k: m.k, h: m.h, members, at: Math.max(0, Math.min(3600, Number(m.at) || 0)) };
        if (m.k === 'coop') {
            const def = typeof getBossData === 'function' ? getBossData(m.boss) : null;
            if (!def || def.status !== 'playable') return null;
            out.boss = m.boss;
            out.title = `${def.name}討伐（${members.length}人）`;
        } else {
            if (!PvpBattle.FIELDS[m.f]) return null;
            out.field = m.f;
            out.mode = m.md === 'team' ? 'team' : 'ffa';
            out.rule = PvpBattle.normRule(Array.isArray(m.cf) ? { tm: m.cf[0], pt: m.cf[1] } : null);
            // 席（1〜4）：チーム戦のチーム分けに使う
            m.m.forEach((x, i) => { const s = Number(x[3]); members[i].seat = s >= 1 && s <= 4 ? s : 0; });
            const who = members.length === 2 && out.mode === 'ffa' ? `${members[0].name} vs ${members[1].name}` : PvpBattle.modeText(out.mode, members.length);
            out.title = `PvP：${who}（${PvpBattle.FIELDS[m.f].name}・${PvpBattle.ruleText(out.rule)}）`;
        }
        return out;
    }
};

// ---------- 観戦中の画面の帯（上のまん中：見ている人の名前・◀ ▶・観戦をやめる） ----------
const WatchBar = {
    el() { return document.getElementById('watch-bar'); },
    show(watcher) {
        const el = this.el();
        document.body.dataset.watch = '1';
        if (!el) return;
        el.hidden = false;
        this.watcher = watcher;
        if (!this.bound) {
            this.bound = true;
            const on = (id, fn) => {
                const b = document.getElementById(id);
                if (b) b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (window.pressEffect) pressEffect(b); fn(); });
            };
            on('wb-prev', () => this.watcher && this.watcher.switchWatch(-1));
            on('wb-next', () => this.watcher && this.watcher.switchWatch(1));
            on('wb-leave', () => { if (window.game && !game.screens.busy) game.leaveBattle('tavern'); });
        }
    },
    setName(text) {
        const n = document.getElementById('wb-name');
        if (n && n.textContent !== text) n.textContent = text;
    },
    hide() {
        const el = this.el();
        if (el) el.hidden = true;
        document.body.dataset.watch = '';
        this.watcher = null;
    },
    // ←→（A・D）で見る人を変える
    handleKeys(watcher, input) {
        if (!input) return;
        if (input.isKeyPressed('ArrowLeft') || input.isKeyPressed('KeyA')) watcher.switchWatch(-1);
        if (input.isKeyPressed('ArrowRight') || input.isKeyPressed('KeyD')) watcher.switchWatch(1);
    },
    // 観戦をやめて酒場へ（画面の切りかえの途中なら、終わってから）
    leaveSoon(game, tries = 0) {
        if (!game.watching) return;
        if (game.screens.busy && tries < 50) { setTimeout(() => this.leaveSoon(game, tries + 1), 200); return; }
        game.leaveBattle('tavern');
    },
    // 観戦の席：presence の入った順で CoopBattle.MAX_WATCH 番目まで。それより後なら false
    seatOk(list, myKey) {
        const w = list.filter(x => x.meta && x.meta.w).sort((a, b) => ((a.meta.at || 0) - (b.meta.at || 0)) || (a.key < b.key ? -1 : 1));
        const i = w.findIndex(x => x.key === myKey);
        return i < 0 || i < CoopBattle.MAX_WATCH;
    }
};

// ---------- PvP の観戦 ----------
// 戦っている人（2〜4人）の 'v' を見るだけ（何も送らない）。点・ラウンドの K.O.・終わりは、審判（pvp_battle.js）が送る物を使う
class PvpWatch {
    constructor(game, tavern, info) {
        this.game = game;
        this.tavern = tavern;
        this.spectator = true;
        this.info = info;
        this.party = { id: info.p };
        this.battle = { id: info.b, members: info.members.map(m => m.pid) };
        this.field = info.field;
        this.mode = info.mode === 'team' ? 'team' : 'ffa';
        this.roster = PvpBattle.makeRoster(info.members.map(m => m.pid), info.members, this.mode);
        this.members = this.roster;   // 見る人の順（◀ ▶）
        this.sides = [...new Set(this.roster.map(r => r.side))];
        this.points = new Map(this.sides.map(s => [s, 0]));
        this.key = `w-${tavern.pid || Math.random().toString(36).slice(2, 10)}`;
        this.puppets = new Map();     // pid → PvpOpponent
        this.lastSeen = new Map();
        this.left = new Set();
        this.watchIdx = 0;
        this.state = 'intro';         // 'intro'（カウントダウン） / 'fight' / 'over'
        this.rule = info.rule || PvpBattle.normRule(null);   // 対戦の設定（ホストの 'v' の cf でも直す）
        this.tl = null;               // 残り時間（届いた物）
        this.koShown = 0;             // K.O. を出したラウンド
        this.time = Math.max(0, info.at - PvpBattle.COUNTDOWN);
        this.goAt = performance.now() + Math.max(0, PvpBattle.COUNTDOWN - info.at) * 1000;
        this.resultTimer = 0;
        this.winner = null;
        this.why = '';
        this.interp = Math.max(PvpBattle.INTERP_MS, Math.round(1000 / (PvpBattle.TICK_HZ[this.roster.length] || 6)) + 60);
        this.ui = PvpBattle.getUI();
    }
    
    get isOver() { return this.state === 'over'; }
    get isFrozen() { return false; }
    get isCinematic() { return false; }
    get isDuel() { return this.mode === 'ffa' && this.roster.length === 2; }
    pts(side) { return this.points.get(side) || 0; }
    gone(pid) { return this.left.has(pid) || performance.now() - (this.lastSeen.get(pid) || 0) > PvpBattle.LOST_MS; }
    get referee() { const r = this.roster.find(x => !this.gone(x.pid)); return r ? r.pid : null; }
    nameOf(side) {
        if (this.mode === 'team') return PvpBattle.TEAM_NAMES[side] || '？';
        const r = this.roster.find(x => x.pid === side);
        return r ? r.name : '？';
    }
    pointsText() {
        if (this.isDuel) return `${this.pts(this.roster[0].side)} - ${this.pts(this.roster[1].side)}`;
        if (this.mode === 'team') return `赤 ${this.pts('A')} - ${this.pts('B')} 青`;
        return this.sides.map(s => `${this.nameOf(s)} ${this.pts(s)}`).join('・');
    }
    title() {
        if (this.isDuel) return `${this.roster[0].name} vs ${this.roster[1].name}`;
        return PvpBattle.modeText(this.mode, this.roster.length);
    }
    
    begin() {
        const now = performance.now();
        for (const m of this.roster) this.lastSeen.set(m.pid, now);
        this.channel = Net.join(`hoshinoko-party-${this.party.id}`, this.key, { w: 1, at: Date.now() }, {
            v: (m) => this.onRemote(m),
            x: (m) => { if (m && this.puppets.has(m.s) && !this.left.has(m.s)) { this.left.add(m.s); const o = this.puppets.get(m.s); o.currentHP = 0; o.dying = true; } },
            presence: (list) => this.checkSeat(list)
        });
        this.game.startPvpBattle(this);
    }
    
    checkSeat(list) {
        if (this.seatChecked || this.isOver) return;
        if (!list.some(x => x.key === this.key)) return;
        this.seatChecked = true;
        if (!WatchBar.seatOk(list, this.key)) {
            this.tavern.toast(`観戦の席がいっぱいです（1つの戦いに${CoopBattle.MAX_WATCH}人まで）`, 4);
            WatchBar.leaveSoon(this.game);
        }
    }
    
    // game.startPvpBattle から：フィールドを置いた後
    attach() {
        const game = this.game, map = game.map;
        const w = map.width * map.tileSize, h = map.height * map.tileSize;
        const c = PvpBattle.prototype.fieldCenter.call(this, map, w, h);
        game.player.position = c.clone();
        game.hidePlayerForWatch();
        for (const r of this.roster) {
            const pos = map.findFreeSpot(c.add(new Vector2(...PvpBattle.spawnOffset(r, this.mode))), game.player.getFootBox(), 200);
            const o = new PvpOpponent(this, pos, r.gender, r.name);
            o.pid = r.pid;
            o.color = PvpBattle.colorOf(r, this.mode);
            o.puppet.direction = PvpBattle.spawnDir(r, this.mode);
            o.map = map;
            game.enemySpawner.enemies.push(o);
            this.puppets.set(r.pid, o);
        }
        this.followWatched(true);
        this.showHud();
        WatchBar.show(this);
        this.updateWatchName();
        this.showBanner('観戦中', `${this.title()}　─　${PvpBattle.FIELDS[this.field].name}`, 'boss');
        playBGM('bgm_boss');
    }
    
    claim() {}   // 観戦する人は当てない
    
    stop() {
        if (this.channel) this.channel.leave();
        this.channel = null;
        WatchBar.hide();
        PvpBattle.prototype.stop.call(this);
    }
    
    // ---------- 見る人 ----------
    switchWatch(d) {
        const n = this.roster.length;
        for (let k = 1; k <= n; k++) {
            const i = (this.watchIdx + d * k + n * 4) % n;
            if (!this.left.has(this.roster[i].pid)) { this.watchIdx = i; break; }
        }
        this.followWatched(true);
        this.updateWatchName();
        playSE('ui_cursor');
    }
    
    watched() { return this.puppets.get(this.roster[this.watchIdx].pid); }
    
    followWatched(snap = false) {
        const o = this.watched();
        if (!o) return;
        const cam = this.game.camera;
        if (cam.target !== o.puppet) { cam.follow(o.puppet); if (snap) cam.snapToTarget(); }
    }
    
    updateWatchName() { WatchBar.setName(`${this.roster[this.watchIdx].name} を見ています`); }
    
    // ---------- 毎フレーム ----------
    update(dt) {
        const now = performance.now();
        if (!this.game.inputBlocked) WatchBar.handleKeys(this, this.game.input);
        this.followWatched();
        if (this.state === 'intro') {
            const left = (this.goAt - now) / 1000;
            if (left <= 0) { this.state = 'fight'; this.showCount('GO!', true); setTimeout(() => this.showCount(''), 700); }
            else if (left <= 3) this.showCount(String(Math.ceil(left)));
        } else if (this.state === 'fight') {
            this.time += dt;
            // 通信が切れた・離脱した人：残ったのが1人（1チーム）だけなら、その勝ち（みんな切れた時は、観戦を終わる）
            const present = this.sides.filter(s => this.roster.some(r => r.side === s && !this.gone(r.pid)));
            if (!present.length) this.finish(null, 'みんな通信が切れました', true);
            else if (present.length === 1) this.finish(present[0], this.roster.some(r => this.left.has(r.pid)) ? '相手が離脱しました' : '相手の通信が切れました');
            // 時間切れなのに結果が届かない
            else if (this.time > this.rule.tm * 60 + 30 + 6 * this.rule.pt) this.finish(null, '結果が届きませんでした', true);
        } else if (this.resultTimer > 0) {
            this.resultTimer -= dt;
            if (this.resultTimer <= 0) this.showResult();
        }
        this.updateHud();
    }
    
    // 戦っている人の様子（'v'）。ほかの人（観戦の人など）からの物は使わない
    onRemote(m) {
        if (!m || !this.puppets.has(m.s) || this.left.has(m.s)) return;
        this.lastSeen.set(m.s, performance.now());
        const o = this.puppets.get(m.s);
        o.push(m);
        if (this.state === 'intro' && m.st === 'f') { this.state = 'fight'; this.showCount(''); }
        // 当てられた人が送ってきた、本当に減った数：その人の上に数字を出す
        if (Array.isArray(m.a)) for (const a of m.a) {
            const d = Array.isArray(a) ? Math.round(Number(a[1]) || 0) : 0;
            if (d > 0 && d <= PvpBattle.MAX_HIT) { this.game.damageNumbers.add(d, o); o.hitFlashTimer = 0.12; }
        }
        if (Array.isArray(m.c) && m.c.length) PvpBattle.prototype.showRemoteCasts.call(this, m.c.slice(0, 4));
        // 点（審判の物）・残り時間・設定（ホストの物）
        const ref = m.s === this.referee;
        if (ref && Array.isArray(m.pt)) for (const x of m.pt) if (Array.isArray(x) && this.points.has(x[0])) this.points.set(x[0], Math.max(0, Math.floor(Number(x[1]) || 0)));
        if (typeof m.tl === 'number') this.tl = this.tl === null ? m.tl : Math.min(this.tl + 1, Math.max(m.tl, this.tl - 1));
        if (Array.isArray(m.cf) && m.s === this.info.h) this.rule = PvpBattle.normRule({ tm: m.cf[0], pt: m.cf[1] });
        if (this.isOver) return;
        // 終わり（時間切れ・点が決まった・ほかの人がいなくなった）
        if (m.e && typeof m.e.r === 'string') {
            if (m.e.r === 'd') { this.finish(null, m.e.k === 't' ? '時間切れ' : ''); return; }
            if (this.points.has(m.e.r)) { this.finish(m.e.r, m.e.k === 't' ? '時間切れ' : m.e.k === 'l' ? '' : this.pointsText()); return; }
        }
        // ラウンドの K.O.（審判が決めた点）
        if (ref && m.rk && Number(m.rk.r) > this.koShown) {
            this.koShown = Number(m.rk.r);
            const w = typeof m.rk.w === 'string' && this.points.has(m.rk.w) ? m.rk.w : '';
            this.showBanner('K.O.!', w ? `${this.nameOf(w)}が1点　${this.pointsText()}` : `相打ち　${this.pointsText()}`, 'boss');
            playSE('boss_down');
        }
    }
    
    finish(winner, why, lostAll = false) {
        if (this.isOver) return;
        this.state = 'over';
        this.winner = winner;
        this.why = why || '';
        this.lostAll = lostAll;
        this.resultTimer = 2.4;
        const main = lostAll ? '観戦終了' : winner ? `${this.nameOf(winner)}の勝ち！` : '引き分け';
        this.showBanner(main, this.why, winner ? 'victory' : 'defeat');
        playSE(winner ? 'boss_down' : 'ui_cancel');
        // 勝った人（チームは1人目）を映す
        const r = winner ? this.roster.find(x => x.side === winner && !this.left.has(x.pid)) : null;
        const o = r ? this.puppets.get(r.pid) : null;
        if (o) this.game.camera.follow(o.puppet);
    }
    
    // ---------- 表示 ----------
    // 1対1：2人の HP（上が1人目・下が2人目）と2人の点 / 3人以上・チーム戦：みんなの札（pvp_battle.js の buildBoard）
    showHud() {
        const u = this.ui;
        document.body.dataset.battle = 'pvp';
        document.body.dataset.coop = '1';
        document.body.dataset.waves = 'off';
        if (u.hud) u.hud.dataset.mode = this.isDuel ? 'watch' : 'multi';
        if (this.isDuel) {
            const [a, b] = this.roster;
            if (u.meName) u.meName.textContent = a.name;
            if (u.opName) u.opName.textContent = b.name;
            if (u.plMe) u.plMe.textContent = a.name;
            if (u.plOp) u.plOp.textContent = b.name;
        } else this.board = PvpBattle.buildBoard(u, this.roster, this.mode, null);
        if (u.hud) u.hud.classList.add('show');
        this._ptsKey = '';
        this.updateHud();
    }
    hpRate(pid) { const o = this.puppets.get(pid); return o && o.maxHP ? Math.max(0, o.currentHP) / o.maxHP : 0; }
    updateHud() {
        const u = this.ui;
        if (!u.hud) return;
        if (this.isDuel) {
            const a = this.puppets.get(this.roster[0].pid), b = this.puppets.get(this.roster[1].pid);
            if (!a || !b) return;
            const set = (fill, txt, hp, mhp) => {
                const k = mhp > 0 ? Math.max(0, Math.min(1, hp / mhp)) : 0;
                if (fill) fill.style.width = (k * 100).toFixed(1) + '%';
                if (txt) { const s = `${Math.ceil(Math.max(0, hp))} / ${mhp}`; if (txt.textContent !== s) txt.textContent = s; }
            };
            set(u.meFill, u.meHp, a.currentHP, a.maxHP);
            set(u.opFill, u.opHp, b.currentHP, b.maxHP);
            if (u.opTrail) u.opTrail.style.width = '0%';
            PvpBattle.setPoints(u, this.pts(this.roster[0].side), this.pts(this.roster[1].side), this.rule.pt, this);
        } else if (this.board) {
            PvpBattle.updateBoard(this.board, (pid) => this.hpRate(pid), (s) => this.pts(s), this.rule.pt, (pid) => this.gone(pid), (pid) => { const o = this.puppets.get(pid); return !o || !o.isAlive(); });
        }
        PvpBattle.setTimer(u, this.tl !== null ? this.tl : this.rule.tm * 60 - this.time, this.state === 'fight');
        let rd = 1;
        for (const o of this.puppets.values()) rd = Math.max(rd, o.rd || 1);
        const r = `ROUND ${rd}`;
        if (u.round && u.round.textContent !== r) u.round.textContent = r;
        const f = `${PvpBattle.FIELDS[this.field].name}（観戦中）　${PvpBattle.ruleText(this.rule)}`;
        if (u.field && u.field.textContent !== f) u.field.textContent = f;
    }
    
    showResult() {
        const u = this.ui;
        if (!u.result) return;
        u.rTitle.textContent = '観戦終了';
        u.rSub.textContent = this.lostAll ? this.why : this.winner ? `${this.nameOf(this.winner)}の勝利${this.why ? `（${this.why}）` : ''}` : `引き分け${this.why ? `（${this.why}）` : ''}`;
        u.result.classList.remove('win');
        const t = Math.floor(this.time);
        const rows = [['フィールド', PvpBattle.FIELDS[this.field].name], ['対戦の形', PvpBattle.modeText(this.mode, this.roster.length)], ['ルール', PvpBattle.ruleText(this.rule)],
            ['点', this.pointsText()], ['戦った時間', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`]];
        for (const m of this.roster) {
            const o = this.puppets.get(m.pid);
            rows.push([`${m.name}の残りHP`, this.left.has(m.pid) ? '離脱' : o ? `${Math.max(0, Math.ceil(o.currentHP))} / ${o.maxHP}` : '─']);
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
    
    handleResultKeys(input) { if (this.nav) this.nav.handle(input); }
    
    // みんなの名前と HP（頭の上）。名前の色は、その人（チーム）の色
    drawWorld(ctx, cam) {
        for (const m of this.roster) {
            const o = this.puppets.get(m.pid);
            if (!o || this.left.has(m.pid)) continue;
            const p = o.puppet;
            const x = Math.round(p.position.x - cam.x), y = Math.round(p.position.y - cam.y - p.drawSize / 2 - 6);
            ctx.save();
            ctx.font = 'bold 15px "DotGothic16", sans-serif';
            ctx.textAlign = 'center';
            ctx.lineWidth = 4;
            ctx.strokeStyle = 'rgba(10, 6, 20, 0.9)';
            ctx.strokeText(o.label, x, y - 10);
            ctx.fillStyle = o.color || '#ffe9a0';
            ctx.fillText(o.label, x, y - 10);
            const w = 60, k = o.maxHP > 0 ? Math.max(0, o.currentHP / o.maxHP) : 0;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            ctx.fillRect(x - w / 2 - 1, y - 6, w + 2, 7);
            ctx.fillStyle = o.color || '#5be37a';
            ctx.fillRect(x - w / 2, y - 5, w * k, 5);
            ctx.restore();
        }
    }
}
PvpWatch.prototype.showBanner = PvpBattle.prototype.showBanner;
PvpWatch.prototype.showCount = PvpBattle.prototype.showCount;

window.WatchBeacon = WatchBeacon;
window.WatchInfo = WatchInfo;
window.WatchBar = WatchBar;
window.PvpWatch = PvpWatch;
