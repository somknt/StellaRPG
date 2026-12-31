// スマホ対応：画面フィット・タッチ操作（スティックとボタン）・縦向き案内・全画面
//
// 設計
// - ゲームは常に 1280x720 で描き、#game-container ごと端末の画面に収まるよう拡大縮小する
//   （キャンバス座標の計算は getBoundingClientRect で行っているので、拡大縮小してもタップ位置はズレない）
// - タッチ操作はゲーム画面の外（画面の端）に固定する。横長スマホの左右の黒帯も操作に使える
// - 左半分のどこを触ってもそこにスティックが出る（フローティング）。右下にアクションボタン
// - ボタンはキーボードと同じキーとして InputManager に入れるので、ゲーム側の処理は共通

const TouchControls = {
    LOGICAL_W: 1280,
    LOGICAL_H: 720,
    AIM_SLIDE_PX: 16,   // 攻撃・魔法ボタンを押したまま、これ以上指を動かしたら「その向きをねらう」
    TAP_MS: 350,        // スティックの場所で、これより短く押して離したら「タップ」（敵をターゲットにする）
    TAP_MOVE_PX: 14,    // タップの間に指がこれ以上動いたら、スティックの操作とみなす
    
    init(input) {
        this.input = input;
        this.container = document.getElementById('game-container');
        this.isTouch = this.detectTouch();
        
        if (this.isTouch) this.enableTouchMode();
        // マウスで始めても、途中でタッチされたらタッチ操作を出す（タッチ対応ノートPCなど）
        window.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'touch' && !this.isTouch) {
                this.isTouch = true;
                this.enableTouchMode();
            }
        });
        
        this.setupStick();
        this.setupButtons();
        this.setupMagicPalette();
        this.loadMagicSkin();
        this.setupFullscreen();
        this.setupAutoLandscape();
        this.applyLayout(window.settings && settings.get('touchLayout'));
        
        // iOS Safari はピンチ操作を独自イベントで送ってくるので止める
        document.addEventListener('gesturestart', (e) => e.preventDefault());
        
        // 画面サイズ・向きの変化に追従
        const refit = () => this.fitGame();
        window.addEventListener('resize', refit);
        window.addEventListener('orientationchange', () => setTimeout(refit, 200));
        if (window.visualViewport) window.visualViewport.addEventListener('resize', refit);
        this.fitGame();
    },
    
    detectTouch() {
        // ?touch=1 を付けるとパソコンでもタッチ操作を表示（確認用）
        if (/[?&]touch=1/.test(location.search)) return true;
        return (window.matchMedia && matchMedia('(pointer: coarse)').matches) ||
               ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    },
    
    enableTouchMode() {
        document.body.classList.add('touch');
        this.fitGame();
    },
    
    // ---------- 画面フィット ----------
    fitGame() {
        // スマホで文字を入力している間（キーボードが出て画面が小さくなる）は、ゲーム画面の大きさを変えない
        // （小さく縮んで入力欄が読めなくならないように。入力が終わったら screens.js がもう一度呼ぶ）
        if (this.isTouch && document.body.classList.contains('typing') && this.scale) return;
        const vw = window.visualViewport ? window.visualViewport.width : window.innerWidth;
        const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        
        // 画面に収まる最大の倍率（パソコンでも、ウィンドウいっぱいまで大きくする。前は等倍までだった）
        const scale = Math.min(vw / this.LOGICAL_W, vh / this.LOGICAL_H);
        this.container.style.setProperty('--scale', scale);
        
        // スマホでは画面が縮むぶん、左上のステータスを拡大して読める大きさを保つ
        // （画面上で約 0.54 倍相当になるように。大きすぎるとゲーム画面を隠して窮屈になる）
        const hudScale = this.isTouch ? Math.min(1.45, Math.max(1, 0.54 / scale)) : 1;
        this.container.style.setProperty('--hud-scale', hudScale);
        
        document.body.classList.toggle('portrait', vh > vw);
        this.scale = scale;
    },
    
    // ---------- スティック ----------
    setupStick() {
        const zone = document.getElementById('stick-zone');
        const base = document.getElementById('stick-base');
        const knob = document.getElementById('stick-knob');
        let activeId = null;
        let center = { x: 0, y: 0 };
        let radius = 60;
        
        const moveKnob = (dx, dy) => {
            knob.style.transform = `translate(${dx}px, ${dy}px)`;
        };
        
        const reset = () => {
            activeId = null;
            base.classList.remove('active');
            base.style.left = '';
            base.style.top = '';
            base.style.bottom = '';
            moveKnob(0, 0);
            this.input.setStick(0, 0);
        };
        
        // 動かさずに短くタップした時は、画面のタップとして扱う（スティックの場所にいる敵もターゲットにできる）
        let tapStart = null;
        // スティックの場所の下にある「押せる物」（data-tap。メインストーリーのクエストの目標など）：スティックを出さずに、それを押す
        const tapThrough = (e) => {
            if (!document.elementsFromPoint) return null;
            for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
                if (el === zone || zone.contains(el)) continue;
                const t = el.closest && el.closest('[data-tap]');
                if (t && !t.hidden && t.offsetParent !== null) return t;
            }
            return null;
        };
        // 押した所の物で指をはなしたら、それを押したことにする（スティックを動かそうとして押しただけの時は、はなした場所がずれるので押さない）
        // そのあと、ブラウザが同じ所に送る本当のクリック（開いたメニューの上に落ちる）は捨てる
        let tapEl = null, tapId = null;
        this.suppressClickUntil = 0;
        window.addEventListener('click', (e) => {
            if (e.isTrusted && performance.now() < this.suppressClickUntil) { e.preventDefault(); e.stopPropagation(); }
        }, true);
        zone.addEventListener('pointerdown', (e) => {
            if (activeId !== null || tapId !== null) return;
            const through = tapThrough(e);
            if (through) { tapEl = through; tapId = e.pointerId; e.preventDefault(); return; }
            activeId = e.pointerId;
            zone.setPointerCapture(e.pointerId);
            tapStart = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
            
            // 触った場所にスティックを出す
            const size = base.offsetWidth;
            radius = size * 0.42;
            center = { x: e.clientX, y: e.clientY };
            base.style.left = `${e.clientX - size / 2}px`;
            base.style.top = `${e.clientY - size / 2}px`;
            base.style.bottom = 'auto';
            base.classList.add('active');
            moveKnob(0, 0);
            e.preventDefault();
        });
        
        zone.addEventListener('pointermove', (e) => {
            if (e.pointerId !== activeId) return;
            let dx = e.clientX - center.x;
            let dy = e.clientY - center.y;
            const len = Math.hypot(dx, dy);
            if (tapStart && len > this.TAP_MOVE_PX) tapStart.moved = true;
            if (len > radius) {
                dx = dx / len * radius;
                dy = dy / len * radius;
            }
            moveKnob(dx, dy);
            this.input.setStick(dx / radius, dy / radius);
            e.preventDefault();
        });
        
        const end = (e) => { if (e.pointerId === activeId) { tapStart = null; reset(); } };
        zone.addEventListener('pointerup', (e) => {
            if (tapId !== null && e.pointerId === tapId) {
                const t = tapEl;
                tapEl = null; tapId = null;
                if (t && tapThrough(e) === t) { this.suppressClickUntil = performance.now() + 700; t.click(); }
                return;
            }
            if (e.pointerId !== activeId) return;
            const tap = tapStart;
            if (tap && !tap.moved && performance.now() - tap.t <= this.TAP_MS) this.input.registerTap(tap.x, tap.y);
            end(e);
        });
        zone.addEventListener('pointercancel', (e) => { if (e.pointerId === tapId) { tapEl = null; tapId = null; } end(e); });
        zone.addEventListener('lostpointercapture', end);
        
        this.resetStick = reset;
    },
    
    // ---------- ボタン ----------
    setupButtons() {
        document.querySelectorAll('#touch-controls .touch-btn[data-key]').forEach((btn) => {
            const code = btn.dataset.key;
            let pointerId = null;
            
            // 攻撃・魔法ボタン：押したまま指をスライドすると、その向きをねらう（input.touchAim）
            //   攻撃：スライドしている間、その向きへ斬り続ける
            //   魔法（砲弾系）：詠唱が終わった時にスライドした向きへ撃つ
            //   魔法（その場系）：長押しでターゲットカーソルが出て、スライドで落とす場所を動かす（game.js の computeCastAim）
            //   普通に押して離しただけなら、自動で敵をねらう
            const aimSource = code === 'Space' ? 'attack' : code === 'KeyQ' ? 'magic' : null;
            let start = null;
            
            btn.addEventListener('pointerdown', (e) => {
                pointerId = e.pointerId;
                btn.setPointerCapture(e.pointerId);
                btn.classList.add('pressed');
                start = { x: e.clientX, y: e.clientY };
                if (aimSource === 'magic') this.input.setTouchHold('magic'); // 長押しの時間を数える
                this.input.setVirtualKey(code, true);
                if (navigator.vibrate) navigator.vibrate(10); // 対応端末では軽く振動
                e.preventDefault();
            });
            
            btn.addEventListener('pointermove', (e) => {
                if (e.pointerId !== pointerId || !aimSource || !start) return;
                const dx = e.clientX - start.x, dy = e.clientY - start.y;
                // 少し動かしただけ（押した時の指のずれ）ではねらわない
                if (Math.hypot(dx, dy) >= this.AIM_SLIDE_PX) {
                    if (!this.input.touchAim.active) btn.classList.add('aiming');
                    this.input.setTouchAim(aimSource, dx, dy);
                }
                e.preventDefault();
            });
            
            const up = (e) => {
                if (e.pointerId !== pointerId) return;
                pointerId = null;
                start = null;
                btn.classList.remove('pressed', 'aiming');
                if (aimSource) this.input.releaseTouchAim(aimSource, aimSource === 'magic' ? 2500 : 0);
                this.input.setVirtualKey(code, false);
            };
            btn.addEventListener('pointerup', up);
            btn.addEventListener('pointercancel', up);
            btn.addEventListener('lostpointercapture', up);
        });
    },
    
    // ---------- 魔法パレット ----------
    // 魔法選択ボタンを長押し → ボタンのまわりに星形のパレット（5属性）が出る
    // → 指を離さずにスワイプして選びたい属性の方へ → 指を離すとその魔法に決定
    // 中心付近で離す・短いタップで離すとキャンセル（何も変わらない）
    LONG_PRESS_MS: 250,
    
    setupMagicPalette() {
        const btn = document.getElementById('btn-magic-switch');
        const palette = document.getElementById('magic-palette');
        const itemsBox = document.getElementById('magic-palette-items');
        const starShape = document.getElementById('magic-palette-star-shape');
        if (!btn || !palette) return;
        
        let pointerId = null;
        let timer = null;
        let center = { x: 0, y: 0 };
        let items = [];      // { el, x, y, index }
        let hoverIndex = -1;
        
        // 星の5つの頂点の向き（いちばん上から時計回り）
        const angleOf = (i) => -Math.PI / 2 + i * (Math.PI * 2 / 5);
        
        const getMagicList = () => {
            const p = window.game && window.game.player;
            if (!p) return { list: [], current: -1 };
            // パレットにセットした5つ（空のスロットは null のまま。並び順＝スロット番号）
            const list = p.getMagicSlots ? p.getMagicSlots() : p.learnedMagic.map(id => p.getMagicData(id));
            return { list, current: p.selectedMagicIndex };
        };
        
        // anchorX, anchorY：パレットの中心にしたい画面上の位置（スマホ＝ボタン、PC＝マウスの位置）
        const open = (anchorX, anchorY) => {
            const p = window.game && window.game.player;
            if (!p || p.isChanting) return false; // 詠唱中は選べない
            if (document.body.dataset.state !== 'playing') return false;
            const { list, current } = getMagicList();
            if (!list.some(Boolean)) return false;
            
            palette.classList.add('open');
            this.input.paletteOpen = true;
            // --r / --item は clamp() の式のまま返ってくるので、実際の大きさは要素に当てて測る
            const measure = (v, fallback) => {
                const probe = document.createElement('div');
                probe.style.cssText = `position:absolute;visibility:hidden;width:var(${v})`;
                palette.appendChild(probe);
                const w = probe.offsetWidth;
                probe.remove();
                return w || fallback;
            };
            const r = measure('--r', 80);
            const itemSize = measure('--item', 56);
            
            // パレットが画面からはみ出さないよう、中心を少し内側にずらす
            // （背景の画像がある時は、その画像の半分の大きさぶん）
            const bgEl = document.getElementById('magic-palette-bg');
            const bgHalf = bgEl && bgEl.offsetWidth ? bgEl.offsetWidth / 2 : 0;
            const margin = Math.max(r + itemSize * 0.7, bgHalf);
            center = {
                x: Math.min(Math.max(anchorX, margin), window.innerWidth - margin),
                y: Math.min(Math.max(anchorY, margin), window.innerHeight - margin)
            };
            palette.style.transform = `translate(${center.x}px, ${center.y}px)`;
            
            // 星の形（外側の頂点＝属性の位置、内側の頂点はその間）
            const pts = [];
            for (let i = 0; i < 10; i++) {
                const a = -Math.PI / 2 + i * Math.PI / 5;
                const rr = (i % 2 === 0 ? 1 : 0.42) * 100 * 0.8; // viewBox 単位（±100）
                pts.push(`${(Math.cos(a) * rr).toFixed(1)},${(Math.sin(a) * rr).toFixed(1)}`);
            }
            starShape.setAttribute('points', pts.join(' '));
            
            // 属性ボタンを星の頂点に並べる
            itemsBox.innerHTML = '';
            items = list.slice(0, 5).map((m, i) => {
                const x = Math.cos(angleOf(i)) * r, y = Math.sin(angleOf(i)) * r;
                const el = document.createElement('div');
                el.style.left = `${x}px`;
                el.style.top = `${y}px`;
                if (!m) {
                    // 空のスロット（魔法をセットしていない）。選べない
                    el.className = 'palette-item empty';
                    itemsBox.appendChild(el);
                    return { el, x, y, index: i, empty: true };
                }
                const info = window.getElementInfo ? window.getElementInfo(m.element) : { color: '#fff', label: m.element };
                el.className = 'palette-item' + (i === current ? ' current' : '');
                el.style.setProperty('--c', info.color);
                // 属性アイコンの画像があれば文字の代わりに出す
                const icon = this.elementIcons && this.elementIcons[info.key];
                el.innerHTML = (icon ? `<img class="ic" src="${icon}" alt="">` : `<span class="el">${info.label}</span>`) +
                    `<span class="nm">${m.name}</span>`;
                itemsBox.appendChild(el);
                return { el, x, y, index: i };
            });
            hoverIndex = -2; // 必ず更新させる
            setHover(-1);
            if (navigator.vibrate) navigator.vibrate(15);
            return true;
        };
        
        const isOpen = () => palette.classList.contains('open');
        
        const setHover = (i) => {
            if (i === hoverIndex) return;
            hoverIndex = i;
            items.forEach(it => it.el.classList.toggle('hover', it.index === i));
            if (i >= 0 && navigator.vibrate) navigator.vibrate(5);
        };
        
        // 指の位置から、どの属性を指しているか（中心付近は「なし」）
        const pick = (clientX, clientY) => {
            const dx = clientX - center.x, dy = clientY - center.y;
            if (Math.hypot(dx, dy) < 22) return -1;
            let best = -1, bestDot = -Infinity;
            const len = Math.hypot(dx, dy);
            for (const it of items) {
                const d = (dx * it.x + dy * it.y) / (len * Math.hypot(it.x, it.y)); // 向きの近さ
                if (d > bestDot) { bestDot = d; best = it.index; }
            }
            // いちばん近い向きが空のスロットなら「なし」
            const hit = items.find(it => it.index === best);
            return hit && !hit.empty ? best : -1;
        };
        
        const close = (commit) => {
            clearTimeout(timer);
            timer = null;
            if (isOpen() && commit && hoverIndex >= 0) {
                this.input.selectMagic(hoverIndex);
            }
            palette.classList.remove('open');
            this.input.paletteOpen = false;
            this.input.paletteClosedAt = performance.now(); // Esc でパレットを閉じた時に一時停止しないように
            btn.classList.remove('pressed');
            hoverIndex = -1;
            pointerId = null;
            pcOpen = false;
        };
        
        // ===== スマホ：魔法選択ボタンを長押し → スワイプ → 離して決定 =====
        btn.addEventListener('pointerdown', (e) => {
            if (pointerId !== null) return;
            pointerId = e.pointerId;
            btn.setPointerCapture(e.pointerId);
            btn.classList.add('pressed');
            timer = setTimeout(() => {           // 長押しで開く（ボタンの位置を中心に）
                const b = btn.getBoundingClientRect();
                open(b.left + b.width / 2, b.top + b.height / 2);
            }, this.LONG_PRESS_MS);
            e.preventDefault();
        });
        
        btn.addEventListener('pointermove', (e) => {
            if (e.pointerId !== pointerId || !palette.classList.contains('open')) return;
            setHover(pick(e.clientX, e.clientY));
            e.preventDefault();
        });
        
        btn.addEventListener('pointerup', (e) => { if (e.pointerId === pointerId) close(true); });
        btn.addEventListener('pointercancel', (e) => { if (e.pointerId === pointerId) close(false); });
        btn.addEventListener('lostpointercapture', (e) => { if (e.pointerId === pointerId) close(false); });
        
        // ===== PC：E キーでマウスの位置にパレット → マウスを動かして合わせる → 決定 =====
        // 決定：E を離す、または左クリック ／ キャンセル：真ん中で E を離す・右クリック・Esc・もう一度 E
        // （E をちょんと押しただけなら開いたままになるので、ゆっくり選んでクリックしてもよい）
        let pcOpen = false;
        let mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        let pcOpenedAt = 0;
        
        window.addEventListener('pointermove', (e) => {
            if (e.pointerType !== 'mouse') return;
            mouse = { x: e.clientX, y: e.clientY };
            if (pcOpen) setHover(pick(e.clientX, e.clientY));
        });
        
        window.addEventListener('keydown', (e) => {
            if (e.code === 'Escape' && pcOpen) { close(false); return; }
            if (e.code !== 'KeyE' || e.repeat) return;
            if (pcOpen) { close(false); return; }   // 開いている時にもう一度 E → 閉じる
            if (pointerId !== null) return;          // スマホ側で操作中
            if (open(mouse.x, mouse.y)) {
                pcOpen = true;
                pcOpenedAt = performance.now();
            }
        });
        
        window.addEventListener('keyup', (e) => {
            if (e.code !== 'KeyE' || !pcOpen) return;
            // 長押しして属性を指していたら、E を離した時点で決定
            if (hoverIndex >= 0 && performance.now() - pcOpenedAt > 120) close(true);
        });
        
        // クリックで決定／キャンセル。そのクリックで攻撃・回避しないように消費する
        // （input.js の pointerdown より後に登録しているので、ここで打ち消せる）
        window.addEventListener('pointerdown', (e) => {
            if (!pcOpen || e.pointerType !== 'mouse') return;
            if (e.button === 0) {
                setHover(pick(e.clientX, e.clientY));
                close(true);
            } else {
                close(false);
            }
            this.input.consumeClick();
        });
        
        // ゲーム画面から外れたら閉じる
        window.addEventListener('blur', () => { if (isOpen()) close(false); });
        
        // テスト・デバッグ用
        this.magicPalette = { open, close, pick, isOpen, get hoverIndex() { return hoverIndex; } };
    },
    
    // ---------- 魔法の選択ボタン・パレットの画像 ----------
    // assets/ui/magic_palette/ に画像を置くと、その見た目に切り替わる（置いていない物は今の見た目のまま）
    //   switch_button.png       魔法の選択ボタン（丸い枠ごと）
    //   palette_bg.png          パレットの背景（星の形の代わり）
    //   palette_center.png      パレットの真ん中（指を置く所）
    //   palette_item.png        属性ボタンの枠（ふだん）
    //   palette_item_hover.png  属性ボタンの枠（指が向いている時）
    //   element_fire.png など   属性のアイコン（fire / water / wind / earth / thunder）。ボタンとパレットの両方に出る
    SKIN_DIR: 'assets/ui/magic_palette',
    SKIN_PARTS: {
        'switch': 'switch_button',
        'palette-bg': 'palette_bg',
        'palette-center': 'palette_center',
        'palette-item': 'palette_item',
        'palette-item-hover': 'palette_item_hover'
    },
    
    loadMagicSkin() {
        this.elementIcons = {};   // 読めた属性アイコン（key → 画像のパス）
        const root = document.documentElement;
        for (const [name, file] of Object.entries(this.SKIN_PARTS)) {
            const src = `${this.SKIN_DIR}/${file}.png`;
            const img = new Image();
            img.onload = () => {
                // CSS 変数の中の url() は style.css の場所から探されるので、絶対パスにして渡す
                root.style.setProperty(`--skin-${name}`, `url("${new URL(src, location.href).href}")`);
                document.body.classList.add(`skin-${name}`);
            };
            img.src = src;
        }
        const keys = window.MAGIC_ELEMENTS ? Object.values(window.MAGIC_ELEMENTS).map(e => e.key) : [];
        for (const key of keys) {
            const src = `${this.SKIN_DIR}/element_${key}.png`;
            const img = new Image();
            img.onload = () => {
                this.elementIcons[key] = src;
                if (this.switchKey === key) this.updateSwitchIcon(key);
            };
            img.src = src;
        }
    },
    
    // 魔法の選択ボタンの中身（属性アイコンがあれば画像、なければ「炎」などの文字）。ui.js から呼ぶ
    updateSwitchIcon(key) {
        this.switchKey = key;
        const btn = document.getElementById('btn-magic-switch');
        const icon = document.getElementById('magic-switch-icon');
        if (!btn || !icon) return;
        const src = this.elementIcons && this.elementIcons[key];
        if (src) {
            if (icon.getAttribute('src') !== src) icon.src = src;
            icon.hidden = false;
        } else {
            icon.hidden = true;
        }
        btn.classList.toggle('has-icon', !!src);
    },
    
    // ---------- スティック・ボタンの場所と大きさ（設定の touchLayout） ----------
    // { btnScale, stickScale, alpha, stick:{dx,dy}, attack:{dx,dy}, dodge, magic, sw }
    //   dx・dy：いつもの場所からずらした分（vmin。画面の短い辺の 1/100）。null なら全部いつもの通り
    LAYOUT_PARTS: { stick: 'stick-base', attack: 'btn-attack', dodge: 'btn-dodge', magic: 'btn-magic', sw: 'btn-magic-switch' },
    LAYOUT_RANGE: { btnScale: [0.7, 1.5, 0.1], stickScale: [0.7, 1.5, 0.1], alpha: [0.3, 1, 0.1] },
    
    applyLayout(L) {
        const l = L || {};
        const tc = document.getElementById('touch-controls');
        if (!tc) return;
        tc.style.setProperty('--tc-btn-scale', l.btnScale || 1);
        tc.style.setProperty('--tc-stick-scale', l.stickScale || 1);
        tc.style.setProperty('--tc-alpha', l.alpha || 1);
        for (const [k, id] of Object.entries(this.LAYOUT_PARTS)) {
            const el = document.getElementById(id);
            if (!el) continue;
            const o = l[k] || {};
            const pre = k === 'stick' ? '--stick-' : '--';
            el.style.setProperty(pre + 'dx', `${o.dx || 0}vmin`);
            el.style.setProperty(pre + 'dy', `${o.dy || 0}vmin`);
        }
    },
    
    // 設定の画面から開く。onClose：閉じた時に呼ぶ
    openEditor(onClose) {
        const ed = document.getElementById('tc-editor');
        if (!ed || this.editing) return false;
        const saved = window.settings && settings.get('touchLayout');
        this.editing = { L: JSON.parse(JSON.stringify(saved || {})), drag: null, onClose };
        if (this.resetStick) this.resetStick();
        if (this.input && this.input.resetAll) this.input.resetAll();
        document.body.classList.add('tc-editing');
        ed.hidden = false;
        this.forceShow(true);
        this.applyLayout(this.editing.L);
        this.updateEditor();
        if (!this._editorBound) { this._editorBound = true; this.bindEditor(); }
        return true;
    },
    
    closeEditor(save) {
        const E = this.editing;
        if (!E) return;
        this.editing = null;
        if (E.drag && E.drag.el) E.drag.el.classList.remove('tc-drag');
        if (save && window.settings) {
            const L = E.L;
            const isDefault = !Object.keys(L).some(k => (typeof L[k] === 'number' ? L[k] !== 1 : L[k] && (L[k].dx || L[k].dy)));
            settings.set('touchLayout', isDefault ? null : L);
        }
        document.body.classList.remove('tc-editing');
        const ed = document.getElementById('tc-editor');
        if (ed) ed.hidden = true;
        this.forceShow(false);
        this.applyLayout(window.settings && settings.get('touchLayout'));
        if (this.input && this.input.resetAll) this.input.resetAll();
        if (window.playSE) playSE(save ? 'ui_select' : 'ui_cancel');
        if (E.onClose) E.onClose(save);
    },
    
    // 編集の間は、いつもは出していない時（メニューの中・村の中・魔法がまだ使えない）でも全部出す
    forceShow(on) {
        const ids = ['touch-controls', 'action-buttons', ...Object.values(this.LAYOUT_PARTS)];
        for (const id of ids) {
            const el = document.getElementById(id);
            if (!el) continue;
            if (on) { el.style.setProperty('display', 'block', 'important'); el.style.setProperty('visibility', 'visible', 'important'); }
            else { el.style.removeProperty('display'); el.style.removeProperty('visibility'); }
        }
    },
    
    updateEditor() {
        const E = this.editing;
        if (!E) return;
        for (const key of Object.keys(this.LAYOUT_RANGE)) {
            const el = document.getElementById(`tce-${key}`);
            if (el) el.textContent = `${Math.round((E.L[key] || 1) * 100)}%`;
        }
    },
    
    bindEditor() {
        const bar = document.getElementById('tc-editor-bar');
        const parts = () => Object.entries(this.LAYOUT_PARTS).map(([k, id]) => [k, document.getElementById(id)]).filter(p => p[1]);
        const onBar = (e) => bar && e.target && bar.contains(e.target);
        // 本当のボタン・スティックには届かないように、window で先に受け取る
        window.addEventListener('pointerdown', (e) => {
            const E = this.editing;
            if (!E || onBar(e)) return;
            e.preventDefault(); e.stopPropagation();
            if (E.drag) return;
            // 指の下の物（重なっていたら小さい方）
            let hit = null;
            for (const [k, el] of parts()) {
                const r = el.getBoundingClientRect();
                if (!r.width || e.clientX < r.left - 6 || e.clientX > r.right + 6 || e.clientY < r.top - 6 || e.clientY > r.bottom + 6) continue;
                const area = r.width * r.height;
                if (!hit || area < hit.area) hit = { k, el, area, r };
            }
            if (!hit) return;
            const o = E.L[hit.k] || {};
            E.drag = { id: e.pointerId, k: hit.k, el: hit.el, sx: e.clientX, sy: e.clientY, ox: o.dx || 0, oy: o.dy || 0, r: hit.r };
            hit.el.classList.add('tc-drag');
        }, true);
        window.addEventListener('pointermove', (e) => {
            const E = this.editing;
            if (!E || onBar(e) && !E.drag) return;
            e.preventDefault(); e.stopPropagation();
            const D = E.drag;
            if (!D || e.pointerId !== D.id) return;
            const vw = window.innerWidth, vh = window.innerHeight, vmin = Math.min(vw, vh) / 100;
            // 画面の外・上の帯の下には出さない。スティックは左の、触るとスティックが出る場所（左 45%）の中だけ
            const maxRight = D.k === 'stick' ? vw * 0.45 : vw;
            const top = bar ? bar.getBoundingClientRect().bottom + 4 : 0;
            const dx = Math.max(-D.r.left, Math.min(maxRight - D.r.right, e.clientX - D.sx));
            const dy = Math.max(top - D.r.top, Math.min(vh - D.r.bottom, e.clientY - D.sy));
            E.L[D.k] = { dx: Math.round((D.ox + dx / vmin) * 10) / 10, dy: Math.round((D.oy + dy / vmin) * 10) / 10 };
            this.applyLayout(E.L);
        }, true);
        const up = (e) => {
            const E = this.editing;
            if (!E || (onBar(e) && !E.drag)) return;
            e.preventDefault(); e.stopPropagation();
            if (E.drag && e.pointerId === E.drag.id) { E.drag.el.classList.remove('tc-drag'); E.drag = null; }
        };
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
        // 編集の間は、キーボードもゲームに送らない（Esc はやめる）
        window.addEventListener('keydown', (e) => {
            if (!this.editing) return;
            e.stopPropagation();
            if (e.code === 'Escape') { e.preventDefault(); this.closeEditor(false); }
        }, true);
        // 上の帯のボタン
        for (const b of document.querySelectorAll('#tc-editor-bar [data-tce]')) {
            b.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                const E = this.editing;
                if (!E) return;
                const [cmd, dir] = b.dataset.tce.split(':');
                if (cmd === 'ok') { this.closeEditor(true); return; }
                if (cmd === 'cancel') { this.closeEditor(false); return; }
                if (cmd === 'reset') E.L = {};
                else {
                    const [lo, hi, step] = this.LAYOUT_RANGE[cmd];
                    E.L[cmd] = Math.round(Math.max(lo, Math.min(hi, (E.L[cmd] || 1) + step * Number(dir))) * 100) / 100;
                }
                if (window.playSE) playSE('ui_move');
                this.applyLayout(E.L);
                this.updateEditor();
            });
        }
    },
    
    // ---------- 全画面 ----------
    setupFullscreen() {
        const el = document.documentElement;
        const request = el.requestFullscreen || el.webkitRequestFullscreen;
        if (!request) return; // iPhone の Safari は非対応（ホーム画面に追加すると全画面で起動できる）
        
        document.body.classList.add('can-fullscreen');
        const btn = document.getElementById('fullscreen-btn');
        btn.addEventListener('click', () => this.enterLandscape(true));
        
        const onChange = () => {
            const fs = document.fullscreenElement || document.webkitFullscreenElement;
            document.body.classList.toggle('is-fullscreen', !!fs);
            this.fitGame();
        };
        document.addEventListener('fullscreenchange', onChange);
        document.addEventListener('webkitfullscreenchange', onChange);
    },
    
    // ---------- 横向き ----------
    // ホーム画面から開いたアプリ：起動した時に横向きに固定する（manifest.webmanifest の orientation と同じ。戻ってきた時も）
    // ブラウザで開いた時（スマホ・タブレット）：最初に画面をさわった時（ふつうはタイトルの「Tap to Start」）に全画面にして、横向きに固定する
    // 固定できない端末（iPhone など）は、縦向きの間「横向きにしてください」の案内（#rotate-notice）が出る
    setupAutoLandscape() {
        if (this.isStandalone()) {
            this.lockLandscape();
            document.addEventListener('visibilitychange', () => { if (!document.hidden) this.lockLandscape(); });
            return;
        }
        if (!(window.matchMedia && matchMedia('(pointer: coarse)').matches)) return; // パソコン（マウス）はしない
        const once = (e) => {
            if (e.pointerType === 'mouse') return;
            window.removeEventListener('pointerup', once, true);
            this.enterLandscape(false);
        };
        window.addEventListener('pointerup', once, true);
    },
    
    // ホーム画面に追加して開いたアプリか（全画面・アプリの画面で表示している）
    isStandalone() {
        const mq = (q) => window.matchMedia && matchMedia(q).matches;
        const fsApi = document.fullscreenElement || document.webkitFullscreenElement;
        return !!(navigator.standalone || mq('(display-mode: standalone)') || (mq('(display-mode: fullscreen)') && !fsApi));
    },
    
    // 横向きに固定する（できない端末・ブラウザでは何もしない）
    async lockLandscape() {
        try {
            if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
        } catch (err) { /* 固定できない（全画面でない・対応していない） */ }
    },
    
    // 全画面にしてから横向きに固定する（ブラウザは、全画面の時だけ向きを固定できる）
    // 画面をさわった時（タップ・クリック）の中で呼ぶ
    // fromButton：全画面ボタンから（アプリで開いていても全画面にする・できなかった時はコンソールに出す）
    async enterLandscape(fromButton) {
        const el = document.documentElement;
        const request = el.requestFullscreen || el.webkitRequestFullscreen;
        const fs = document.fullscreenElement || document.webkitFullscreenElement;
        if (request && !fs && (fromButton || !this.isStandalone())) {
            try {
                await request.call(el);
            } catch (err) {
                if (fromButton) console.warn('全画面にできませんでした:', err);
            }
        }
        await this.lockLandscape();
    }
};

window.TouchControls = TouchControls;
