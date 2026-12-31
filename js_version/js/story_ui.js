// メインストーリーの画面の表示（index.html の #story-ui）
//   会話の窓（名前・立ち絵・文字送り・選ぶ物・スキップ・ログ）/ 調べるボタン / クエストの目標 / 操作の説明 / 知らせ
//   章の札（序章・第1章…）/ メニュー（持ち物・装備・魔法・クエスト・ワールドマップ・会話ログ・セーブ・メインメニューへ）/ 章の終わり
// 遊び方の決まり（進め方・保存）は story_scene.js。ここは表示と、押した時に scene の関数を呼ぶだけ
class StoryUI {
    constructor(scene) {
        this.scene = scene;
        const $ = (id) => document.getElementById(id);
        this.$ = $;
        this.root = $('story-ui');
        this.el = {
            quest: $('st-quest'), questKind: $('stq-kind'), questName: $('stq-name'), questObj: $('stq-obj'),
            area: $('st-area'), gets: $('st-gets'), act: $('st-act'), hint: $('st-hint'), hintText: $('st-hint-text'), hintClose: $('st-hint-close'),
            toast: $('st-toast'), dialog: $('st-dialog'), catcher: $('std-catch'), box: $('std-box'),
            portrait: $('std-portrait'), pCanvas: $('std-pcanvas'), pImg: $('std-pimg'),
            name: $('std-name'), text: $('std-text'), next: $('std-next'), skip: $('std-skip'), logBtn: $('std-log'), choices: $('std-choices'),
            card: $('st-card'), cardTitle: $('stc-title'), cardSub: $('stc-sub'),
            log: $('st-log'), logList: $('stl-list'), logClose: $('stl-close'),
            menu: $('st-menu'), menuPanel: $('stm-panel'), menuHero: $('stm-hero'), menuBody: $('stm-body'), menuTitle: $('stm-title'),
            left: $('st-left'), bag: $('st-bag'),
            end: $('st-end'), endTitle: $('ste-title'), endText: $('ste-text'), endContinue: $('ste-continue'), endMenu: $('ste-menu')
        };
        this.typing = null;      // { full, shown, t }
        this.logLines = [];
        this.menuTab = null;
        this.bind();
    }
    
    bind() {
        const E = this.el, S = this.scene;
        const on = (el, fn) => { if (el) el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (S.game.screens.busy) return; if (window.pressEffect) pressEffect(el); fn(el); }); };
        on(E.act, () => S.interact());
        on(E.hintClose, () => this.hideHint());
        // 会話：窓・画面のどこを押しても次へ（選ぶ物を出している時は、その中から選ぶ）
        const adv = (e) => { e.preventDefault(); e.stopPropagation(); if (!E.choices.hidden) return; S.advance(); };
        if (E.catcher) E.catcher.addEventListener('click', adv);
        if (E.box) E.box.addEventListener('click', adv);
        on(E.skip, () => S.skipDialog());
        on(E.logBtn, () => this.openLog(true));
        // メニューから開いたログは、閉じるとメニューに戻る
        on(E.logClose, () => { if (this._logFromMenu) S.toggleMenu(); else this.openLog(false); });
        // メニュー
        for (const b of this.root.querySelectorAll('[data-stm]')) on(b, () => this.menuAction(b.dataset.stm));
        // バッグのボタン（持ち物・装備・魔法）/ 今のクエスト（押すとクエストのメニュー）
        on(E.bag, () => S.toggleMenu(undefined, 'bag'));
        on(E.quest, () => this.openQuests());
        on(E.endContinue, () => S.afterChapterEnd(false));
        on(E.endMenu, () => S.afterChapterEnd(true));
    }
    
    show(v) {
        this.root.classList.toggle('show', !!v);
        if (!v) {
            this.hideDialog(); this.hideHint(); this.clearGets(); if (this.$('st-levelup')) this.$('st-levelup').hidden = true; this.showMenu(false); this.openLog(false); this.showCard(null); this.showEnd(false); this.setAct(null); this.setQuest(null);
            const hud = this.$('hud-left');
            if (hud) hud.classList.remove('st-thru');
            for (const el of [this.el.quest, this.el.hint, this.el.toast]) if (el) el.classList.remove('st-thru');
        } else this.layout(true);
    }
    
    // ---------- 置き場所（毎フレーム。重い所は 0.12 秒に1回） ----------
    // 左の列（今のクエスト・操作の説明・知らせ）は、左上のステータス（HP・ST・星力・レベル）のすぐ下に置く
    // PC のバッグのボタンは、ゲーム画面の左下（スマホは CSS でスティックの右下）
    // 主人公が左の列・ステータスと重なったら、うすくして後ろが見えるようにする
    layout(force = false) {
        const now = performance.now();
        if (!force && now - (this._layoutAt || 0) < 120) return;
        this._layoutAt = now;
        const cont = this.$('game-container');
        if (!cont) return;
        const cr = cont.getBoundingClientRect();
        const k = cr.width / 1280 || 1;
        const hud = this.$('hud-left');
        // ステータスの下のはし（ゲーム画面の座標）。ステータスを出していない時（回想）は前の場所のまま
        if (hud && hud.offsetParent !== null) {
            const hr = hud.getBoundingClientRect();
            if (hr.height > 0) this._leftTop = Math.round((hr.bottom - cr.top) / k + 4);
        }
        if (this.el.left) this.el.left.style.top = `${this._leftTop || 190}px`;
        const touch = document.body.classList.contains('touch');
        // 手に入れた物：右上の全体マップのすぐ下（全体マップを出していない時は右上）
        const mm = this.$('minimap');
        if (this.el.gets) {
            let top = 12;
            if (mm && mm.offsetParent !== null) { const r = mm.getBoundingClientRect(); if (r.height) top = Math.round((r.bottom - cr.top) / k + 8); }
            this.el.gets.style.top = `${top}px`;
        }
        // スマホの調べる・採取のボタン：下のまん中より少し右（画面のまん中と回避のボタンの間）。回避のボタンと下をそろえる
        // 村・家の中（攻撃のボタンを出さない所）も同じ場所（回避のボタンは見えないだけで、場所は測れる）
        const act = this.el.act, dodge = this.$('btn-dodge');
        if (act) {
            const dr = touch && dodge && dodge.offsetParent !== null ? dodge.getBoundingClientRect() : null;
            if (dr && dr.width) {
                const vw = window.innerWidth;
                const aw = act.offsetWidth ? act.getBoundingClientRect().width : 0;
                // ボタンのまん中を「画面のまん中」と「回避のボタンの左はし」のまん中に。回避のボタンとは半分の幅ぶんあける
                let rightEdge = (vw / 2 + dr.left) / 2 + aw / 2;
                rightEdge = Math.min(rightEdge, dr.left - dr.width * 0.5);
                const right = Math.max(12, (cr.right - rightEdge) / k);
                const bottom = Math.max(12, (cr.bottom - dr.bottom) / k);
                act.style.right = `${Math.round(right)}px`;
                act.style.bottom = `${Math.round(bottom)}px`;
            } else { act.style.right = ''; act.style.bottom = ''; }
        }
        // バッグのボタン（画面の外に置いているので、ゲーム画面に合わせる）
        const bag = this.el.bag;
        if (bag) {
            if (touch) {
                // スマホ：下のまん中より少し左（スティックのいつもの場所と画面のまん中の間）。スティックと下をそろえる
                // 設定でスティックを動かしても、スティックの右に少しあけてついていく
                const sb = this.$('stick-base');
                bag.style.width = ''; bag.style.height = '';
                if (sb && sb.offsetParent !== null && !sb.classList.contains('active')) {
                    const r = sb.getBoundingClientRect();
                    if (r.width) {
                        const vmin = Math.min(window.innerWidth, window.innerHeight) / 100;
                        const bs = bag.offsetWidth || 56;
                        const mid = (r.right + window.innerWidth / 2) / 2 - bs / 2;
                        const left = Math.min(window.innerWidth - bs - 4, Math.max(r.right + 5 * vmin, mid));
                        bag.style.left = `${Math.round(left)}px`;
                        bag.style.top = `${Math.round(r.bottom - bs)}px`;
                        bag.style.bottom = 'auto';
                    }
                }
            } else {
                bag.style.bottom = '';
                const s = 64 * k;
                bag.style.width = `${s}px`; bag.style.height = `${s}px`;
                bag.style.left = `${cr.left + 18 * k}px`;
                bag.style.top = `${cr.top + (720 - 40 - 64) * k}px`;
            }
        }
        // 主人公と重なった物をうすく
        const S = this.scene, p = S.game.player, cam = S.game.camera;
        if (!p || !cam || !S.playerVisible) return;
        const px = p.position.x - cam.position.x, py = p.position.y - cam.position.y;
        const box = { l: px - 36, r: px + 36, t: py - 52, b: py + 44 };
        const hit = (el) => {
            if (!el || el.hidden || el.offsetParent === null) return false;
            const r = el.getBoundingClientRect();
            if (!r.width) return false;
            const l = (r.left - cr.left) / k, t = (r.top - cr.top) / k, rr = (r.right - cr.left) / k, b = (r.bottom - cr.top) / k;
            return box.r > l && box.l < rr && box.b > t && box.t < b;
        };
        for (const el of [hud, this.el.quest, this.el.hint, this.el.toast, this.el.gets]) if (el) el.classList.toggle('st-thru', hit(el));
    }
    
    // ---------- 調べるボタン ----------
    setAct(label) {
        const b = this.el.act;
        if (!b) return;
        const was = b.hidden;
        b.hidden = !label;
        if (label && b.textContent !== label) b.textContent = label;
        if (label && was) this.layout(true);   // 出た時に、すぐ正しい場所へ（幅で場所が決まるので）
    }
    
    // ---------- クエストの目標（上のまん中） ----------
    setQuest(info) {
        const E = this.el;
        if (!E.quest) return;
        E.quest.hidden = !info;
        if (!info) return;
        const key = JSON.stringify(info);
        if (key === this._questKey) return;
        this._questKey = key;
        E.questKind.textContent = info.kind;
        E.questName.textContent = info.name;
        E.quest.classList.toggle('tracked', !!info.tracked);
        E.questObj.innerHTML = '';
        for (const row of info.rows) {
            const d = document.createElement('div');
            d.className = 'stq-row' + (row.met ? ' met' : '');
            d.textContent = (row.met ? '✔ ' : '▸ ') + row.text;
            E.questObj.appendChild(d);
        }
        E.quest.classList.remove('flash'); void E.quest.offsetWidth; E.quest.classList.add('flash');
    }
    
    // ---------- マップの名前（入った時に少し出す） ----------
    showArea(name) {
        const a = this.el.area;
        if (!a || !name) return;
        a.textContent = name;
        a.hidden = false;
        a.classList.remove('show'); void a.offsetWidth; a.classList.add('show');
        clearTimeout(this._areaTimer);
        this._areaTimer = setTimeout(() => { a.hidden = true; }, 3200);
    }
    
    // ---------- 操作の説明 ----------
    showHint(text) {
        const E = this.el;
        if (!E.hint) return;
        E.hintText.textContent = text;
        E.hint.hidden = false;
        E.hint.classList.remove('show'); void E.hint.offsetWidth; E.hint.classList.add('show');
        clearTimeout(this._hintTimer);
        this._hintTimer = setTimeout(() => this.hideHint(), 14000);
    }
    hideHint() { if (this.el.hint) this.el.hint.hidden = true; clearTimeout(this._hintTimer); }
    
    // ---------- 知らせ ----------
    toast(text, sec = 2.6) {
        const t = this.el.toast;
        if (!t) return;
        t.textContent = text;
        t.style.setProperty('--sec', sec + 's');
        t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    }
    
    // ---------- 手に入れた物（右上の全体マップの下に並べる。新しい物が上・5つまで） ----------
    // prog：{ have, need }（クエストで集めている物の時だけ）
    showGet(id, it, n = 1, prog = null) {
        const box = this.el.gets;
        if (!box || !it) return;
        const row = document.createElement('div');
        row.className = 'st-get';
        const icon = document.createElement('i');
        const img = StoryAssets.get(`icons.${id}`);
        if (img && img.src) icon.style.backgroundImage = `url("${img.src}")`;
        else { const dot = document.createElement('b'); dot.style.background = it.color || '#ffd76a'; icon.appendChild(dot); }
        row.appendChild(icon);
        const name = document.createElement('span');
        name.textContent = it.name;
        row.appendChild(name);
        const num = document.createElement('span');
        num.className = 'n';
        num.textContent = `×${n}`;
        row.appendChild(num);
        if (prog) {
            const q = document.createElement('span');
            q.className = 'q' + (prog.have >= prog.need ? ' done' : '');
            q.textContent = `${Math.min(prog.have, prog.need)}/${prog.need}`;
            row.appendChild(q);
        }
        box.prepend(row);
        while (box.children.length > 5) box.lastElementChild.remove();
        setTimeout(() => { row.classList.add('out'); setTimeout(() => row.remove(), 450); }, 2600);
    }
    clearGets() { if (this.el.gets) this.el.gets.innerHTML = ''; }
    
    // ---------- レベルアップ（画面のまん中の上に大きく出す） ----------
    // up：{ hp, attack, defense }（上がった分）
    showLevelUp(from, to, up = {}) {
        const box = this.$('st-levelup');
        if (!box) return;
        this.$('stlu-lv').textContent = `Lv.${from}　→　Lv.${to}`;
        const parts = [];
        if (up.hp) parts.push(`HP +${up.hp}`);
        if (up.attack) parts.push(`攻撃 +${up.attack}`);
        if (up.defense) parts.push(`防御 +${up.defense}`);
        this.$('stlu-stats').textContent = parts.join('　');
        box.hidden = false;
        box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
        if (this.el.area) this.el.area.hidden = true;   // マップの名前と重ならないように
        clearTimeout(this._luTimer);
        this._luTimer = setTimeout(() => { box.hidden = true; }, 3000);
    }
    
    // ---------- 会話 ----------
    // line：{ name, text, who（人の id。null ならナレーション）, face, narr }
    showLine(line) {
        const E = this.el;
        E.dialog.hidden = false;
        E.choices.hidden = true;
        E.choices.innerHTML = '';
        const narr = !line.who;
        // 夢の中の声：名前・立ち絵なしで、ぼんやり出す。[ ] の中はほとんど聞こえない。clear は最後のはっきり聞こえる言葉
        E.dialog.classList.toggle('narr', narr && !line.voice);
        E.dialog.classList.toggle('voice', !!line.voice);
        E.dialog.classList.toggle('voice-clear', !!line.clear);
        E.dialog.classList.toggle('voice-low', !!line.low);
        E.name.textContent = narr ? '' : line.name;
        E.name.hidden = narr;
        this.setPortrait(narr ? null : line.who, line.face);
        const marks = StoryUI.parseFaint(line.text);
        const plain = marks.map(m => m.ch).join('');
        this.typing = { full: plain, shown: 0, t: 0, marks: marks.some(m => m.faint) ? marks : null, cps: line.voice ? (line.clear ? 7 : 16) : 0 };
        E.text.textContent = '';
        E.next.hidden = true;
        this.logLines.push({ name: narr ? '' : line.name, text: line.voice ? marks.map(m => (m.faint ? '…' : m.ch)).join('').replace(/…{3,}/g, '……') : plain });
        if (this.logLines.length > 200) this.logLines.shift();
    }
    
    setPortrait(who, face) {
        const E = this.el, S = this.scene;
        if (!E.portrait) return;
        if (!who) { E.portrait.hidden = true; return; }
        const def = StoryData.char(who) || {};
        const gender = S.state ? S.state.hero.gender : 'male';
        const base = who === 'hero' ? `hero_${gender}` : who;
        const f = face || 'normal';
        const img = StoryAssets.get(`portrait.${base}.${f}`) || StoryAssets.get(`portrait.${base}.normal`);
        // 立ち絵がない人（赤ん坊・追手）は出さない
        if (!img && !def.look && who !== 'hero') { E.portrait.hidden = true; return; }
        E.portrait.hidden = false;
        E.portrait.classList.toggle('star', def.kind === 'star');
        if (img) {
            E.pImg.hidden = false; E.pCanvas.hidden = true;
            if (E.pImg.getAttribute('src') !== img.src) E.pImg.src = img.src;
        } else {
            E.pImg.hidden = true; E.pCanvas.hidden = false;
            const c = StoryArt.portrait(who, def.look, f, gender);
            const g = E.pCanvas.getContext('2d');
            g.clearRect(0, 0, E.pCanvas.width, E.pCanvas.height);
            g.drawImage(c, 0, 0, E.pCanvas.width, E.pCanvas.height);
        }
    }
    
    // [ ] でかこんだ所を「ほとんど聞こえない」にする：[{ ch, faint }] の並び
    static parseFaint(text) {
        const out = [];
        let faint = false;
        for (const ch of String(text || '')) {
            if (ch === '[') { faint = true; continue; }
            if (ch === ']') { faint = false; continue; }
            out.push({ ch, faint });
        }
        return out;
    }
    
    // n 文字目まで出す（ほとんど聞こえない所は、うすい字）
    renderTyping(n) {
        const T = this.typing, el = this.el.text;
        if (!T.marks) { el.textContent = T.full.slice(0, n); return; }
        el.textContent = '';
        let run = '', runFaint = null;
        const flush = () => {
            if (!run) return;
            if (runFaint) { const s = document.createElement('span'); s.className = 'faint'; s.textContent = run; el.appendChild(s); }
            else el.appendChild(document.createTextNode(run));
            run = '';
        };
        for (let i = 0; i < n; i++) {
            const m = T.marks[i];
            if (m.faint !== runFaint) { flush(); runFaint = m.faint; }
            run += m.ch;
        }
        flush();
    }
    
    // 文字送り（1秒に StoryUI.CPS 文字。夢の声はゆっくり）。true：全部出た
    updateTyping(dt) {
        const T = this.typing;
        if (!T) return true;
        if (T.shown >= T.full.length) return true;
        T.t += dt * (T.cps || StoryUI.CPS);
        const n = Math.min(T.full.length, Math.floor(T.t));
        if (n !== T.shown) { T.shown = n; this.renderTyping(n); }
        if (T.shown >= T.full.length) this.el.next.hidden = false;
        return T.shown >= T.full.length;
    }
    finishTyping() {
        const T = this.typing;
        if (!T) return;
        T.shown = T.full.length;
        this.renderTyping(T.full.length);
        this.el.next.hidden = false;
    }
    get typingDone() { return !this.typing || this.typing.shown >= this.typing.full.length; }
    
    // 選ぶ物：options [{ text }]。選んだら onPick(i)
    showChoices(options, onPick) {
        const E = this.el;
        E.dialog.hidden = false;
        E.choices.hidden = false;
        E.choices.innerHTML = '';
        E.next.hidden = true;
        options.forEach((o, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ui-btn std-choice' + (i === 0 ? ' focused' : '');
            b.dataset.nav = '';
            b.textContent = o.text;
            b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (window.pressEffect) pressEffect(b); onPick(i); });
            E.choices.appendChild(b);
        });
        this.choiceNav = new UINav(E.choices, 'vertical');
    }
    
    hideDialog() {
        const E = this.el;
        if (!E.dialog) return;
        E.dialog.hidden = true;
        E.choices.hidden = true;
        E.choices.innerHTML = '';
        this.choiceNav = null;
        this.typing = null;
    }
    
    // ---------- 会話ログ ----------
    openLog(v) {
        const E = this.el;
        if (!E.log) return;
        this.logOpen = !!v;
        E.log.hidden = !v;
        document.body.classList.toggle('st-log-open', !!v);   // スマホのスティックを出さない（ボタンを押せるように）
        if (v) {
            E.logList.innerHTML = '';
            for (const l of this.logLines.slice(-80)) {
                const d = document.createElement('div');
                d.className = 'stl-line' + (l.name ? '' : ' narr');
                if (l.name) { const b = document.createElement('b'); b.textContent = l.name; d.appendChild(b); }
                const s = document.createElement('span'); s.textContent = l.text; d.appendChild(s);
                E.logList.appendChild(d);
            }
            if (!this.logLines.length) E.logList.textContent = 'まだ会話はありません。';
            E.logList.scrollTop = E.logList.scrollHeight;
            this.logNav = new UINav(E.log, 'vertical');
        } else this.logNav = null;
    }
    
    // ---------- 章の札 ----------
    showCard(card) {
        const E = this.el;
        if (!E.card) return;
        if (!card) { E.card.hidden = true; return; }
        E.card.hidden = false;
        E.card.classList.toggle('time', !!card.time);
        E.cardTitle.textContent = card.title || '';
        E.cardSub.textContent = card.sub || '';
        E.card.classList.remove('show'); void E.card.offsetWidth; E.card.classList.add('show');
    }
    
    // ---------- 章の終わり ----------
    showEnd(info) {
        const E = this.el;
        if (!E.end) return;
        E.end.hidden = !info;
        if (!info) { this.endNav = null; return; }
        E.endTitle.textContent = info.title;
        E.endText.textContent = info.text;
        this.endNav = new UINav(E.end, 'vertical');
    }
    
    // ---------- メニュー ----------
    // mode：'bag'（持ち物・装備・魔法）/ 'pause'（クエスト・ワールドマップ・会話ログ・セーブ・設定・メインメニューへ）
    // tab：最初に開く中身（省略：バッグは持ち物、一時停止は最初の画面）
    showMenu(v, mode = 'pause', tab) {
        const E = this.el;
        if (!E.menu) return;
        E.menu.hidden = !v;
        this.menuOpen = !!v;
        // 開いている間は、スマホのスティック・右上のボタン・バッグのボタンを出さない（メニューのボタンを押せるように）
        document.body.classList.toggle('st-menu-open', !!v);
        if (!v) { this.menuTab = null; this.menuMode = null; return; }
        this.menuMode = mode === 'bag' || mode === 'quest' ? mode : 'pause';
        E.menu.dataset.mode = this.menuMode;
        for (const b of this.root.querySelectorAll('#stm-panel [data-group]')) {
            const on = b.dataset.group.split(' ').includes(this.menuMode);
            b.hidden = !on;
            if (on) delete b.dataset.navSkip; else b.dataset.navSkip = '';
        }
        if (E.menuTitle) E.menuTitle.textContent = { bag: 'バッグ', quest: 'クエスト', pause: 'メニュー' }[this.menuMode];
        // クエストのメニュー：左は4つの分け方だけ（主人公の名前などは出さない）。数は、まだ終わっていないクエスト
        if (E.menuHero) E.menuHero.hidden = this.menuMode === 'quest';
        if (this.menuMode === 'quest') {
            const rows = this.scene.questList();
            for (const c of StoryQuests.CATS) {
                const b = this.root.querySelector(`#stm-panel [data-stm="qcat:${c.id}"]`);
                if (!b) continue;
                const n = rows.filter(r => StoryQuests.catOf(r.def) === c.id && r.state !== 'done').length;
                b.innerHTML = '';
                b.append(c.name);
                if (n) { const s = document.createElement('small'); s.className = 'stm-count'; s.textContent = n; b.appendChild(s); }
            }
        }
        this.renderMenuHero();
        this.openTab(tab !== undefined ? tab : this.menuMode === 'bag' ? 'items' : this.menuMode === 'quest' ? 'qcat:main' : null);
    }
    
    // クエストのメニューを開く（id：くわしく出すクエスト。省略なら追跡中・今のメインクエスト）
    openQuests(id = null) {
        const S = this.scene;
        const q = id ? { id, def: StoryData.quest(id) } : S.trackedQuest();
        this.questSel = q ? q.id : null;
        S.toggleMenu(true, 'quest', `qcat:${StoryQuests.catOf(q && q.def)}`);
    }
    
    renderMenuHero() {
        const S = this.scene, st = S.state, p = S.game.player, E = this.el;
        if (!E.menuHero || !st) return;
        const ch = StoryData.chapter(st.chapter);
        E.menuHero.innerHTML = '';
        const n = document.createElement('b'); n.textContent = st.hero.name;
        const l = document.createElement('span'); l.textContent = `Lv.${p ? p.level : st.level}　HP ${p ? Math.ceil(p.currentHP) : st.hp}/${p ? p.maxHP : '-'}`;
        const c = document.createElement('small'); c.textContent = ch ? `${ch.no}　${ch.title}` : '';
        const m = document.createElement('small'); m.textContent = `現在地：${S.fill((S.map && S.map.def.name) || '')}　${st.day || 1}日目`;
        E.menuHero.append(n, l, c, m);
    }
    
    menuAction(a) {
        const S = this.scene;
        if (a === 'resume') { S.toggleMenu(false); return; }
        if (a === 'exit') { this.openTab('exit'); return; }
        if (a === 'quests') { this.openQuests(); playSE('ui_select'); return; }
        if (a === 'exit_yes') { S.exitToMenu(); return; }
        if (a === 'exit_no') { this.openTab(null); return; }
        if (a === 'settings') {
            // 設定の画面を重ねて出す（閉じると、ゲームにもどる）
            S.toggleMenu(false);
            S.game.screens.openSettingsOverlay();
            return;
        }
        this.openTab(a);
    }
    
    // tab：null（最初）/ items / equip / magic / quests / world / log / save / exit
    // focus：開いた後にキーボードで選んでおくボタン（中身の作り直しの後に、同じボタンを選ぶため）
    openTab(tab, focus = null) {
        const E = this.el, S = this.scene;
        this.menuTab = tab;
        for (const b of this.root.querySelectorAll('[data-stm]')) b.classList.toggle('on', b.dataset.stm === tab);
        const body = E.menuBody;
        body.innerHTML = '';
        body.dataset.tab = tab || '';
        const h = (t) => { const x = document.createElement('h3'); x.textContent = t; body.appendChild(x); };
        const p = (t, cls = '') => { const x = document.createElement('p'); x.textContent = t; if (cls) x.className = cls; body.appendChild(x); return x; };
        const btn = (label, fn, cls = '', parent = body) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ui-btn stm-item ' + cls; b.dataset.nav = '';
            b.innerHTML = label;
            b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (window.pressEffect) pressEffect(b); fn(b); });
            parent.appendChild(b);
            return b;
        };
        if (!tab) {
            h('メニュー');
            p('左の項目を選んでください。ゲームは止まっています。持ち物・装備・魔法は、左下のバッグのボタンから見られます。', 'stm-note');
            const q = S.trackedQuest();
            if (q) {
                p(`今のクエスト：${q.def.name}`, 'stm-cur');
                for (const row of q.rows) p((row.met ? '✔ ' : '▸ ') + row.text, 'stm-obj');
                btn('クエストのくわしい内容を見る', () => this.openQuests(q.id));
            }
        } else if (tab === 'items') {
            S.setFlag('menuItemsChecked');
            h('持ち物');
            const list = Object.entries(S.state.items).filter(([, n]) => n > 0);
            if (!list.length) p('何も持っていない。', 'stm-note');
            const desc = p('', 'stm-desc');
            for (const [id, n] of list) {
                const it = StoryData.item(id) || { name: id, type: 'material', color: '#ccc' };
                const eq = Object.values(S.state.equip).includes(id);
                const use = it.type === 'consumable';
                const b = btn(`${this.iconHtml(id, it)}<span class="stm-iname">${it.name}${eq ? '<em>装備中</em>' : ''}</span><span class="stm-inum">×${n}</span>${use ? '<span class="stm-use">使う</span>' : ''}`, () => {
                    desc.textContent = it.desc || '';
                    if (use) S.useItem(id);
                });
                b.addEventListener('pointerenter', () => { desc.textContent = it.desc || ''; });
                b.addEventListener('focus', () => { desc.textContent = it.desc || ''; });
            }
            body.appendChild(desc);
            // 最初は、いちばん上の持ち物の説明（選ぶと変わる）
            const firstIt = list.length && StoryData.item(list[0][0]);
            desc.textContent = firstIt ? firstIt.desc || '' : '';
            desc.hidden = !list.length;
        } else if (tab === 'equip') {
            S.setFlag('menuEquipChecked');
            h('装備');
            const st = S.statsSummary();
            p(`攻撃 ${st.attack}（${st.baseAttack} + 武器 ${st.weapon}）　防御 ${st.defense}（${st.baseDefense} + 防具 ${st.armor}）`, 'stm-stats');
            const SLOTS = [['weapon', '武器'], ['shield', '盾'], ['head', '頭'], ['body', '体'], ['legs', '足']];
            for (const [slot, label] of SLOTS) {
                const id = S.state.equip[slot];
                const it = id ? StoryData.item(id) : null;
                const owned = S.ownedFor(slot);
                btn(`<span class="stm-slot">${label}</span><span class="stm-iname">${it ? it.name : 'なし'}</span><span class="stm-inum">${it ? (it.power ? `攻撃+${it.power}` : it.def ? `防御+${it.def}` : '') : ''}</span>${owned.length > (id ? 1 : 0) ? '<span class="stm-use">かえる</span>' : ''}`, () => {
                    if (!owned.length) { S.ui.toast('この場所に装備できる物を持っていない'); playSE('ui_error'); return; }
                    S.cycleEquip(slot);
                    this.openTab('equip');
                });
            }
            p('押すと、持っている物の中で入れかわります。', 'stm-note');
        } else if (tab === 'magic') {
            h('魔法');
            if ((S.state.starStage || 0) <= 0) {
                p('星力：未解放', 'stm-locked');
                p('まだ星力の使い方を知らない。魔法陣を一瞬で広げる力は、今は使えない。', 'stm-note');
            } else {
                const ids = S.state.magic || [];
                if (!ids.length) p('覚えている魔法陣はまだない。', 'stm-note');
                for (const id of ids) { const m = S.game.player && S.game.player.getMagicData(id); if (m) btn(`<span class="stm-iname">${m.name}</span><span class="stm-inum">MP${m.spCost}</span>`, () => {}); }
            }
        } else if (tab.startsWith('qcat:')) {
            // クエストのメニュー（メイン・サブ・ミニ・チャレンジのどれか）
            // 上：選んだクエストのくわしい内容（説明・目標・報告する人・ごほうび・追跡）/ 下：その分け方のクエストの一覧（押すと上に出す）
            const cat = StoryQuests.cat(tab.slice(5));
            h(cat.name);
            const rows = S.questList().filter(r => StoryQuests.catOf(r.def) === cat.id);
            if (!rows.length) { p('まだ、このクエストはありません。', 'stm-cur'); p(cat.desc, 'stm-note'); }
            else {
                const tracked = S.trackedQuest();
                if (!this.questSel || !rows.some(r => r.id === this.questSel)) this.questSel = tracked ? tracked.id : rows[0].id;
                const sel = rows.find(r => r.id === this.questSel);
                const isTracked = !!(tracked && tracked.id === sel.id);
                const d = document.createElement('div');
                d.className = 'stmq-detail ' + sel.state;
                d.innerHTML = `<div class="stmq-head"><span class="stmq-type"></span><b></b><span class="stmq-state"></span>${isTracked ? '<span class="stmq-track">追跡中</span>' : ''}</div><p class="stmq-desc"></p>`;
                d.querySelector('.stmq-type').textContent = (StoryQuests.TYPE_LABELS[sel.def.type] || '') + 'クエスト';
                d.querySelector('b').textContent = sel.def.name;
                d.querySelector('.stmq-state').textContent = StoryQuests.LABELS[sel.state];
                d.querySelector('.stmq-desc').textContent = sel.def.desc || '';
                const sec = (title) => { const x = document.createElement('div'); x.className = 'stmq-sec'; x.textContent = title; d.appendChild(x); };
                sec('目標');
                const objs = sel.state === 'reportable' ? [...sel.rows.map(o => ({ ...o, met: true })), { text: sel.def.reportText || '報告する', met: false }] : sel.rows;
                for (const o of objs) { const x = document.createElement('div'); x.className = 'stmq-obj' + (o.met || sel.state === 'done' ? ' met' : ''); x.textContent = (o.met || sel.state === 'done' ? '✔ ' : '▸ ') + o.text; d.appendChild(x); }
                if (sel.def.report) {
                    const who = StoryData.char(sel.def.report);
                    sec('報告する人');
                    const x = document.createElement('div'); x.className = 'stmq-obj'; x.textContent = who ? S.fill(who.name) : sel.def.report; d.appendChild(x);
                }
                const rw = sel.def.reward;
                if (rw && (rw.exp || rw.items)) {
                    sec('ごほうび');
                    const parts = [];
                    if (rw.exp) parts.push(`経験値 ${rw.exp}`);
                    for (const [id, n] of Object.entries(rw.items || {})) { const it = StoryData.item(id); parts.push(`${it ? it.name : id} ×${n}`); }
                    const x = document.createElement('div'); x.className = 'stmq-obj'; x.textContent = parts.join('、'); d.appendChild(x);
                }
                body.appendChild(d);
                if (sel.state !== 'done') {
                    const tb = btn(isTracked ? '★ 追跡中（押すと追跡をやめる）' : '☆ このクエストを追跡する（左上に出す）', () => {
                        S.setTracked(isTracked ? null : sel.id);
                        playSE('ui_select');
                        this.openTab(tab, 'track');
                    }, 'stmq-trackbtn' + (isTracked ? ' on' : ''), d);
                    tb.dataset.key = 'track';
                }
                const lt = document.createElement('div'); lt.className = 'stmq-sec stmq-listtitle'; lt.textContent = 'クエストの一覧（押すと、上にくわしく出ます）';
                body.appendChild(lt);
                for (const r of rows) {
                    const tr = tracked && tracked.id === r.id;
                    const b = btn(`<span class="stmq-type">${StoryQuests.TYPE_LABELS[r.def.type] || ''}</span><span class="stm-iname"></span>${tr ? '<span class="stmq-track">追跡中</span>' : ''}<span class="stmq-state">${StoryQuests.LABELS[r.state]}</span>`, () => {
                        this.questSel = r.id;
                        this.openTab(tab, `q:${r.id}`);
                    }, `stmq-row ${r.state}${r.id === sel.id ? ' sel' : ''}`);
                    b.querySelector('.stm-iname').textContent = r.def.name;
                    b.dataset.key = `q:${r.id}`;
                }
            }
        } else if (tab === 'world') {
            h('ワールドマップ');
            const c = document.createElement('canvas');
            c.width = 760; c.height = 430; c.className = 'stm-world';
            body.appendChild(c);
            this.drawWorld(c);
            p('光っている所：行ったことがある場所　／　？？？：まだ知らない場所', 'stm-note');
        } else if (tab === 'log') {
            this.showMenu(false);
            S.game.paused = true;
            this.openLog(true);
            S.game.pauseNav = this.logNav;
            this._logFromMenu = true;
            return;
        } else if (tab === 'save') {
            h('セーブ');
            const st = S.state;
            p(st.savedAt ? `最後にセーブした時：${new Date(st.savedAt).toLocaleString('ja-JP')}` : 'まだセーブしていない。', 'stm-note');
            p(`遊んだ時間：${StoryUI.timeText(st.playTime)}`, 'stm-note');
            btn('今の場所でセーブする', () => { S.save(true); this.openTab('save'); S.ui.toast('セーブしました'); });
            p('大事なイベントのあと・マップを移った時にも、自動でセーブします。', 'stm-note');
        } else if (tab === 'exit') {
            h('メインメニューへ');
            p('今の進行をセーブして、メインメニューに戻ります。', 'stm-note');
            btn('戻る', () => this.menuAction('exit_yes'), 'primary');
            btn('やめる', () => this.menuAction('exit_no'), 'back');
        }
        // キーボードで選ぶ：左の項目 → 右の中身の順
        S.game.pauseNav = new UINav(E.menuPanel, 'vertical');
        const first = tab ? ((focus && body.querySelector(`[data-key="${focus}"]`)) || body.querySelector('[data-nav]')) : null;
        if (!focus) body.scrollTop = 0;
        else if (first && first.scrollIntoView) first.scrollIntoView({ block: 'nearest' });
        if (first && S.game.pauseNav) { const i = S.game.pauseNav.items.indexOf(first); if (i >= 0) S.game.pauseNav.setIndex(i); }
        else if (S.game.pauseNav && tab) { const i = S.game.pauseNav.items.findIndex(b => b.dataset.stm === tab); if (i >= 0) S.game.pauseNav.setIndex(i); }
    }
    
    iconHtml(id, it) {
        const img = StoryAssets.get(`icons.${id}`);
        if (img) return `<img class="stm-icon" src="${img.src}" alt="">`;
        return `<i class="stm-icon dot" style="--c:${it.color || '#ccc'}"></i>`;
    }
    
    // ワールドマップ（仮）：地域の位置は maps.json の regions（x・y は 1000×700 の中の位置）
    drawWorld(c) {
        const g = c.getContext('2d'), S = this.scene, W = c.width, H = c.height;
        const k = Math.min(W / 1000, H / 700), ox = (W - 1000 * k) / 2, oy = (H - 700 * k) / 2;
        const X = (x) => ox + x * k, Y = (y) => oy + y * k;
        g.fillStyle = '#e8d8b0'; g.fillRect(0, 0, W, H);
        g.fillStyle = '#9ac0d8'; g.fillRect(0, 0, W, H);
        // 大陸（仮の陸地。形は maps.json の continent：land・islands・mountains・rivers）
        const C = StoryData.maps.continent || {};
        g.fillStyle = '#e8d8b0'; g.strokeStyle = '#8a6a3a'; g.lineWidth = 3;
        g.beginPath();
        const pts = C.land || [[60, 120], [200, 60], [380, 50], [560, 80], [720, 150], [880, 200], [930, 330], [900, 470], [800, 600], [640, 640], [440, 620], [260, 600], [120, 520], [50, 380]];
        pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
        g.closePath(); g.fill(); g.stroke();
        for (const is of (C.islands || [])) { g.beginPath(); g.ellipse(X(is.x), Y(is.y), is.rx * k, is.ry * k, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
        // 川・山（目じるし）
        g.strokeStyle = 'rgba(90, 140, 200, 0.75)'; g.lineWidth = 3 * k + 1;
        for (const rv of (C.rivers || [])) { g.beginPath(); rv.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); }
        g.fillStyle = 'rgba(120, 100, 80, 0.55)';
        for (const [mx, my] of (C.mountains || [])) { g.beginPath(); g.moveTo(X(mx - 18), Y(my + 12)); g.lineTo(X(mx), Y(my - 14)); g.lineTo(X(mx + 18), Y(my + 12)); g.closePath(); g.fill(); }
        const R = StoryData.maps.regions || [];
        const known = new Set(S.state.regions || []);
        // 道
        g.setLineDash([6, 6]);
        for (const [a, b, kind] of (StoryData.maps.routes || [])) {
            const ra = R.find(r => r.id === a), rb = R.find(r => r.id === b);
            if (!ra || !rb) continue;
            g.strokeStyle = kind === 'ship' ? 'rgba(40, 80, 140, 0.7)' : 'rgba(120, 80, 40, 0.6)';
            g.lineWidth = 2;
            g.beginPath(); g.moveTo(X(ra.x), Y(ra.y)); g.lineTo(X(rb.x), Y(rb.y)); g.stroke();
        }
        g.setLineDash([]);
        const here = S.map && S.map.def.region;
        g.textAlign = 'center'; g.textBaseline = 'top';
        for (const r of R) {
            const on = known.has(r.id);
            const x = X(r.x), y = Y(r.y), rr = r.minor ? 5 : 8;
            g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2);
            g.fillStyle = on ? '#ffd76a' : 'rgba(90, 70, 50, 0.45)'; g.fill();
            g.strokeStyle = '#5a3a1a'; g.lineWidth = 2; g.stroke();
            g.font = `${r.minor ? 12 : 15}px 'DotGothic16', sans-serif`;
            g.fillStyle = on ? '#3a2412' : 'rgba(60, 40, 20, 0.5)';
            g.fillText(on ? r.name : '？？？', x, y + rr + 3);
            if (r.id === here) {
                g.fillStyle = '#d8384a';
                g.beginPath(); g.moveTo(x, y - rr - 4); g.lineTo(x - 8, y - rr - 18); g.lineTo(x + 8, y - rr - 18); g.closePath(); g.fill();
            }
        }
    }
    
    static timeText(sec) {
        const s = Math.floor(sec || 0);
        return `${Math.floor(s / 3600)}時間${String(Math.floor(s / 60) % 60).padStart(2, '0')}分`;
    }
}

StoryUI.CPS = 42;   // 文字送りの速さ（1秒に何文字）

window.StoryUI = StoryUI;
