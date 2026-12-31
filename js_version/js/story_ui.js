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
            area: $('st-area'), act: $('st-act'), hint: $('st-hint'), hintText: $('st-hint-text'), hintClose: $('st-hint-close'),
            toast: $('st-toast'), dialog: $('st-dialog'), catcher: $('std-catch'), box: $('std-box'),
            portrait: $('std-portrait'), pCanvas: $('std-pcanvas'), pImg: $('std-pimg'),
            name: $('std-name'), text: $('std-text'), next: $('std-next'), skip: $('std-skip'), logBtn: $('std-log'), choices: $('std-choices'),
            card: $('st-card'), cardTitle: $('stc-title'), cardSub: $('stc-sub'),
            log: $('st-log'), logList: $('stl-list'), logClose: $('stl-close'),
            menu: $('st-menu'), menuPanel: $('stm-panel'), menuHero: $('stm-hero'), menuBody: $('stm-body'),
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
        on(E.endContinue, () => S.afterChapterEnd(false));
        on(E.endMenu, () => S.afterChapterEnd(true));
    }
    
    show(v) {
        this.root.classList.toggle('show', !!v);
        if (!v) { this.hideDialog(); this.hideHint(); this.showMenu(false); this.openLog(false); this.showCard(null); this.showEnd(false); this.setAct(null); this.setQuest(null); }
    }
    
    // ---------- 調べるボタン ----------
    setAct(label) {
        const b = this.el.act;
        if (!b) return;
        b.hidden = !label;
        if (label && b.textContent !== label) b.textContent = label;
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
    
    // ---------- 会話 ----------
    // line：{ name, text, who（人の id。null ならナレーション）, face, narr }
    showLine(line) {
        const E = this.el;
        E.dialog.hidden = false;
        E.choices.hidden = true;
        E.choices.innerHTML = '';
        const narr = !line.who;
        E.dialog.classList.toggle('narr', narr);
        E.name.textContent = narr ? '' : line.name;
        E.name.hidden = narr;
        this.setPortrait(narr ? null : line.who, line.face);
        this.typing = { full: line.text, shown: 0, t: 0 };
        E.text.textContent = '';
        E.next.hidden = true;
        this.logLines.push({ name: narr ? '' : line.name, text: line.text });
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
    
    // 文字送り（1秒に StoryUI.CPS 文字）。true：全部出た
    updateTyping(dt) {
        const T = this.typing;
        if (!T) return true;
        if (T.shown >= T.full.length) return true;
        T.t += dt * StoryUI.CPS;
        const n = Math.min(T.full.length, Math.floor(T.t));
        if (n !== T.shown) { T.shown = n; this.el.text.textContent = T.full.slice(0, n); }
        if (T.shown >= T.full.length) this.el.next.hidden = false;
        return T.shown >= T.full.length;
    }
    finishTyping() {
        const T = this.typing;
        if (!T) return;
        T.shown = T.full.length;
        this.el.text.textContent = T.full;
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
    showMenu(v, tab = null) {
        const E = this.el;
        if (!E.menu) return;
        E.menu.hidden = !v;
        this.menuOpen = !!v;
        if (!v) { this.menuTab = null; return; }
        this.renderMenuHero();
        this.openTab(tab);
    }
    
    renderMenuHero() {
        const S = this.scene, st = S.state, p = S.game.player, E = this.el;
        if (!E.menuHero || !st) return;
        const ch = StoryData.chapter(st.chapter);
        E.menuHero.innerHTML = '';
        const n = document.createElement('b'); n.textContent = st.hero.name;
        const l = document.createElement('span'); l.textContent = `Lv.${p ? p.level : st.level}　HP ${p ? Math.ceil(p.currentHP) : st.hp}/${p ? p.maxHP : '-'}`;
        const c = document.createElement('small'); c.textContent = ch ? `${ch.no}　${ch.title}` : '';
        const m = document.createElement('small'); m.textContent = `現在地：${(S.map && S.map.def.name) || ''}`;
        E.menuHero.append(n, l, c, m);
    }
    
    menuAction(a) {
        const S = this.scene;
        if (a === 'resume') { S.toggleMenu(false); return; }
        if (a === 'exit') { this.openTab('exit'); return; }
        if (a === 'exit_yes') { S.exitToMenu(); return; }
        if (a === 'exit_no') { this.openTab(null); return; }
        this.openTab(a);
    }
    
    // tab：null（最初）/ items / equip / magic / quests / world / log / save / exit
    openTab(tab) {
        const E = this.el, S = this.scene;
        this.menuTab = tab;
        for (const b of this.root.querySelectorAll('[data-stm]')) b.classList.toggle('on', b.dataset.stm === tab);
        const body = E.menuBody;
        body.innerHTML = '';
        body.dataset.tab = tab || '';
        const h = (t) => { const x = document.createElement('h3'); x.textContent = t; body.appendChild(x); };
        const p = (t, cls = '') => { const x = document.createElement('p'); x.textContent = t; if (cls) x.className = cls; body.appendChild(x); return x; };
        const btn = (label, fn, cls = '') => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ui-btn stm-item ' + cls; b.dataset.nav = '';
            b.innerHTML = label;
            b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (window.pressEffect) pressEffect(b); fn(b); });
            body.appendChild(b);
            return b;
        };
        if (!tab) {
            h('メニュー');
            p('左の項目を選んでください。ゲームは止まっています。', 'stm-note');
            const q = S.currentMainQuest();
            if (q) { p(`今のクエスト：${q.def.name}`, 'stm-cur'); for (const row of q.rows) p((row.met ? '✔ ' : '▸ ') + row.text, 'stm-obj'); }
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
        } else if (tab === 'quests') {
            h('クエスト');
            const rows = S.questList();
            if (!rows.length) p('まだクエストはない。', 'stm-note');
            for (const r of rows) {
                const d = document.createElement('div');
                d.className = 'stm-quest ' + r.state;
                d.innerHTML = `<div class="stmq-head"><span class="stmq-type">${StoryQuests.TYPE_LABELS[r.def.type] || ''}</span><b></b><span class="stmq-state">${StoryQuests.LABELS[r.state]}</span></div><p class="stmq-desc"></p>`;
                d.querySelector('b').textContent = r.def.name;
                d.querySelector('.stmq-desc').textContent = r.def.desc || '';
                if (r.state !== 'done') for (const o of r.rows) { const x = document.createElement('div'); x.className = 'stmq-obj' + (o.met ? ' met' : ''); x.textContent = (o.met ? '✔ ' : '▸ ') + o.text; d.appendChild(x); }
                body.appendChild(d);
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
        const first = tab ? body.querySelector('[data-nav]') : null;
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
        // 大陸（決まった形の仮の陸地）
        g.fillStyle = '#e8d8b0'; g.strokeStyle = '#8a6a3a'; g.lineWidth = 3;
        g.beginPath();
        const pts = [[60, 120], [200, 60], [380, 50], [560, 80], [720, 150], [880, 200], [930, 330], [900, 470], [800, 600], [640, 640], [440, 620], [260, 600], [120, 520], [50, 380]];
        pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
        g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.ellipse(X(935), Y(650), 38 * k, 24 * k, 0, 0, Math.PI * 2); g.fill(); g.stroke();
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
