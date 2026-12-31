// メインストーリーのマップ（data/story/maps.json）と、仮の絵（StoryArt）・登場人物（StoryActor）
//
// StoryMap は ArenaMap を元にしている（game.js の戦い・奥行きの順の描き方・全体マップ（minimap.js）がそのまま使える）
//   地面（道・川・畑・広場など）は、マップに入った時に1枚の絵に描いておく
//   置き物（家・木・柵など）は、キャラと一緒に足元の奥から順に描く
//   当たり判定：置き物の足元の四角 / 川・柵は折れ線（橋の上は通れる）/ 家の中は部屋の四角の中だけ
// 正式な絵（js_version/assets/story/。data/story/assets.json）があれば、仮の絵の代わりにそれを描く
//   地面：maps.<マップ>.<状態>（マップ全体の大きさの1枚絵）/ 置き物：props.<種類>（足元のまん中に合わせて、決まった大きさに伸ばす）

// ---------- 決まった乱数 ----------
function storyRandom(seed) {
    let s = (Math.floor(seed) % 2147483647 + 2147483647) % 2147483647 || 1;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// ---------- 仮の絵 ----------
const StoryArt = {
    cache: new Map(),
    
    canvas(w, h) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = false;
        return [c, g];
    },
    
    // 色を明るく（k>0）・暗く（k<0）
    shade(hex, k) {
        const n = parseInt(hex.slice(1), 16);
        let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
        if (k >= 0) { r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
        else { r *= 1 + k; g *= 1 + k; b *= 1 + k; }
        return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
    },
    
    roundRect(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r);
        g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r);
        g.arcTo(x, y, x + w, y, r);
        g.closePath();
    },
    
    // 塗って、暗いふちを描く
    fillOut(g, fill, line = '#2a1a12', lw = 2) {
        g.fillStyle = fill; g.fill();
        if (line) { g.strokeStyle = line; g.lineWidth = lw; g.stroke(); }
    },
    
    // ===== 置き物 =====
    // 戻り値：{ c: canvas, ax, ay }（ax・ay：絵の中の「足元のまん中」の位置）
    prop(p, state) {
        const key = `${p.k}|${p.variant || ''}|${p.w || ''}|${p.h || ''}|${p.s || 1}|${p.flip ? 1 : 0}|${p.open ? 1 : 0}|${p.tipped ? 1 : 0}|${p.fallen ? 1 : 0}|${p.roof || ''}|${p.seed || 0}|${p.occupied ? 1 : 0}|${(p.doorOpenStates || []).includes(state) ? 1 : 0}|${p.low ? 1 : 0}`;
        let v = this.cache.get(key);
        if (!v) {
            const fn = this.props[p.k] || this.props.unknown;
            v = fn.call(this, p, state);
            this.cache.set(key, v);
        }
        return v;
    },
    
    props: {
        unknown(p) {
            const [c, g] = StoryArt.canvas(40, 40);
            g.fillStyle = '#a08060'; g.fillRect(0, 0, 40, 40);
            return { c, ax: 20, ay: 40 };
        },
        
        house(p, state) {
            const A = StoryArt, w = p.w || 240, h = p.h || 210;
            const [c, g] = A.canvas(w + 20, h + 40);
            const ox = 10, oy = 30;  // 煙突の分
            const wallH = Math.round(h * 0.42), roofH = h - wallH;
            const wall = p.wall || '#eadcbc', beam = '#6b4a2b', roof = p.roof || '#b5523b';
            const rnd = storyRandom((p.x || 1) * 7 + (p.y || 1));
            // 屋根の影
            g.fillStyle = 'rgba(0,0,0,0.25)';
            g.fillRect(ox + 6, oy + roofH, w - 12, 8);
            // 前の壁
            g.beginPath(); g.rect(ox + 8, oy + roofH - 4, w - 16, wallH + 4);
            A.fillOut(g, wall);
            // 木の柱・はり
            g.fillStyle = beam;
            g.fillRect(ox + 8, oy + roofH - 4, w - 16, 6);
            g.fillRect(ox + 8, oy + h - 8, w - 16, 8);
            for (const fx of [0.02, 0.32, 0.68, 0.98]) g.fillRect(ox + 8 + (w - 22) * fx, oy + roofH, 6, wallH);
            // 窓（よろい戸）
            const winY = oy + roofH + wallH * 0.22, winH = wallH * 0.42, winW = Math.min(44, w * 0.16);
            for (const fx of [0.17, 0.83]) {
                const wx = ox + w * fx - winW / 2;
                g.fillStyle = '#3a4a6a'; g.fillRect(wx, winY, winW, winH);
                g.fillStyle = 'rgba(255, 230, 160, 0.55)'; g.fillRect(wx + 3, winY + 3, winW - 6, winH - 6);
                g.fillStyle = beam; g.fillRect(wx + winW / 2 - 1, winY, 3, winH); g.fillRect(wx, winY + winH / 2 - 1, winW, 3);
                g.fillStyle = '#7a8a4a'; g.fillRect(wx - 10, winY - 2, 9, winH + 4); g.fillRect(wx + winW + 1, winY - 2, 9, winH + 4);
                g.strokeStyle = '#2a1a12'; g.lineWidth = 2; g.strokeRect(wx, winY, winW, winH);
            }
            // とびら
            const open = (p.doorOpenStates || []).includes(state);
            const dw = 42, dh = wallH * 0.7, dx = ox + w / 2 - dw / 2, dy = oy + h - 8 - dh;
            g.beginPath();
            g.moveTo(dx, dy + dh); g.lineTo(dx, dy + dw / 2); g.arc(dx + dw / 2, dy + dw / 2, dw / 2, Math.PI, 0); g.lineTo(dx + dw, dy + dh); g.closePath();
            A.fillOut(g, open ? '#1a1010' : '#8a5a2e');
            if (!open) {
                g.fillStyle = '#6b4220'; g.fillRect(dx + dw / 2 - 1, dy + 6, 2, dh - 8);
                g.fillStyle = '#e8c060'; g.fillRect(dx + dw - 11, dy + dh * 0.55, 5, 5);
            } else {
                g.save(); g.translate(dx + dw, dy + dh); g.fillStyle = '#8a5a2e'; g.fillRect(0, -dh, 10, dh); g.restore();
            }
            // 屋根
            g.beginPath();
            g.moveTo(ox, oy + roofH); g.lineTo(ox + w * 0.08, oy + 6); g.lineTo(ox + w * 0.92, oy + 6); g.lineTo(ox + w, oy + roofH); g.closePath();
            A.fillOut(g, roof);
            g.save(); g.clip();
            if (p.thatch) {
                // わらぶき：細い線
                g.strokeStyle = A.shade(roof, -0.25); g.lineWidth = 2;
                for (let i = 0; i < w * 0.9; i++) {
                    const x = ox + rnd() * w, y = oy + 8 + rnd() * roofH;
                    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 6, y + 8 + rnd() * 6); g.stroke();
                }
                g.fillStyle = A.shade(roof, 0.18);
                for (let y = oy + 18; y < oy + roofH; y += 22) g.fillRect(ox, y, w, 3);
            } else {
                // かわら：段と目地
                for (let y = oy + 10, row = 0; y < oy + roofH; y += 16, row++) {
                    g.fillStyle = A.shade(roof, row % 2 ? -0.08 : 0.06);
                    g.fillRect(ox, y, w, 16);
                    g.fillStyle = A.shade(roof, -0.3);
                    g.fillRect(ox, y + 14, w, 2);
                    for (let x = ox + (row % 2) * 12; x < ox + w; x += 24) g.fillRect(x, y, 2, 14);
                }
            }
            g.restore();
            // 屋根のてっぺん
            g.fillStyle = A.shade(roof, -0.35); g.fillRect(ox + w * 0.08, oy + 4, w * 0.84, 6);
            g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(ox + w * 0.1, oy + 12, w * 0.8, 4);
            // 煙突
            if (p.chimney) {
                const cx = ox + w * 0.72, cy = oy - 22;
                g.beginPath(); g.rect(cx, cy, 26, 44); A.fillOut(g, '#9a7a6a');
                g.fillStyle = '#7a5a4a'; for (let y = cy + 8; y < cy + 44; y += 10) g.fillRect(cx, y, 26, 2);
                g.fillStyle = '#4a3a30'; g.fillRect(cx - 3, cy - 2, 32, 6);
            }
            // 看板・ひさし（雑貨屋）
            if (p.awning) {
                const ay = oy + roofH + 2;
                for (let i = 0; i < 8; i++) {
                    g.fillStyle = i % 2 ? '#f2ead8' : p.awning;
                    g.fillRect(ox + 14 + (w - 28) * i / 8, ay, (w - 28) / 8 + 1, 20);
                }
                g.strokeStyle = '#2a1a12'; g.lineWidth = 2; g.strokeRect(ox + 14, ay, w - 28, 20);
            }
            if (p.sign) {
                const sx = ox + w * 0.5 - 34, sy = oy + roofH - 26;
                g.beginPath(); g.rect(sx, sy, 68, 24); A.fillOut(g, '#7a5030');
                g.fillStyle = '#ffe9b0'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.fillText(p.sign, sx + 34, sy + 13);
            }
            return { c, ax: ox + w / 2, ay: oy + h };
        },
        
        tree(p) {
            const A = StoryArt, s = p.s || 1, moon = p.variant === 'moon';
            const r = 48 * s, trunkH = 34 * s;
            const W = r * 2.5, H = r * 2.3 + trunkH;
            const [c, g] = A.canvas(W, H);
            const cx = W / 2, base = H;
            const rnd = storyRandom((p.seed || 1) * 131 + 7);
            // 影
            g.fillStyle = 'rgba(0,0,0,0.22)';
            g.beginPath(); g.ellipse(cx, base - 6 * s, r * 0.9, r * 0.3, 0, 0, Math.PI * 2); g.fill();
            // 幹
            g.beginPath(); g.rect(cx - 9 * s, base - trunkH - 10 * s, 18 * s, trunkH + 6 * s);
            A.fillOut(g, moon ? '#5a4a62' : '#7a5232');
            g.fillStyle = moon ? '#4a3a52' : '#5e3e24'; g.fillRect(cx - 2 * s, base - trunkH - 6 * s, 3 * s, trunkH);
            // 葉（丸をいくつか重ねる）
            const greens = moon ? ['#2f6a6a', '#3d8a84', '#56a8a0', '#7cc8c0'] : ['#3e7a32', '#4e9440', '#62ac4e', '#86c866'];
            const top = base - trunkH - r * 1.05;
            const blobs = [];
            for (let i = 0; i < 6; i++) {
                const a = rnd() * Math.PI * 2, d = r * 0.45 * rnd();
                blobs.push([cx + Math.cos(a) * d, top + Math.sin(a) * d * 0.7, r * (0.55 + rnd() * 0.25)]);
            }
            blobs.push([cx, top, r * 0.8]);
            g.strokeStyle = moon ? '#163838' : '#1e3a18'; g.lineWidth = 3;
            for (const [x, y, rr] of blobs) { g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.stroke(); }
            for (const [x, y, rr] of blobs) { g.fillStyle = greens[0]; g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill(); }
            for (const [x, y, rr] of blobs) { g.fillStyle = greens[1]; g.beginPath(); g.arc(x - rr * 0.12, y - rr * 0.14, rr * 0.8, 0, Math.PI * 2); g.fill(); }
            for (const [x, y, rr] of blobs) { g.fillStyle = greens[2]; g.beginPath(); g.arc(x - rr * 0.25, y - rr * 0.3, rr * 0.45, 0, Math.PI * 2); g.fill(); }
            g.fillStyle = greens[3];
            for (let i = 0; i < 14; i++) { const x = cx + (rnd() - 0.6) * r * 1.3, y = top + (rnd() - 0.7) * r * 0.9; g.fillRect(x, y, 3 * s, 3 * s); }
            if (moon) {
                g.fillStyle = 'rgba(200, 240, 255, 0.85)';
                for (let i = 0; i < 6; i++) { const x = cx + (rnd() - 0.5) * r * 1.4, y = top + (rnd() - 0.5) * r; g.fillRect(x, y, 2, 2); }
            }
            return { c, ax: cx, ay: base - 6 * s };
        },
        
        great_tree(p) {
            const A = StoryArt;
            const W = 640, H = 620;
            const [c, g] = A.canvas(W, H);
            const cx = W / 2, base = H - 20;
            const rnd = storyRandom(99);
            g.fillStyle = 'rgba(0,0,0,0.25)';
            g.beginPath(); g.ellipse(cx, base, 230, 60, 0, 0, Math.PI * 2); g.fill();
            // 根
            g.fillStyle = '#5a4a62'; g.strokeStyle = '#2a1a32'; g.lineWidth = 3;
            for (const [dx, len] of [[-1, 150], [1, 160], [-0.5, 110], [0.55, 120]]) {
                g.beginPath(); g.moveTo(cx + dx * 30, base - 60); g.quadraticCurveTo(cx + dx * len * 0.7, base - 30, cx + dx * len, base); g.lineTo(cx + dx * (len - 26), base); g.quadraticCurveTo(cx + dx * 40, base - 26, cx + dx * 10, base - 50); g.closePath(); g.fill(); g.stroke();
            }
            // 幹
            g.beginPath(); g.moveTo(cx - 70, base - 10); g.quadraticCurveTo(cx - 50, base - 140, cx - 44, base - 240); g.lineTo(cx + 44, base - 240); g.quadraticCurveTo(cx + 54, base - 140, cx + 74, base - 10); g.closePath();
            A.fillOut(g, '#6a5876', '#2a1a32', 3);
            g.strokeStyle = '#4a3a56'; g.lineWidth = 3;
            for (let i = 0; i < 7; i++) { const x = cx - 40 + i * 13; g.beginPath(); g.moveTo(x, base - 20); g.quadraticCurveTo(x + 8, base - 120, x - 4, base - 230); g.stroke(); }
            // 葉
            const blobs = [];
            for (let i = 0; i < 12; i++) { const a = rnd() * Math.PI * 2, d = 150 * Math.sqrt(rnd()); blobs.push([cx + Math.cos(a) * d * 1.2, 220 + Math.sin(a) * d * 0.6, 70 + rnd() * 50]); }
            blobs.push([cx, 210, 150]);
            g.strokeStyle = '#163838'; g.lineWidth = 4;
            for (const [x, y, r] of blobs) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); }
            for (const [col, k, dy] of [['#2a5e60', 1, 0], ['#3a7e7a', 0.82, -0.14], ['#58a49a', 0.5, -0.3]]) {
                g.fillStyle = col;
                for (const [x, y, r] of blobs) { g.beginPath(); g.arc(x - r * (1 - k) * 0.4, y + r * dy, r * k, 0, Math.PI * 2); g.fill(); }
            }
            g.fillStyle = 'rgba(210, 245, 255, 0.9)';
            for (let i = 0; i < 40; i++) g.fillRect(cx + (rnd() - 0.5) * 460, 90 + rnd() * 240, 3, 3);
            return { c, ax: cx, ay: base };
        },
        
        bush(p) {
            const A = StoryArt, s = p.s || 1, moon = p.variant === 'moon';
            const r = 26 * s;
            const [c, g] = A.canvas(r * 3, r * 2.4);
            const cx = r * 1.5, base = r * 2.2;
            const rnd = storyRandom((p.seed || 3) * 17);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx, base - 2, r * 1.2, r * 0.35, 0, 0, Math.PI * 2); g.fill();
            const cols = moon ? ['#2f6a6a', '#3f8a84', '#62b0a8'] : ['#3e7a32', '#529a42', '#72b85a'];
            const blobs = [[cx - r * 0.55, base - r * 0.8, r * 0.7], [cx + r * 0.55, base - r * 0.8, r * 0.7], [cx, base - r * 1.15, r * 0.8]];
            g.strokeStyle = '#1e3a18'; g.lineWidth = 2;
            for (const [x, y, rr] of blobs) { g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.stroke(); }
            for (let i = 0; i < 3; i++) { g.fillStyle = cols[i]; for (const [x, y, rr] of blobs) { g.beginPath(); g.arc(x - rr * 0.15 * i, y - rr * 0.15 * i, rr * (1 - i * 0.25), 0, Math.PI * 2); g.fill(); } }
            if (rnd() < 0.4 && !moon) { g.fillStyle = '#ffffff'; for (let i = 0; i < 5; i++) g.fillRect(cx + (rnd() - 0.5) * r * 1.6, base - r * (0.6 + rnd() * 0.8), 3, 3); }
            return { c, ax: cx, ay: base - 2 };
        },
        
        rock(p) {
            const A = StoryArt, s = p.s || 1;
            const [c, g] = A.canvas(80 * s, 60 * s);
            const cx = 40 * s, base = 56 * s;
            g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx, base - 2, 34 * s, 9 * s, 0, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.moveTo(cx - 32 * s, base - 4); g.lineTo(cx - 26 * s, base - 30 * s); g.lineTo(cx - 6 * s, base - 44 * s); g.lineTo(cx + 18 * s, base - 40 * s); g.lineTo(cx + 32 * s, base - 16 * s); g.lineTo(cx + 28 * s, base - 4); g.closePath();
            A.fillOut(g, '#8f8a84');
            g.fillStyle = '#a8a39c'; g.beginPath(); g.moveTo(cx - 22 * s, base - 30 * s); g.lineTo(cx - 6 * s, base - 40 * s); g.lineTo(cx + 12 * s, base - 36 * s); g.lineTo(cx, base - 24 * s); g.closePath(); g.fill();
            g.fillStyle = '#6e6a64'; g.fillRect(cx + 4 * s, base - 18 * s, 18 * s, 3 * s);
            return { c, ax: cx, ay: base - 2 };
        },
        
        well() {
            const A = StoryArt;
            const [c, g] = A.canvas(130, 150);
            const cx = 65, base = 144;
            g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(cx, base - 4, 56, 14, 0, 0, Math.PI * 2); g.fill();
            // 石のつつ
            g.beginPath(); g.ellipse(cx, base - 52, 50, 18, 0, 0, Math.PI * 2); g.rect(cx - 50, base - 52, 100, 44); g.ellipse(cx, base - 8, 50, 16, 0, 0, Math.PI);
            A.fillOut(g, '#a29a8c');
            g.fillStyle = '#8a8274';
            for (let y = base - 46; y < base - 10; y += 12) for (let x = cx - 46 + ((y / 12) % 2) * 10; x < cx + 46; x += 20) g.fillRect(x, y, 16, 2);
            g.beginPath(); g.ellipse(cx, base - 52, 38, 12, 0, 0, Math.PI * 2); g.fillStyle = '#20324a'; g.fill();
            g.fillStyle = 'rgba(120,180,230,0.5)'; g.beginPath(); g.ellipse(cx - 6, base - 54, 16, 4, 0, 0, Math.PI * 2); g.fill();
            // 柱と屋根
            g.fillStyle = '#6b4a2b'; g.fillRect(cx - 48, base - 120, 8, 72); g.fillRect(cx + 40, base - 120, 8, 72);
            g.beginPath(); g.moveTo(cx - 62, base - 108); g.lineTo(cx, base - 140); g.lineTo(cx + 62, base - 108); g.lineTo(cx + 54, base - 100); g.lineTo(cx, base - 128); g.lineTo(cx - 54, base - 100); g.closePath();
            A.fillOut(g, '#a8483a');
            g.fillStyle = '#6b4a2b'; g.fillRect(cx - 44, base - 98, 88, 5);
            // 魔道具（星晶石）
            g.fillStyle = '#7fd8ff'; g.beginPath(); g.moveTo(cx + 44, base - 88); g.lineTo(cx + 50, base - 80); g.lineTo(cx + 44, base - 72); g.lineTo(cx + 38, base - 80); g.closePath(); g.fill();
            g.fillStyle = '#5a3a20'; g.fillRect(cx - 4, base - 96, 8, 30);
            return { c, ax: cx, ay: base - 4 };
        },
        
        lamp() {
            const A = StoryArt;
            const [c, g] = A.canvas(40, 120);
            const cx = 20, base = 116;
            g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(cx, base - 2, 12, 4, 0, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.rect(cx - 4, base - 92, 8, 90); A.fillOut(g, '#4a4a56');
            g.fillStyle = '#6a6a78'; g.fillRect(cx - 8, base - 8, 16, 6);
            g.beginPath(); g.rect(cx - 12, base - 116, 24, 26); A.fillOut(g, '#3a3a46');
            g.fillStyle = '#ffe6a0'; g.fillRect(cx - 8, base - 112, 16, 18);
            g.strokeStyle = '#8fd0ff'; g.lineWidth = 1; g.beginPath(); g.arc(cx, base - 60, 5, 0, Math.PI * 2); g.stroke();
            return { c, ax: cx, ay: base - 2 };
        },
        
        bench() {
            const A = StoryArt;
            const [c, g] = A.canvas(100, 50);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(8, 40, 84, 8);
            g.fillStyle = '#5e3e24'; g.fillRect(12, 26, 8, 20); g.fillRect(80, 26, 8, 20);
            g.beginPath(); g.rect(6, 16, 88, 14); A.fillOut(g, '#9a6a3a');
            g.fillStyle = '#7a5230'; g.fillRect(6, 22, 88, 2);
            return { c, ax: 50, ay: 46 };
        },
        
        sign(p) {
            const A = StoryArt;
            const [c, g] = A.canvas(80, 90);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(40, 86, 14, 4, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#5e3e24'; g.fillRect(36, 40, 8, 46);
            g.beginPath(); g.rect(6, 10, 68, 36); A.fillOut(g, '#a8784a');
            g.fillStyle = '#7a5230'; g.fillRect(6, 26, 68, 2);
            g.fillStyle = '#3a2412'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(p.text || '', 40, 29);
            return { c, ax: 40, ay: 86 };
        },
        
        barrel() {
            const A = StoryArt;
            const [c, g] = A.canvas(44, 54);
            g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(22, 50, 18, 5, 0, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.ellipse(22, 14, 17, 7, 0, 0, Math.PI * 2); g.rect(5, 14, 34, 32); g.ellipse(22, 46, 17, 6, 0, 0, Math.PI);
            A.fillOut(g, '#9a6a3a');
            g.fillStyle = '#5a5a62'; g.fillRect(5, 20, 34, 3); g.fillRect(5, 38, 34, 3);
            g.beginPath(); g.ellipse(22, 14, 13, 5, 0, 0, Math.PI * 2); g.fillStyle = '#7a5230'; g.fill();
            return { c, ax: 22, ay: 50 };
        },
        
        crate() {
            const A = StoryArt;
            const [c, g] = A.canvas(50, 52);
            g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(4, 44, 44, 6);
            g.beginPath(); g.rect(5, 8, 40, 38); A.fillOut(g, '#b0844e');
            g.fillStyle = '#8a6234'; g.fillRect(5, 8, 40, 8); g.fillRect(5, 26, 40, 3);
            g.strokeStyle = '#7a5228'; g.lineWidth = 3; g.beginPath(); g.moveTo(8, 44); g.lineTo(42, 18); g.stroke();
            return { c, ax: 25, ay: 46 };
        },
        
        stall(p) {
            const A = StoryArt, w = p.w || 180;
            const [c, g] = A.canvas(w + 10, 70);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(8, 60, w - 6, 8);
            g.beginPath(); g.rect(5, 24, w, 38); A.fillOut(g, '#8a5a30');
            g.fillStyle = '#6b4220'; g.fillRect(5, 24, w, 6);
            // 品物
            const goods = ['#d8a05a', '#e0405a', '#6fcf6a', '#f2e6c0', '#c97a3a', '#a0c0e0'];
            for (let i = 0; i < 8; i++) {
                g.fillStyle = goods[i % goods.length];
                g.beginPath(); g.arc(18 + i * (w - 26) / 7, 20, 7, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#2a1a12'; g.lineWidth = 1.5; g.stroke();
            }
            return { c, ax: 5 + w / 2, ay: 62 };
        },
        
        haystack() {
            const A = StoryArt;
            const [c, g] = A.canvas(90, 74);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(45, 68, 38, 8, 0, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.moveTo(8, 66); g.quadraticCurveTo(10, 10, 45, 8); g.quadraticCurveTo(80, 10, 82, 66); g.closePath();
            A.fillOut(g, '#e0c060');
            g.strokeStyle = '#b8963a'; g.lineWidth = 2;
            for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(16 + i * 7, 62); g.quadraticCurveTo(30 + i * 4, 30, 45, 12); g.stroke(); }
            return { c, ax: 45, ay: 68 };
        },
        
        scarecrow() {
            const A = StoryArt;
            const [c, g] = A.canvas(70, 110);
            g.fillStyle = '#6b4a2b'; g.fillRect(33, 30, 5, 78); g.fillRect(8, 50, 54, 5);
            g.beginPath(); g.rect(20, 46, 30, 32); A.fillOut(g, '#7a8aa8');
            g.beginPath(); g.arc(35, 34, 13, 0, Math.PI * 2); A.fillOut(g, '#e8d8b0');
            g.beginPath(); g.moveTo(14, 28); g.lineTo(56, 28); g.lineTo(46, 12); g.lineTo(24, 12); g.closePath(); A.fillOut(g, '#c8a050');
            g.fillStyle = '#2a1a12'; g.fillRect(30, 33, 3, 3); g.fillRect(38, 33, 3, 3);
            return { c, ax: 35, ay: 106 };
        },
        
        woodpile() {
            const A = StoryArt;
            const [c, g] = A.canvas(100, 60);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(6, 50, 88, 8);
            for (let row = 0; row < 3; row++) for (let i = 0; i < 5 - row; i++) {
                const x = 14 + row * 9 + i * 17, y = 46 - row * 14;
                g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); A.fillOut(g, '#c8945a');
                g.strokeStyle = '#9a6a3a'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.stroke();
            }
            return { c, ax: 50, ay: 54 };
        },
        
        planter() {
            const A = StoryArt;
            const [c, g] = A.canvas(90, 50);
            g.beginPath(); g.rect(5, 20, 80, 26); A.fillOut(g, '#8a5a30');
            g.fillStyle = '#5a3a20'; g.fillRect(9, 22, 72, 8);
            g.fillStyle = '#5aa04a';
            for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(16 + i * 12, 18, 4, 8, (i % 2 ? 0.3 : -0.3), 0, Math.PI * 2); g.fill(); }
            return { c, ax: 45, ay: 46 };
        },
        
        cart() {
            const A = StoryArt;
            const [c, g] = A.canvas(120, 80);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(10, 68, 100, 8);
            g.beginPath(); g.rect(14, 26, 84, 30); A.fillOut(g, '#9a6a3a');
            g.fillStyle = '#7a5230'; for (let x = 14; x < 98; x += 14) g.fillRect(x, 26, 2, 30);
            g.fillStyle = '#5e3e24'; g.fillRect(96, 40, 22, 4);
            for (const x of [30, 82]) { g.beginPath(); g.arc(x, 62, 13, 0, Math.PI * 2); A.fillOut(g, '#6b4a2b'); g.fillStyle = '#3a2412'; g.fillRect(x - 2, 60, 4, 4); }
            g.fillStyle = '#e0c060'; g.beginPath(); g.ellipse(56, 24, 34, 10, 0, 0, Math.PI * 2); g.fill();
            return { c, ax: 60, ay: 74 };
        },
        
        fence_broken() {
            const A = StoryArt;
            const [c, g] = A.canvas(160, 50);
            g.fillStyle = '#8a6238'; g.strokeStyle = '#2a1a12'; g.lineWidth = 2;
            const piece = (x, y, a, l) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.rect(-l / 2, -3, l, 6); g.fill(); g.stroke(); g.restore(); };
            piece(30, 38, 0.3, 46); piece(70, 42, -0.15, 38); piece(110, 36, 0.6, 30); piece(132, 44, -0.4, 22);
            g.fillStyle = '#6b4a2b'; g.fillRect(16, 18, 7, 26); g.fillRect(140, 22, 7, 22);
            return { c, ax: 80, ay: 46 };
        },
        
        log() {
            const A = StoryArt;
            const [c, g] = A.canvas(110, 46);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(8, 36, 94, 8);
            g.beginPath(); g.rect(14, 14, 82, 24); A.fillOut(g, '#7a5232');
            g.fillStyle = '#5e3e24'; for (let x = 24; x < 92; x += 16) g.fillRect(x, 18, 10, 2);
            g.beginPath(); g.ellipse(96, 26, 8, 12, 0, 0, Math.PI * 2); A.fillOut(g, '#c8945a');
            g.fillStyle = '#5aa04a'; g.fillRect(40, 10, 8, 5); g.fillRect(64, 11, 6, 4);
            return { c, ax: 55, ay: 40 };
        },
        
        stump() {
            const A = StoryArt;
            const [c, g] = A.canvas(60, 50);
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(30, 44, 24, 6, 0, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.ellipse(30, 18, 20, 8, 0, 0, Math.PI * 2); g.rect(10, 18, 40, 22); g.ellipse(30, 40, 20, 6, 0, 0, Math.PI);
            A.fillOut(g, '#7a5232');
            g.beginPath(); g.ellipse(30, 18, 16, 6, 0, 0, Math.PI * 2); g.fillStyle = '#c8945a'; g.fill();
            g.strokeStyle = '#9a6a3a'; g.lineWidth = 1; g.beginPath(); g.ellipse(30, 18, 8, 3, 0, 0, Math.PI * 2); g.stroke();
            return { c, ax: 30, ay: 44 };
        },
        
        mushroom() {
            const A = StoryArt;
            const [c, g] = A.canvas(50, 40);
            for (const [x, s, col] of [[16, 1, '#d8584a'], [32, 0.7, '#e8a050']]) {
                g.fillStyle = '#efe4c8'; g.fillRect(x - 3 * s, 36 - 14 * s, 6 * s, 14 * s);
                g.beginPath(); g.ellipse(x, 36 - 14 * s, 11 * s, 7 * s, 0, Math.PI, 0); g.closePath(); A.fillOut(g, col, '#2a1a12', 1.5);
                g.fillStyle = '#fff'; g.fillRect(x - 4 * s, 30 - 16 * s, 3, 3);
            }
            return { c, ax: 25, ay: 38 };
        },
        
        cave() {
            const A = StoryArt;
            const [c, g] = A.canvas(240, 190);
            const cx = 120, base = 184;
            g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(cx, base - 4, 110, 18, 0, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.moveTo(cx - 110, base - 6); g.lineTo(cx - 96, base - 120); g.lineTo(cx - 40, base - 176); g.lineTo(cx + 40, base - 172); g.lineTo(cx + 100, base - 110); g.lineTo(cx + 110, base - 6); g.closePath();
            A.fillOut(g, '#7a7484', '#1e1a26', 3);
            g.fillStyle = '#948ea0'; g.beginPath(); g.moveTo(cx - 80, base - 120); g.lineTo(cx - 36, base - 164); g.lineTo(cx + 20, base - 160); g.lineTo(cx - 10, base - 120); g.closePath(); g.fill();
            // 入口
            g.beginPath(); g.moveTo(cx - 46, base - 6); g.lineTo(cx - 44, base - 70); g.quadraticCurveTo(cx, base - 118, cx + 44, base - 70); g.lineTo(cx + 46, base - 6); g.closePath();
            g.fillStyle = '#0c0a14'; g.fill();
            // 光の膜
            const gr = g.createLinearGradient(cx, base - 110, cx, base);
            gr.addColorStop(0, 'rgba(150, 210, 255, 0.55)'); gr.addColorStop(1, 'rgba(180, 140, 255, 0.25)');
            g.fillStyle = gr; g.fill();
            g.strokeStyle = 'rgba(220, 240, 255, 0.8)'; g.lineWidth = 2; g.stroke();
            g.fillStyle = '#5aa04a'; for (const x of [-90, -70, 80, 96]) g.fillRect(cx + x, base - 14, 8, 8);
            return { c, ax: cx, ay: base - 4 };
        },
        
        // ===== 家の中 =====
        bed(p) {
            const A = StoryArt;
            const [c, g] = A.canvas(110, 180);
            const col = p.color || '#5a7aa8';
            g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(8, 164, 94, 10);
            g.beginPath(); g.rect(6, 4, 98, 24); A.fillOut(g, '#7a5232');            // 頭の板
            g.beginPath(); g.rect(10, 26, 90, 142); A.fillOut(g, '#8a6238');          // わく
            g.beginPath(); g.rect(14, 30, 82, 46); A.fillOut(g, '#f2ead8', '#8a7a68', 1.5); // まくら・シーツ
            g.beginPath(); g.rect(14, 74, 82, 88); A.fillOut(g, col);                  // ふとん
            g.fillStyle = A.shade(col, 0.2); g.fillRect(14, 74, 82, 12);
            g.fillStyle = A.shade(col, -0.2); for (let y = 96; y < 160; y += 18) g.fillRect(14, y, 82, 2);
            g.beginPath(); g.ellipse(55, 48, 28, 12, 0, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
            if (p.occupied) {
                // 母さんが寝ている（顔は描かない。ふとんの上に髪）
                g.fillStyle = '#8a5a34'; g.beginPath(); g.ellipse(55, 46, 18, 12, 0, 0, Math.PI * 2); g.fill();
                g.fillStyle = A.shade(col, 0.1); g.beginPath(); g.ellipse(55, 110, 30, 44, 0, 0, Math.PI * 2); g.fill();
            }
            return { c, ax: 55, ay: 170 };
        },
        
        fireplace() {
            const A = StoryArt;
            const [c, g] = A.canvas(170, 170);
            const cx = 85, base = 166;
            g.beginPath(); g.rect(10, 20, 150, 146); A.fillOut(g, '#a29a8c');
            g.fillStyle = '#8a8274';
            for (let y = 28; y < 160; y += 16) for (let x = 14 + ((y / 16) % 2) * 12; x < 156; x += 24) g.fillRect(x, y, 20, 2);
            g.beginPath(); g.rect(4, 14, 162, 14); A.fillOut(g, '#7a5232');
            g.beginPath(); g.moveTo(40, base); g.lineTo(40, 90); g.quadraticCurveTo(85, 58, 130, 90); g.lineTo(130, base); g.closePath();
            g.fillStyle = '#1a1010'; g.fill();
            g.fillStyle = '#5e3e24'; g.fillRect(54, base - 14, 62, 10);
            return { c, ax: cx, ay: base, fire: { x: cx, y: base - 26 } };
        },
        
        stove() {
            const A = StoryArt;
            const [c, g] = A.canvas(140, 130);
            g.beginPath(); g.rect(6, 30, 128, 96); A.fillOut(g, '#8a6238');
            g.beginPath(); g.rect(6, 22, 128, 14); A.fillOut(g, '#b0844e');
            g.beginPath(); g.rect(20, 52, 50, 50); A.fillOut(g, '#4a4a56');
            g.fillStyle = '#2a2a32'; g.fillRect(28, 62, 34, 30);
            g.strokeStyle = '#8fd0ff'; g.lineWidth = 1.5; g.beginPath(); g.arc(45, 77, 10, 0, Math.PI * 2); g.stroke();
            g.fillStyle = '#7fd8ff'; g.fillRect(43, 75, 4, 4);
            // 鍋
            g.beginPath(); g.ellipse(100, 22, 22, 8, 0, 0, Math.PI * 2); g.rect(78, 6, 44, 16); A.fillOut(g, '#5a5a66');
            g.fillStyle = '#d8a05a'; g.beginPath(); g.ellipse(100, 8, 18, 5, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#c8b090'; for (const x of [84, 96, 108]) g.fillRect(x + 20, 40, 6, 6);
            return { c, ax: 70, ay: 126 };
        },
        
        cupboard(p) {
            const A = StoryArt;
            const [c, g] = A.canvas(140, 180);
            g.beginPath(); g.rect(10, 10, 120, 166); A.fillOut(g, '#8a5a30');
            g.beginPath(); g.rect(4, 4, 132, 12); A.fillOut(g, '#6b4220');
            // 棚と皿
            for (const y of [40, 80]) {
                g.fillStyle = '#5e3e24'; g.fillRect(16, y + 26, 108, 4);
                if (!p.open) for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(34 + i * 24, y + 14, 10, 0, Math.PI * 2); A.fillOut(g, '#7a9ad8', '#2a3a6a', 1.5); }
                else { g.fillStyle = '#7a9ad8'; g.fillRect(30, y + 20, 14, 5); g.fillRect(70, y + 18, 8, 7); }
            }
            if (p.open) {
                g.beginPath(); g.rect(-0, 112, 18, 60); A.fillOut(g, '#a8784a');
                g.beginPath(); g.rect(122, 112, 18, 60); A.fillOut(g, '#a8784a');
                g.fillStyle = '#1a1010'; g.fillRect(18, 116, 104, 52);
            } else {
                g.beginPath(); g.rect(16, 116, 52, 54); A.fillOut(g, '#a8784a');
                g.beginPath(); g.rect(72, 116, 52, 54); A.fillOut(g, '#a8784a');
                g.fillStyle = '#e8c060'; g.fillRect(60, 140, 5, 5); g.fillRect(75, 140, 5, 5);
            }
            return { c, ax: 70, ay: 176 };
        },
        
        table(p) {
            const A = StoryArt;
            if (p.tipped) {
                const [c, g] = A.canvas(190, 110);
                g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(10, 96, 170, 10);
                g.save(); g.translate(95, 70); g.rotate(-0.12);
                g.beginPath(); g.rect(-86, -40, 172, 40); A.fillOut(g, '#9a6a3a');
                g.fillStyle = '#7a5230'; for (let x = -80; x < 86; x += 28) g.fillRect(x, -40, 2, 40);
                g.fillStyle = '#6b4220'; g.fillRect(-80, 0, 12, 34); g.fillRect(68, 0, 12, 34);
                g.restore();
                return { c, ax: 95, ay: 104 };
            }
            const [c, g] = A.canvas(190, 120);
            g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(14, 104, 162, 10);
            g.fillStyle = '#6b4220'; g.fillRect(18, 60, 12, 50); g.fillRect(160, 60, 12, 50);
            g.beginPath(); g.rect(8, 20, 174, 56); A.fillOut(g, '#a8784a');
            g.fillStyle = '#8a5a30'; g.fillRect(8, 64, 174, 12);
            g.fillStyle = '#c8945a'; for (let x = 12; x < 180; x += 30) g.fillRect(x, 22, 2, 40);
            // 食器
            g.beginPath(); g.ellipse(60, 40, 16, 7, 0, 0, Math.PI * 2); A.fillOut(g, '#f2ead8', '#8a7a68', 1.5);
            g.beginPath(); g.ellipse(130, 40, 16, 7, 0, 0, Math.PI * 2); A.fillOut(g, '#f2ead8', '#8a7a68', 1.5);
            g.fillStyle = '#d8a05a'; g.beginPath(); g.ellipse(95, 36, 14, 8, 0, 0, Math.PI * 2); g.fill();
            return { c, ax: 95, ay: 112 };
        },
        
        chair(p) {
            const A = StoryArt;
            const [c, g] = A.canvas(60, 80);
            if (p.fallen) {
                g.save(); g.translate(30, 62); g.rotate(p.flip ? 1.3 : -1.3);
                g.beginPath(); g.rect(-18, -14, 36, 28); A.fillOut(g, '#8a5a30');
                g.fillStyle = '#6b4220'; g.fillRect(-18, -34, 6, 22); g.fillRect(12, -34, 6, 22);
                g.restore();
                return { c, ax: 30, ay: 72 };
            }
            g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(10, 70, 40, 6);
            g.fillStyle = '#6b4220'; g.fillRect(12, 46, 6, 28); g.fillRect(42, 46, 6, 28);
            g.beginPath(); g.rect(8, 8, 44, 12); A.fillOut(g, '#8a5a30');
            g.fillStyle = '#6b4220'; g.fillRect(12, 18, 5, 28); g.fillRect(43, 18, 5, 28);
            g.beginPath(); g.rect(8, 40, 44, 12); A.fillOut(g, '#a8784a');
            return { c, ax: 30, ay: 74 };
        },
        
        shelf() {
            const A = StoryArt;
            const [c, g] = A.canvas(80, 170);
            g.beginPath(); g.rect(8, 8, 64, 158); A.fillOut(g, '#8a5a30');
            const bottles = ['#6fcf6a', '#d8584a', '#7a9ad8', '#e8c060', '#c9a0ff'];
            for (let r = 0; r < 4; r++) {
                const y = 40 + r * 34;
                g.fillStyle = '#5e3e24'; g.fillRect(10, y, 60, 4);
                for (let i = 0; i < 3; i++) { g.beginPath(); g.rect(16 + i * 18, y - 18, 10, 18); A.fillOut(g, bottles[(r * 3 + i) % 5], '#2a1a12', 1); }
            }
            g.fillStyle = '#5aa04a'; for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(18 + i * 15, 12, 5, 9, 0.3, 0, Math.PI * 2); g.fill(); }
            return { c, ax: 40, ay: 166 };
        },
        
        chest(p) {
            const A = StoryArt;
            const [c, g] = A.canvas(80, 70);
            g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(6, 60, 68, 8);
            g.beginPath(); g.rect(8, 30, 64, 34); A.fillOut(g, '#8a5a30');
            if (p.open) {
                g.beginPath(); g.rect(8, 6, 64, 18); A.fillOut(g, '#a8784a');
                g.fillStyle = '#1a1010'; g.fillRect(12, 30, 56, 10);
            } else {
                g.beginPath(); g.rect(8, 20, 64, 16); A.fillOut(g, '#a8784a');
                g.fillStyle = '#e8c060'; g.fillRect(36, 30, 8, 8);
            }
            g.fillStyle = '#5a5a62'; g.fillRect(8, 48, 64, 3);
            return { c, ax: 40, ay: 64 };
        },
        
        plant() {
            const A = StoryArt;
            const [c, g] = A.canvas(60, 80);
            g.beginPath(); g.moveTo(16, 50); g.lineTo(44, 50); g.lineTo(40, 76); g.lineTo(20, 76); g.closePath(); A.fillOut(g, '#b0644a');
            g.fillStyle = '#4e9440';
            for (let i = 0; i < 6; i++) { g.save(); g.translate(30, 50); g.rotate(-1.2 + i * 0.48); g.beginPath(); g.ellipse(0, -18, 6, 18, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
            return { c, ax: 30, ay: 76 };
        }
    },
    
    // 置き物の足元の当たり（x・y からのずれ [左, 上, 幅, 高さ]）。null なら当たらない
    col(p) {
        const s = p.s || 1;
        switch (p.k) {
            case 'house': { const w = p.w || 240, h = p.h || 210; return [-w / 2 + 6, -h * 0.5, w - 12, h * 0.5 - 6]; }
            case 'tree': return [-12 * s, -14 * s, 24 * s, 16 * s];
            case 'great_tree': return [-100, -70, 200, 70];
            case 'bush': return [-20 * s, -12 * s, 40 * s, 12 * s];
            case 'rock': return [-30 * s, -18 * s, 60 * s, 18 * s];
            case 'well': return [-50, -46, 100, 46];
            case 'lamp': return [-8, -8, 16, 8];
            case 'bench': return [-44, -22, 88, 20];
            case 'sign': return [-8, -8, 16, 8];
            case 'barrel': return [-16, -14, 32, 14];
            case 'crate': return [-20, -16, 40, 16];
            case 'stall': { const w = p.w || 180; return [-w / 2, -34, w, 34]; }
            case 'haystack': return [-36, -24, 72, 24];
            case 'scarecrow': return null;
            case 'woodpile': return [-44, -22, 88, 22];
            case 'planter': return [-40, -24, 80, 24];
            case 'cart': return [-50, -26, 100, 26];
            case 'log': return [-42, -20, 84, 20];
            case 'stump': return [-18, -14, 36, 14];
            case 'cave': return [-110, -70, 220, 70];
            case 'bed': return [-48, -160, 96, 156];
            case 'fireplace': return [-78, -60, 156, 60];
            case 'stove': return [-66, -60, 132, 60];
            case 'cupboard': return [-62, -46, 124, 46];
            case 'table': return p.tipped ? [-86, -50, 172, 50] : [-86, -70, 172, 66];
            case 'chair': return p.fallen ? null : [-18, -16, 36, 14];
            case 'shelf': return [-32, -60, 64, 60];
            case 'chest': return [-32, -26, 64, 24];
            case 'plant': return [-14, -12, 28, 12];
        }
        return null;
    },
    
    // 主人公が後ろに入ると、うすくする物（大きな物）
    tall(k) { return k === 'house' || k === 'tree' || k === 'great_tree' || k === 'cave' || k === 'cupboard' || k === 'fireplace' || k === 'shelf'; },
    
    // ===== 地面（1枚の絵に描く） =====
    GROUND: {
        grass:      { base: '#6fae4f', dark: '#5c9a42', light: '#86c05e', tuft: '#4e8a38' },
        forest:     { base: '#5a9a44', dark: '#4a8638', light: '#72b05a', tuft: '#3e7430' },
        moonforest: { base: '#457e62', dark: '#386c54', light: '#5a9a7a', tuft: '#2e5e48' },
        wood:       { base: '#140c10', dark: '#140c10', light: '#140c10', tuft: '#140c10' }
    },
    
    drawGround(g, map) {
        const def = map.def, W = map.W, H = map.H, G = this.GROUND[def.ground] || this.GROUND.grass;
        const rnd = storyRandom(W * 3 + H);
        g.fillStyle = G.base; g.fillRect(0, 0, W, H);
        if (def.ground !== 'wood') {
            // 草のむら（明るい所・暗い所）と、小さな草
            for (let i = 0; i < W * H / 9000; i++) {
                g.fillStyle = rnd() < 0.5 ? G.dark : G.light;
                g.globalAlpha = 0.35;
                g.beginPath(); g.ellipse(rnd() * W, rnd() * H, 30 + rnd() * 80, 18 + rnd() * 40, 0, 0, Math.PI * 2); g.fill();
            }
            g.globalAlpha = 1;
            for (let i = 0; i < W * H / 500; i++) {
                const x = rnd() * W, y = rnd() * H;
                g.fillStyle = rnd() < 0.6 ? G.tuft : G.light;
                g.fillRect(x, y, 2, 4); g.fillRect(x + 3, y + 1, 2, 3);
            }
        }
        if (def.room) this.drawRoom(g, map);
        for (const t of map.terrain) {
            const fn = this.terrain[t.t];
            if (fn) fn.call(this, g, t, map);
        }
        for (const b of map.bridges) this.drawBridge(g, b);
    },
    
    terrain: {
        water(g, t) {
            const line = (w, col, alpha = 1) => {
                g.save(); g.globalAlpha = alpha; g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
                g.beginPath(); t.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.restore();
            };
            line(t.w + 22, '#7a6a4a');
            line(t.w + 10, '#a89468');
            line(t.w, '#3f86c8');
            line(t.w * 0.66, '#4f9ad8');
            line(t.w * 0.25, '#8fd0f0', 0.45);
            // きらめき
            const rnd = storyRandom(t.pts.length * 77 + t.w);
            g.fillStyle = 'rgba(230, 250, 255, 0.7)';
            for (let i = 0; i < t.pts.length - 1; i++) {
                const [x0, y0] = t.pts[i], [x1, y1] = t.pts[i + 1];
                const len = Math.hypot(x1 - x0, y1 - y0);
                for (let k = 0; k < len / 40; k++) {
                    const f = rnd(), off = (rnd() - 0.5) * t.w * 0.6;
                    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
                    g.fillRect(x0 + (x1 - x0) * f + nx * off, y0 + (y1 - y0) * f + ny * off, 8, 2);
                }
            }
        },
        path(g, t) {
            const trail = t.kind === 'trail';
            const line = (w, col) => {
                g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
                g.beginPath(); t.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
            };
            line(t.w + 10, trail ? '#6e8a46' : '#a8834f');
            line(t.w, trail ? '#a8925e' : '#c9a26b');
            line(t.w * 0.5, trail ? '#b49e6a' : '#d4b07a');
            const rnd = storyRandom(t.pts[0][0] + t.pts[0][1] * 3);
            for (let i = 0; i < t.pts.length - 1; i++) {
                const [x0, y0] = t.pts[i], [x1, y1] = t.pts[i + 1];
                const len = Math.hypot(x1 - x0, y1 - y0);
                for (let k = 0; k < len / 14; k++) {
                    const f = rnd(), off = (rnd() - 0.5) * t.w * 0.8;
                    const nx = -(y1 - y0) / (len || 1), ny = (x1 - x0) / (len || 1);
                    g.fillStyle = rnd() < 0.5 ? (trail ? '#8e7a4e' : '#b8915c') : (trail ? '#c0ae7a' : '#e0c08a');
                    g.fillRect(x0 + (x1 - x0) * f + nx * off, y0 + (y1 - y0) * f + ny * off, 3 + rnd() * 3, 2 + rnd() * 2);
                }
            }
        },
        plaza(g, t) {
            g.save();
            g.beginPath(); g.ellipse(t.x, t.y, t.rx + 8, t.ry + 8, 0, 0, Math.PI * 2); g.fillStyle = '#8c8474'; g.fill();
            g.beginPath(); g.ellipse(t.x, t.y, t.rx, t.ry, 0, 0, Math.PI * 2); g.fillStyle = '#b8b0a0'; g.fill();
            g.clip();
            const rnd = storyRandom(t.x + t.y);
            for (let y = t.y - t.ry; y < t.y + t.ry; y += 18) {
                for (let x = t.x - t.rx + ((y / 18) % 2) * 14; x < t.x + t.rx; x += 28) {
                    g.fillStyle = rnd() < 0.5 ? '#aaa292' : '#c4bcac';
                    StoryArt.roundRect(g, x, y, 25, 15, 4); g.fill();
                    g.strokeStyle = '#8c8474'; g.lineWidth = 1; g.stroke();
                }
            }
            g.restore();
        },
        field(g, t) {
            g.fillStyle = '#6f4c2a'; g.fillRect(t.x - 6, t.y - 6, t.w + 12, t.h + 12);
            g.fillStyle = '#8a6238'; g.fillRect(t.x, t.y, t.w, t.h);
            const rnd = storyRandom(t.x * 5 + t.y);
            for (let y = t.y + 14; y < t.y + t.h; y += 28) {
                g.fillStyle = '#6f4c2a'; g.fillRect(t.x + 4, y + 8, t.w - 8, 4);
                for (let x = t.x + 12; x < t.x + t.w - 8; x += 16) {
                    if (t.crop === 'wheat') {
                        g.fillStyle = rnd() < 0.5 ? '#e8c860' : '#d8b048';
                        g.fillRect(x, y - 8, 4, 14); g.fillRect(x - 3, y - 10, 10, 5);
                        g.fillStyle = '#b8963a'; g.fillRect(x + 1, y + 2, 2, 6);
                    } else {
                        g.fillStyle = '#4e9440';
                        g.beginPath(); g.ellipse(x, y, 7, 5, 0, 0, Math.PI * 2); g.fill();
                        g.fillStyle = '#72b85a'; g.fillRect(x - 2, y - 4, 4, 4);
                        if (rnd() < 0.25) { g.fillStyle = '#e0602a'; g.fillRect(x + 3, y + 1, 4, 4); }
                    }
                }
            }
            g.strokeStyle = '#5e3e24'; g.lineWidth = 3; g.strokeRect(t.x - 6, t.y - 6, t.w + 12, t.h + 12);
        },
        flowers(g, t) {
            const rnd = storyRandom(t.seed || 1);
            const cols = t.colors || ['#ffffff', '#ffd76a'];
            for (let i = 0; i < (t.n || 12); i++) {
                const x = t.x + rnd() * t.w, y = t.y + rnd() * t.h;
                g.fillStyle = '#3e7a32'; g.fillRect(x + 1, y + 3, 2, 5);
                g.fillStyle = cols[i % cols.length];
                g.fillRect(x - 2, y, 3, 3); g.fillRect(x + 2, y, 3, 3); g.fillRect(x, y - 2, 3, 3); g.fillRect(x, y + 2, 3, 3);
                g.fillStyle = '#ffcf3a'; g.fillRect(x, y, 3, 3);
            }
        },
        glowflowers(g, t) {
            const rnd = storyRandom(t.seed || 1);
            for (let i = 0; i < (t.n || 12); i++) {
                const x = t.x + rnd() * t.w, y = t.y + rnd() * t.h;
                g.fillStyle = '#2e5e48'; g.fillRect(x + 1, y + 3, 2, 7);
                g.fillStyle = '#bfe8ff';
                g.beginPath(); g.ellipse(x + 2, y + 1, 5, 4, 0, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#ffffff'; g.fillRect(x + 1, y, 3, 2);
            }
        },
        clearing(g, t) {
            const gr = g.createRadialGradient(t.x, t.y, 10, t.x, t.y, Math.max(t.rx, t.ry));
            gr.addColorStop(0, 'rgba(180, 210, 140, 0.45)'); gr.addColorStop(1, 'rgba(180, 210, 140, 0)');
            g.fillStyle = gr;
            g.beginPath(); g.ellipse(t.x, t.y, t.rx, t.ry, 0, 0, Math.PI * 2); g.fill();
        },
        stones(g, t) {
            for (let i = 0; i < (t.n || 3); i++) {
                const x = t.vertical ? t.x + (i % 2 ? 10 : -10) : t.x - 40 + i * 28, y = t.vertical ? t.y - 30 + i * 22 : t.y + (i % 2 ? 6 : -6);
                g.beginPath(); g.ellipse(x, y, 14, 9, 0, 0, Math.PI * 2); StoryArt.fillOut(g, '#9a948c', '#4a463e', 2);
                g.fillStyle = '#b8b2a8'; g.fillRect(x - 6, y - 4, 8, 3);
            }
        },
        magic_circle(g, t) {
            g.save();
            g.translate(t.x, t.y); g.scale(1, 0.55);
            g.strokeStyle = 'rgba(200, 230, 255, 0.55)'; g.lineWidth = 3;
            for (const r of [t.r, t.r * 0.82, t.r * 0.45]) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
            g.beginPath();
            for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.moveTo(Math.cos(a) * t.r * 0.82, Math.sin(a) * t.r * 0.82); g.lineTo(Math.cos(a + Math.PI * 2 / 3) * t.r * 0.82, Math.sin(a + Math.PI * 2 / 3) * t.r * 0.82); }
            g.stroke();
            g.fillStyle = 'rgba(200, 230, 255, 0.6)';
            for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; g.fillRect(Math.cos(a) * t.r * 0.91 - 3, Math.sin(a) * t.r * 0.91 - 3, 6, 6); }
            g.restore();
        },
        rug(g, t) {
            g.fillStyle = StoryArt.shade(t.color || '#9a3a3a', -0.3); g.fillRect(t.x - t.w / 2 - 6, t.y - t.h / 2 - 6, t.w + 12, t.h + 12);
            g.fillStyle = t.color || '#9a3a3a'; g.fillRect(t.x - t.w / 2, t.y - t.h / 2, t.w, t.h);
            g.strokeStyle = '#e8c060'; g.lineWidth = 3; g.strokeRect(t.x - t.w / 2 + 10, t.y - t.h / 2 + 10, t.w - 20, t.h - 20);
            g.fillStyle = '#e8c060';
            g.beginPath(); g.moveTo(t.x, t.y - 24); g.lineTo(t.x + 30, t.y); g.lineTo(t.x, t.y + 24); g.lineTo(t.x - 30, t.y); g.closePath(); g.fill();
        },
        decal(g, t, map) {
            if (t.states && !t.states.includes(map.state)) return;
            const rnd = storyRandom(t.x + t.y);
            if (t.k === 'trampled') {
                for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(120, 90, 50, 0.5)'; g.beginPath(); g.ellipse(t.x + rnd() * t.w, t.y + rnd() * t.h, 12, 6, rnd(), 0, Math.PI * 2); g.fill(); }
                for (let i = 0; i < 18; i++) { g.fillStyle = rnd() < 0.5 ? '#ff9ab0' : '#ffd76a'; g.fillRect(t.x + rnd() * t.w, t.y + rnd() * t.h, 3, 2); }
            } else if (t.k === 'debris') {
                for (let i = 0; i < 26; i++) {
                    const x = t.x - t.w / 2 + rnd() * t.w, y = t.y - t.h / 2 + rnd() * t.h;
                    const r = rnd();
                    g.fillStyle = r < 0.3 ? '#7a9ad8' : r < 0.5 ? '#f2ead8' : r < 0.75 ? '#5aa04a' : '#8a5a30';
                    g.save(); g.translate(x, y); g.rotate(rnd() * 3); g.fillRect(-5, -3, 6 + rnd() * 8, 4 + rnd() * 3); g.restore();
                }
            } else if (t.k === 'boots') {
                g.fillStyle = 'rgba(70, 48, 26, 0.55)';
                for (let i = 0; i < 7; i++) {
                    const x = t.x - t.w / 2 + i * (t.w / 7) + (i % 2 ? 10 : 0), y = t.y + 40 - i * 14;
                    g.beginPath(); g.ellipse(x, y, 7, 12, 0.3, 0, Math.PI * 2); g.fill();
                }
            }
        }
    },
    
    drawBridge(g, b) {
        if (b.log) {
            for (let i = 0; i < 3; i++) {
                const y = b.y + 10 + i * (b.h - 20) / 2;
                g.beginPath(); g.rect(b.x, y - 12, b.w, 24); StoryArt.fillOut(g, '#7a5232');
                g.fillStyle = '#5e3e24'; g.fillRect(b.x + 10, y - 4, b.w - 20, 2);
            }
            return;
        }
        if (b.vertical) {
            // たての橋（上下に渡る）：板は横、手すりは左右
            g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(b.x + 6, b.y + 6, b.w, b.h);
            g.fillStyle = '#9a6a3a'; g.fillRect(b.x, b.y, b.w, b.h);
            g.fillStyle = '#7a5230';
            for (let y = b.y; y < b.y + b.h; y += 14) g.fillRect(b.x, y, b.w, 2);
            g.fillStyle = '#5e3e24'; g.fillRect(b.x - 4, b.y - 4, 10, b.h + 8); g.fillRect(b.x + b.w - 6, b.y - 4, 10, b.h + 8);
            for (const y of [b.y - 6, b.y + b.h / 2 - 6, b.y + b.h - 8]) { g.fillStyle = '#4a2e18'; g.fillRect(b.x - 6, y, 14, 14); g.fillRect(b.x + b.w - 8, y, 14, 14); }
            return;
        }
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(b.x, b.y + 6, b.w, b.h);
        g.fillStyle = '#9a6a3a'; g.fillRect(b.x, b.y, b.w, b.h);
        g.fillStyle = '#7a5230';
        for (let x = b.x; x < b.x + b.w; x += 14) g.fillRect(x, b.y, 2, b.h);
        g.fillStyle = '#5e3e24'; g.fillRect(b.x - 4, b.y - 4, b.w + 8, 10); g.fillRect(b.x - 4, b.y + b.h - 6, b.w + 8, 10);
        for (const x of [b.x, b.x + b.w / 2, b.x + b.w - 8]) { g.fillStyle = '#4a2e18'; g.fillRect(x, b.y - 14, 8, 18); g.fillRect(x, b.y + b.h - 10, 8, 18); }
    },
    
    // 家の中：床（板）・壁（上の壁は窓つき）・外は暗い
    drawRoom(g, map) {
        const R = map.def.room, wallH = R.wall || 150;
        g.fillStyle = '#0c080a'; g.fillRect(0, 0, map.W, map.H);
        // 床
        g.fillStyle = '#b07a48'; g.fillRect(R.x, R.y, R.w, R.h);
        const rnd = storyRandom(R.x + R.w);
        for (let y = R.y; y < R.y + R.h; y += 26) {
            g.fillStyle = '#8a5a32'; g.fillRect(R.x, y, R.w, 2);
            for (let x = R.x + ((y / 26) % 3) * 50; x < R.x + R.w; x += 150) g.fillRect(x, y, 2, 26);
            for (let k = 0; k < 6; k++) { g.fillStyle = rnd() < 0.5 ? '#a06e40' : '#bc8854'; g.fillRect(R.x + rnd() * R.w, y + 6 + rnd() * 14, 20 + rnd() * 30, 2); }
        }
        // 上の壁
        const wy = R.y - wallH;
        g.fillStyle = '#d8c4a0'; g.fillRect(R.x, wy, R.w, wallH);
        g.fillStyle = '#6b4a2b';
        g.fillRect(R.x, wy, R.w, 10); g.fillRect(R.x, R.y - 16, R.w, 16);
        for (let x = R.x; x < R.x + R.w; x += 160) g.fillRect(x, wy, 8, wallH);
        g.fillStyle = '#c8b08a'; g.fillRect(R.x, R.y - 50, R.w, 34);
        // 窓
        for (const wx of [R.x + 140, R.x + R.w - 290]) {
            g.fillStyle = '#3a4a6a'; g.fillRect(wx, wy + 30, 70, 60);
            g.fillStyle = 'rgba(190, 225, 255, 0.75)'; g.fillRect(wx + 4, wy + 34, 62, 52);
            g.fillStyle = '#6b4a2b'; g.fillRect(wx + 33, wy + 30, 4, 60); g.fillRect(wx, wy + 58, 70, 4);
            g.strokeStyle = '#2a1a12'; g.lineWidth = 2; g.strokeRect(wx, wy + 30, 70, 60);
        }
        // 横と下の壁のふち
        g.fillStyle = '#4a2e18';
        g.fillRect(R.x - 14, wy, 14, R.h + wallH + 14);
        g.fillRect(R.x + R.w, wy, 14, R.h + wallH + 14);
        const door = map.exits[0] ? map.exits[0].rect : null;
        const dx0 = door ? door[0] : R.x + R.w / 2 - 50, dx1 = door ? door[0] + door[2] : R.x + R.w / 2 + 50;
        g.fillRect(R.x - 14, R.y + R.h, dx0 - R.x + 14, 14);
        g.fillRect(dx1, R.y + R.h, R.x + R.w - dx1 + 14, 14);
        // 戸口のしきい
        g.fillStyle = '#7a5232'; g.fillRect(dx0, R.y + R.h, dx1 - dx0, 10);
        g.fillStyle = 'rgba(255, 230, 170, 0.18)'; g.fillRect(dx0, R.y + R.h + 10, dx1 - dx0, 60);
    },
    
    // ===== 柵（1本の折れ線を、短い区切りの置き物にする） =====
    fenceSprite(len, low, horizontal) {
        const key = `fence|${Math.round(len)}|${low ? 1 : 0}|${horizontal ? 1 : 0}`;
        let v = this.cache.get(key);
        if (v) return v;
        const h = low ? 30 : 42;
        if (horizontal) {
            const [c, g] = this.canvas(len + 8, h + 8);
            g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, h, len + 8, 6);
            g.fillStyle = '#8a6238'; g.strokeStyle = '#2a1a12'; g.lineWidth = 2;
            for (const y of [h * 0.3, h * 0.62]) { g.beginPath(); g.rect(2, y, len + 4, 6); g.fill(); g.stroke(); }
            for (let x = 2; x <= len + 2; x += 32) { g.beginPath(); g.rect(x, 2, 8, h); g.fillStyle = '#7a5232'; g.fill(); g.stroke(); }
            v = { c, ax: 4, ay: h + 2 };
        } else {
            const [c, g] = this.canvas(20, len + h + 8);
            g.fillStyle = '#8a6238'; g.strokeStyle = '#2a1a12'; g.lineWidth = 2;
            g.beginPath(); g.rect(6, 4, 8, len + h - 4); g.fill(); g.stroke();
            for (let y = 4; y <= len + 4; y += 32) { g.beginPath(); g.rect(3, y, 14, h * 0.6); g.fillStyle = '#7a5232'; g.fill(); g.stroke(); }
            v = { c, ax: 10, ay: len + h };
        }
        this.cache.set(key, v);
        return v;
    },
    
    // ===== 人（仮の絵）：90px 前後。正式な絵（actors/<id>/<向き>_<1〜3>.png）があればそちら =====
    actor(charId, look, dir, frame, pose, opts = {}) {
        const key = `actor|${charId}|${dir}|${frame}|${pose}|${opts.sword === false ? 0 : 1}|${opts.small ? 1 : 0}`;
        let v = this.cache.get(key);
        if (v) return v;
        const s = opts.small ? 0.78 : 1;
        const [c, g] = this.canvas(96, 110);
        const L = look || {};
        const cx = 48, foot = 104;
        const skin = L.skin || '#f0c8a4', hair = L.hair || '#4a3420', cloth = L.cloth || '#6a8aa8';
        const outline = '#2a1a12';
        if (pose === 'lying') {
            // 横になった姿：立ち姿を描いて回す
            const st = this.actor(charId, look, 'down', 1, 'stand', opts);
            const [c2, g2] = this.canvas(120, 70);
            g2.fillStyle = 'rgba(0,0,0,0.25)'; g2.beginPath(); g2.ellipse(60, 52, 52, 12, 0, 0, Math.PI * 2); g2.fill();
            g2.save(); g2.translate(64, 40); g2.rotate(-Math.PI / 2); g2.scale(0.9, 1);
            g2.drawImage(st.c, -st.ax, -st.c.height * 0.72);
            g2.restore();
            v = { c: c2, ax: 60, ay: 56 };
            this.cache.set(key, v);
            return v;
        }
        if (charId === 'baby' || L.baby) {
            const [c3, g3] = this.canvas(60, 40);
            g3.fillStyle = 'rgba(0,0,0,0.2)'; g3.beginPath(); g3.ellipse(30, 32, 22, 6, 0, 0, Math.PI * 2); g3.fill();
            g3.beginPath(); g3.ellipse(30, 24, 22, 11, 0, 0, Math.PI * 2); this.fillOut(g3, (L && L.cloth) || '#e8e0f4');
            g3.beginPath(); g3.arc(16, 22, 8, 0, Math.PI * 2); this.fillOut(g3, (L && L.skin) || '#f6d8c4');
            g3.fillStyle = '#2a1a12'; g3.fillRect(13, 21, 2, 2); g3.fillRect(18, 21, 2, 2);
            v = { c: c3, ax: 30, ay: 34 };
            this.cache.set(key, v);
            return v;
        }
        g.save();
        g.translate(cx, foot); g.scale(s, s); g.translate(-cx, -foot);
        const sit = pose === 'sit';
        const bodyTop = sit ? 60 : 50, bodyH = sit ? 28 : 34;
        // 影
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(cx, foot - 2, 22, 7, 0, 0, Math.PI * 2); g.fill();
        // 足
        const step = frame === 0 ? -1 : frame === 2 ? 1 : 0;
        g.fillStyle = '#3a2a22';
        if (sit) {
            g.fillRect(cx - 14, foot - 14, 12, 10); g.fillRect(cx + 2, foot - 14, 12, 10);
        } else if (dir === 'left' || dir === 'right') {
            g.fillRect(cx - 6 + step * 5, foot - 18, 9, 16); g.fillRect(cx - 3 - step * 5, foot - 18, 9, 16);
        } else {
            g.fillRect(cx - 11, foot - 18 - (step > 0 ? 3 : 0), 9, 16); g.fillRect(cx + 2, foot - 18 - (step < 0 ? 3 : 0), 9, 16);
        }
        // マント（後ろ）
        if (L.cape && dir !== 'up') { g.beginPath(); g.moveTo(cx - 18, bodyTop + 2); g.lineTo(cx + 18, bodyTop + 2); g.lineTo(cx + 22, foot - 12); g.lineTo(cx - 22, foot - 12); g.closePath(); this.fillOut(g, L.cape, outline); }
        // 長い髪（後ろ）
        if (L.hairStyle === 'long' && dir !== 'up') { g.beginPath(); g.ellipse(cx, bodyTop + 4, 21, 26, 0, 0, Math.PI * 2); this.fillOut(g, hair, outline); }
        // 体
        this.roundRect(g, cx - 17, bodyTop, 34, bodyH + 4, 9); this.fillOut(g, cloth, outline);
        if (L.apron && dir !== 'up') { this.roundRect(g, cx - 11, bodyTop + 10, 22, bodyH - 4, 5); this.fillOut(g, L.apron, outline, 1.5); }
        if (L.shawl) { g.beginPath(); g.moveTo(cx - 18, bodyTop + 2); g.lineTo(cx + 18, bodyTop + 2); g.lineTo(cx, bodyTop + 18); g.closePath(); this.fillOut(g, L.shawl, outline, 1.5); }
        if (L.trim) { g.fillStyle = L.trim; g.fillRect(cx - 17, bodyTop + bodyH - 2, 34, 4); g.fillRect(cx - 2, bodyTop + 4, 4, bodyH - 6); }
        if (L.cape && dir === 'up') { g.beginPath(); g.moveTo(cx - 19, bodyTop + 2); g.lineTo(cx + 19, bodyTop + 2); g.lineTo(cx + 23, foot - 10); g.lineTo(cx - 23, foot - 10); g.closePath(); this.fillOut(g, L.cape, outline); }
        // 腕
        const holding = pose === 'hold';
        g.fillStyle = this.shade(cloth, -0.15);
        if (holding) {
            g.beginPath(); g.ellipse(cx, bodyTop + 20, 14, 9, 0, 0, Math.PI * 2); this.fillOut(g, '#e8e0f4', outline, 1.5);
            g.beginPath(); g.arc(cx - 6, bodyTop + 18, 5, 0, Math.PI * 2); this.fillOut(g, '#f6d8c4', outline, 1);
            g.fillStyle = skin; g.fillRect(cx - 16, bodyTop + 22, 8, 6); g.fillRect(cx + 8, bodyTop + 22, 8, 6);
        } else if (dir === 'left' || dir === 'right') {
            const sx = dir === 'left' ? 1 : -1;
            g.beginPath(); g.rect(cx - 4 + sx * 2 + step * 3, bodyTop + 6, 8, 24); this.fillOut(g, this.shade(cloth, -0.15), outline, 1.5);
            g.fillStyle = skin; g.fillRect(cx - 3 + sx * 2 + step * 3, bodyTop + 28, 6, 6);
        } else {
            for (const sx of [-1, 1]) {
                g.beginPath(); g.rect(cx + sx * 20 - 4, bodyTop + 4 + (sx === step ? 2 : 0), 8, 24); this.fillOut(g, this.shade(cloth, -0.15), outline, 1.5);
                g.fillStyle = skin; g.fillRect(cx + sx * 20 - 3, bodyTop + 26 + (sx === step ? 2 : 0), 6, 6);
            }
        }
        // 剣（腰）
        if (L.sword && opts.sword !== false) {
            g.save(); g.translate(cx + (dir === 'left' ? -14 : 14), bodyTop + 26); g.rotate(dir === 'left' ? 0.5 : -0.5);
            g.fillStyle = '#c8ccd8'; g.fillRect(-2, -2, 4, 30); g.fillStyle = '#6b4a2b'; g.fillRect(-6, -6, 12, 5); g.fillRect(-2, -14, 4, 9);
            g.strokeStyle = outline; g.lineWidth = 1; g.strokeRect(-2, -2, 4, 30);
            g.restore();
        }
        // 松明
        if (L.torch) {
            g.fillStyle = '#6b4a2b'; g.fillRect(cx + 18, bodyTop - 14, 5, 34);
            g.fillStyle = '#ffb040'; g.beginPath(); g.ellipse(cx + 20, bodyTop - 20, 7, 11, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#fff0a0'; g.beginPath(); g.ellipse(cx + 20, bodyTop - 18, 3, 6, 0, 0, Math.PI * 2); g.fill();
        }
        // 頭
        const hy = bodyTop - 14;
        if (L.hairStyle === 'hood') {
            g.beginPath(); g.arc(cx, hy, 21, Math.PI, 0); g.lineTo(cx + 22, hy + 14); g.lineTo(cx - 22, hy + 14); g.closePath(); this.fillOut(g, L.hood || '#3a3a46', outline);
        }
        g.beginPath(); g.arc(cx, hy, 17, 0, Math.PI * 2); this.fillOut(g, dir === 'up' && L.hairStyle !== 'bald' ? hair : skin, outline);
        // 髪
        g.fillStyle = hair;
        if (dir !== 'up') {
            if (L.hairStyle === 'bald') {
                g.fillRect(cx - 17, hy - 2, 6, 10); g.fillRect(cx + 11, hy - 2, 6, 10);
            } else if (L.hairStyle === 'hood') {
                g.beginPath(); g.arc(cx, hy - 2, 17, Math.PI * 1.05, Math.PI * 1.95); g.lineTo(cx, hy - 6); g.closePath(); g.fillStyle = L.hood || '#3a3a46'; g.fill();
            } else if (L.hairStyle === 'hat') {
                g.beginPath(); g.ellipse(cx, hy - 8, 26, 8, 0, 0, Math.PI * 2); this.fillOut(g, L.hat || '#d8b860', outline);
                g.beginPath(); g.ellipse(cx, hy - 14, 14, 9, 0, Math.PI, 0); this.fillOut(g, L.hat || '#d8b860', outline);
            } else {
                g.beginPath(); g.arc(cx, hy - 2, 17.5, Math.PI * 1.02, Math.PI * 1.98); g.lineTo(cx + 14, hy - 4); g.lineTo(cx + 6, hy - 8); g.lineTo(cx - 4, hy - 5); g.lineTo(cx - 14, hy - 4); g.closePath();
                g.fill(); g.strokeStyle = outline; g.lineWidth = 1.5; g.stroke();
                if (dir === 'left') g.fillRect(cx + 6, hy - 10, 11, 18);
                if (dir === 'right') g.fillRect(cx - 17, hy - 10, 11, 18);
                if (L.hairStyle === 'long') { g.fillRect(cx - 18, hy - 4, 6, 26); g.fillRect(cx + 12, hy - 4, 6, 26); }
            }
            if (L.hairStyle === 'bun') { g.beginPath(); g.arc(cx, hy - 19, 8, 0, Math.PI * 2); this.fillOut(g, hair, outline, 1.5); }
            // 目
            g.fillStyle = L.eye || '#2a1a12';
            if (dir === 'down') { g.fillRect(cx - 8, hy + 1, 4, 5); g.fillRect(cx + 4, hy + 1, 4, 5); }
            else if (dir === 'left') g.fillRect(cx - 10, hy + 1, 4, 5);
            else if (dir === 'right') g.fillRect(cx + 6, hy + 1, 4, 5);
            if (L.beard) { g.beginPath(); g.ellipse(cx + (dir === 'left' ? -4 : dir === 'right' ? 4 : 0), hy + 12, 11, 8, 0, 0, Math.PI); this.fillOut(g, L.beard, outline, 1.5); }
            // ほお
            if (dir === 'down') { g.fillStyle = 'rgba(255, 120, 120, 0.35)'; g.fillRect(cx - 12, hy + 7, 4, 3); g.fillRect(cx + 8, hy + 7, 4, 3); }
        } else {
            if (L.hairStyle === 'bun') { g.beginPath(); g.arc(cx, hy - 14, 9, 0, Math.PI * 2); this.fillOut(g, hair, outline, 1.5); }
            if (L.hairStyle === 'long') { g.fillStyle = hair; g.fillRect(cx - 16, hy, 32, 22); }
            if (L.hairStyle === 'hood') { g.beginPath(); g.arc(cx, hy, 18, 0, Math.PI * 2); g.fillStyle = L.hood || '#3a3a46'; g.fill(); }
            if (L.hairStyle === 'hat') { g.beginPath(); g.ellipse(cx, hy - 8, 26, 8, 0, 0, Math.PI * 2); this.fillOut(g, L.hat || '#d8b860', outline); }
        }
        g.restore();
        v = { c, ax: cx, ay: foot - 2 };
        this.cache.set(key, v);
        return v;
    },
    
    // ===== 立ち絵（仮）：胸から上 =====
    portrait(charId, look, face, gender) {
        const key = `portrait|${charId}|${face}|${gender || ''}`;
        let v = this.cache.get(key);
        if (v) return v;
        const [c, g] = this.canvas(300, 340);
        const L = charId === 'hero' ? StoryArt.heroLook(gender) : (look || {});
        const skin = L.skin || '#f0c8a4', hair = L.hair || '#4a3420', cloth = L.cloth || '#6a8aa8', eye = L.eye || '#2a1a12';
        const outline = '#2a1a12';
        const cx = 150;
        // 後ろの光
        const gr = g.createRadialGradient(cx, 170, 20, cx, 170, 170);
        gr.addColorStop(0, L.glow ? 'rgba(170, 210, 255, 0.45)' : 'rgba(255, 230, 180, 0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 300, 340);
        // 長い髪（後ろ）
        if (L.hairStyle === 'long') { g.beginPath(); g.ellipse(cx, 190, 92, 120, 0, 0, Math.PI * 2); this.fillOut(g, hair, outline, 3); }
        if (L.hairStyle === 'hood') { g.beginPath(); g.ellipse(cx, 160, 104, 112, 0, 0, Math.PI * 2); this.fillOut(g, L.hood || '#3a3a46', outline, 3); }
        // 肩・体
        g.beginPath(); g.moveTo(cx - 120, 340); g.quadraticCurveTo(cx - 110, 250, cx - 40, 238); g.lineTo(cx + 40, 238); g.quadraticCurveTo(cx + 110, 250, cx + 120, 340); g.closePath();
        this.fillOut(g, cloth, outline, 3);
        if (L.cape) { g.fillStyle = L.cape; g.fillRect(cx - 120, 300, 40, 40); g.fillRect(cx + 80, 300, 40, 40); }
        if (L.apron) { g.beginPath(); g.moveTo(cx - 50, 340); g.lineTo(cx - 42, 268); g.lineTo(cx + 42, 268); g.lineTo(cx + 50, 340); g.closePath(); this.fillOut(g, L.apron, outline, 2); }
        if (L.shawl) { g.beginPath(); g.moveTo(cx - 100, 270); g.quadraticCurveTo(cx, 320, cx + 100, 270); g.lineTo(cx + 80, 245); g.lineTo(cx - 80, 245); g.closePath(); this.fillOut(g, L.shawl, outline, 2); }
        if (L.trim) { g.fillStyle = L.trim; g.fillRect(cx - 6, 240, 12, 100); }
        // 首・顔
        g.fillStyle = skin; g.fillRect(cx - 18, 200, 36, 44); g.strokeStyle = outline; g.lineWidth = 2; g.strokeRect(cx - 18, 200, 36, 44);
        g.beginPath(); g.ellipse(cx, 150, 66, 74, 0, 0, Math.PI * 2); this.fillOut(g, skin, outline, 3);
        // 髪（前）
        g.fillStyle = hair;
        if (L.hairStyle === 'bald') {
            g.beginPath(); g.ellipse(cx - 60, 150, 14, 30, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(cx + 60, 150, 14, 30, 0, 0, Math.PI * 2); g.fill();
        } else if (L.hairStyle === 'hood') {
            g.beginPath(); g.ellipse(cx, 96, 74, 46, 0, Math.PI, 0); g.fillStyle = L.hood || '#3a3a46'; g.fill();
            g.fillStyle = hair; g.beginPath(); g.ellipse(cx, 104, 58, 24, 0, Math.PI, 0); g.fill();
        } else if (L.hairStyle === 'hat') {
            g.beginPath(); g.ellipse(cx, 100, 64, 30, 0, Math.PI, 0); g.fill();
            g.beginPath(); g.ellipse(cx, 92, 110, 26, 0, 0, Math.PI * 2); this.fillOut(g, L.hat || '#d8b860', outline, 3);
            g.beginPath(); g.ellipse(cx, 80, 58, 36, 0, Math.PI, 0); this.fillOut(g, L.hat || '#d8b860', outline, 3);
        } else {
            g.beginPath(); g.moveTo(cx - 70, 160); g.quadraticCurveTo(cx - 76, 70, cx, 66); g.quadraticCurveTo(cx + 76, 70, cx + 70, 160);
            g.lineTo(cx + 54, 120); g.lineTo(cx + 30, 128); g.lineTo(cx + 10, 108); g.lineTo(cx - 14, 126); g.lineTo(cx - 40, 112); g.lineTo(cx - 58, 134); g.closePath();
            this.fillOut(g, hair, outline, 3);
            if (L.hairStyle === 'bun') { g.beginPath(); g.arc(cx + 30, 70, 26, 0, Math.PI * 2); this.fillOut(g, hair, outline, 3); }
            if (L.hairStyle === 'long') { g.fillStyle = hair; g.fillRect(cx - 74, 150, 20, 110); g.fillRect(cx + 54, 150, 20, 110); }
            g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(cx - 30, 82, 40, 6);
        }
        if (L.beard) { g.beginPath(); g.ellipse(cx, 200, 50, 34, 0, 0, Math.PI); this.fillOut(g, L.beard, outline, 2); }
        // 表情
        const eyeY = 158;
        g.strokeStyle = outline; g.fillStyle = eye; g.lineWidth = 3;
        const closed = face === 'pain' || face === 'smile' || face === 'smile_weak';
        for (const sx of [-1, 1]) {
            const ex = cx + sx * 26;
            if (closed) {
                g.beginPath();
                if (face === 'pain') { g.moveTo(ex - 12, eyeY - 2); g.lineTo(ex + 12, eyeY + 2); }
                else { g.arc(ex, eyeY + 4, 11, Math.PI * 1.1, Math.PI * 1.9); }
                g.stroke();
            } else {
                const big = face === 'surprised' || face === 'fear';
                g.beginPath(); g.ellipse(ex, eyeY, big ? 10 : 8, big ? 14 : 12, 0, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#ffffff'; g.fillRect(ex - 4, eyeY - 7, 4, 4); g.fillStyle = eye;
            }
            // まゆ
            g.beginPath();
            const by = eyeY - 22;
            if (face === 'angry') { g.moveTo(ex - 14 * sx, by - 6); g.lineTo(ex + 12 * sx, by + 4); }
            else if (face === 'sad' || face === 'worry' || face === 'pain' || face === 'fear') { g.moveTo(ex - 14 * sx, by + 4); g.lineTo(ex + 12 * sx, by - 5); }
            else { g.moveTo(ex - 13, by); g.quadraticCurveTo(ex, by - 6, ex + 13, by); }
            g.stroke();
        }
        // 口
        g.beginPath();
        if (face === 'smile' || face === 'smile_weak') g.arc(cx, 186, face === 'smile' ? 16 : 10, Math.PI * 0.15, Math.PI * 0.85);
        else if (face === 'surprised' || face === 'fear') g.ellipse(cx, 192, 8, 10, 0, 0, Math.PI * 2);
        else if (face === 'sad' || face === 'pain' || face === 'worry') { g.moveTo(cx - 12, 196); g.quadraticCurveTo(cx, 188, cx + 12, 196); }
        else if (face === 'angry') { g.moveTo(cx - 14, 192); g.lineTo(cx + 14, 192); }
        else { g.moveTo(cx - 10, 190); g.quadraticCurveTo(cx, 194, cx + 10, 190); }
        g.stroke();
        if (face === 'pain' || face === 'fear') { g.fillStyle = 'rgba(160, 210, 255, 0.85)'; g.beginPath(); g.ellipse(cx + 62, 120, 6, 10, 0, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = 'rgba(255, 120, 120, 0.3)'; g.beginPath(); g.ellipse(cx - 42, 182, 12, 6, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(cx + 42, 182, 12, 6, 0, 0, Math.PI * 2); g.fill();
        // 「仮」のしるし
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(244, 306, 50, 26);
        g.fillStyle = '#fff'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('仮', 269, 320);
        v = c;
        this.cache.set(key, v);
        return v;
    },
    
    heroLook(gender) {
        return gender === 'female'
            ? { skin: '#f4d6bc', hair: '#3a2a22', hairStyle: 'long', cloth: '#7a5a8a', eye: '#d89a3a' }
            : { skin: '#f0cfb0', hair: '#3a2a22', hairStyle: 'short', cloth: '#8a6a4a', eye: '#d89a3a' };
    },
    
    // ===== 一枚絵（仮）：1280×720 =====
    cg(id) {
        const key = `cg|${id}`;
        let v = this.cache.get(key);
        if (v) return v;
        const [c, g] = this.canvas(1280, 720);
        g.imageSmoothingEnabled = true;
        const fn = this.cgs[id] || this.cgs.generic;
        fn.call(this, g, 1280, 720, id);
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(1180, 676, 88, 30);
        g.fillStyle = '#fff'; g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('仮の絵', 1224, 692);
        this.cache.set(key, c);
        return c;
    },
    
    sky(g, W, H, top, bottom, stars = 160, seed = 1) {
        const gr = g.createLinearGradient(0, 0, 0, H);
        gr.addColorStop(0, top); gr.addColorStop(1, bottom);
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
        const rnd = storyRandom(seed);
        for (let i = 0; i < stars; i++) {
            const a = 0.3 + rnd() * 0.7;
            g.fillStyle = `rgba(255, 255, 255, ${a})`;
            const s = rnd() < 0.1 ? 3 : 2;
            g.fillRect(rnd() * W, rnd() * H * 0.7, s, s);
        }
    },
    
    // ツインムーン：大きな三日月と、その右上に小さな満月
    twinMoons(g, x, y, r) {
        g.save();
        const glow = g.createRadialGradient(x, y, r * 0.5, x, y, r * 2.4);
        glow.addColorStop(0, 'rgba(255, 245, 210, 0.35)'); glow.addColorStop(1, 'rgba(255, 245, 210, 0)');
        g.fillStyle = glow; g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
        // 三日月（丸から丸をくりぬく）
        const [mc, mg] = this.canvas(r * 2.4, r * 2.4);
        mg.fillStyle = '#fff4cf'; mg.beginPath(); mg.arc(r * 1.2, r * 1.2, r, 0, Math.PI * 2); mg.fill();
        mg.globalCompositeOperation = 'destination-out';
        mg.beginPath(); mg.arc(r * 1.2 + r * 0.45, r * 1.2 - r * 0.3, r * 0.9, 0, Math.PI * 2); mg.fill();
        g.drawImage(mc, x - r * 1.2, y - r * 1.2);
        // 小さな満月（右上）
        const sx = x + r * 1.35, sy = y - r * 1.15, sr = r * 0.36;
        const g2 = g.createRadialGradient(sx, sy, sr * 0.3, sx, sy, sr * 2.4);
        g2.addColorStop(0, 'rgba(200, 225, 255, 0.5)'); g2.addColorStop(1, 'rgba(200, 225, 255, 0)');
        g.fillStyle = g2; g.fillRect(sx - sr * 3, sy - sr * 3, sr * 6, sr * 6);
        g.fillStyle = '#e8f0ff'; g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(160, 180, 220, 0.5)'; g.beginPath(); g.arc(sx - sr * 0.3, sy + sr * 0.1, sr * 0.22, 0, Math.PI * 2); g.fill();
        g.restore();
    },
    
    forestLine(g, W, H, y, col, seed, big = 1) {
        const rnd = storyRandom(seed);
        g.fillStyle = col;
        g.beginPath(); g.moveTo(0, H);
        for (let x = -40; x < W + 80; x += 30 + rnd() * 40) {
            const h = (60 + rnd() * 120) * big;
            g.lineTo(x, y - h * 0.3); g.lineTo(x + 20, y - h); g.lineTo(x + 40, y - h * 0.3);
        }
        g.lineTo(W, H); g.closePath(); g.fill();
    },
    
    silhouette(g, x, y, s, col, opts = {}) {
        g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = col;
        g.beginPath(); g.arc(0, -150, 22, 0, Math.PI * 2); g.fill();
        if (opts.longHair) { g.beginPath(); g.ellipse(0, -128, 26, 44, 0, 0, Math.PI * 2); g.fill(); }
        g.beginPath(); g.moveTo(-30, -122); g.lineTo(30, -122); g.lineTo(38, -40); g.lineTo(-38, -40); g.closePath(); g.fill();
        if (opts.dress) { g.beginPath(); g.moveTo(-36, -60); g.lineTo(36, -60); g.lineTo(50, 0); g.lineTo(-50, 0); g.closePath(); g.fill(); }
        else { g.fillRect(-26, -44, 20, 44); g.fillRect(6, -44, 20, 44); }
        if (opts.spear) { g.fillRect(36, -230, 5, 230); g.beginPath(); g.moveTo(32, -230); g.lineTo(38.5, -256); g.lineTo(45, -230); g.closePath(); g.fill(); }
        if (opts.sword) { g.save(); g.translate(30, -70); g.rotate(-0.6); g.fillRect(-3, -90, 6, 90); g.restore(); }
        if (opts.torch) { g.fillRect(30, -200, 6, 90); g.fillStyle = '#ffb040'; g.beginPath(); g.ellipse(33, -210, 12, 20, 0, 0, Math.PI * 2); g.fill(); }
        if (opts.basket) { g.fillStyle = col; g.fillRect(-56, -86, 30, 22); }
        g.restore();
    },
    
    cgs: {
        twin_moons(g, W, H) {
            StoryArt.sky(g, W, H, '#0a0e2e', '#2a2a5a', 220, 3);
            StoryArt.twinMoons(g, W * 0.5, H * 0.34, 92);
            StoryArt.forestLine(g, W, H, H * 0.86, '#141a34', 5, 1.2);
            StoryArt.forestLine(g, W, H, H * 0.96, '#0a0e1e', 6, 1);
        },
        war(g, W, H) {
            StoryArt.sky(g, W, H, '#3a0e0e', '#d8582a', 20, 9);
            // 燃える町
            const rnd = storyRandom(12);
            for (let i = 0; i < 18; i++) {
                const x = rnd() * W, w = 50 + rnd() * 90, h = 80 + rnd() * 160;
                g.fillStyle = '#2a0e0a'; g.fillRect(x, H * 0.62 - h, w, h + 40);
                g.beginPath(); g.moveTo(x - 6, H * 0.62 - h); g.lineTo(x + w / 2, H * 0.62 - h - 40); g.lineTo(x + w + 6, H * 0.62 - h); g.fill();
            }
            for (let i = 0; i < 30; i++) {
                const x = rnd() * W, y = H * 0.5 + rnd() * H * 0.15;
                const gr = g.createRadialGradient(x, y, 4, x, y, 60 + rnd() * 50);
                gr.addColorStop(0, 'rgba(255, 200, 90, 0.7)'); gr.addColorStop(1, 'rgba(255, 90, 30, 0)');
                g.fillStyle = gr; g.fillRect(x - 120, y - 120, 240, 240);
            }
            // 空の魔法陣（星の民の力）
            g.strokeStyle = 'rgba(160, 210, 255, 0.6)'; g.lineWidth = 3;
            for (const [x, y, r] of [[W * 0.78, H * 0.22, 70], [W * 0.86, H * 0.32, 40]]) {
                for (const k of [1, 0.75]) { g.beginPath(); g.arc(x, y, r * k, 0, Math.PI * 2); g.stroke(); }
            }
            // 兵の影
            for (let i = 0; i < 9; i++) StoryArt.silhouette(g, 80 + i * 120 + (i % 2) * 30, H - 10, 1.1 + (i % 3) * 0.1, '#140606', { spear: i % 2 === 0 });
            g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, W, H);
        },
        life_together(g, W, H) {
            StoryArt.sky(g, W, H, '#0e1438', '#3a3a6a', 180, 21);
            StoryArt.twinMoons(g, W * 0.76, H * 0.22, 56);
            StoryArt.forestLine(g, W, H, H * 0.78, '#16203a', 22, 1.2);
            // 小さな小屋
            const x = W * 0.42, y = H * 0.8;
            g.fillStyle = '#2a2030'; g.fillRect(x - 110, y - 120, 220, 120);
            g.beginPath(); g.moveTo(x - 140, y - 120); g.lineTo(x, y - 210); g.lineTo(x + 140, y - 120); g.closePath(); g.fill();
            g.fillStyle = '#ffd890'; g.fillRect(x - 70, y - 86, 44, 40); g.fillRect(x + 30, y - 86, 44, 40);
            const gr = g.createRadialGradient(x, y - 60, 10, x, y - 60, 260);
            gr.addColorStop(0, 'rgba(255, 210, 140, 0.35)'); gr.addColorStop(1, 'rgba(255, 210, 140, 0)');
            g.fillStyle = gr; g.fillRect(0, 0, W, H);
            StoryArt.forestLine(g, W, H, H * 0.98, '#0a0e1e', 23, 0.8);
        },
        baby_born(g, W, H) {
            g.fillStyle = '#1a1020'; g.fillRect(0, 0, W, H);
            const gr = g.createRadialGradient(W / 2, H * 0.55, 20, W / 2, H * 0.55, 520);
            gr.addColorStop(0, 'rgba(255, 220, 160, 0.85)'); gr.addColorStop(1, 'rgba(60, 30, 40, 0)');
            g.fillStyle = gr; g.fillRect(0, 0, W, H);
            StoryArt.silhouette(g, W * 0.4, H, 2.2, '#3a2632', { longHair: true, dress: true });
            StoryArt.silhouette(g, W * 0.62, H, 2.3, '#2a1c26', { sword: false });
            g.fillStyle = '#f4ecff'; g.beginPath(); g.ellipse(W * 0.5, H * 0.66, 70, 40, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#f6d8c4'; g.beginPath(); g.arc(W * 0.47, H * 0.64, 22, 0, Math.PI * 2); g.fill();
            // 小さな光（星の粒）
            const rnd = storyRandom(31);
            for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255, 245, 210, ${0.3 + rnd() * 0.6})`; g.fillRect(W * 0.5 + (rnd() - 0.5) * 500, H * 0.6 + (rnd() - 0.5) * 300, 3, 3); }
        },
        pursuers(g, W, H) {
            StoryArt.sky(g, W, H, '#080a1a', '#1a1a34', 80, 41);
            StoryArt.forestLine(g, W, H, H * 0.7, '#10142a', 42, 1.4);
            const rnd = storyRandom(43);
            for (let i = 0; i < 7; i++) {
                const x = 120 + i * 160 + rnd() * 60, y = H * 0.72 + rnd() * 60;
                const gr = g.createRadialGradient(x, y - 120, 4, x, y - 120, 120);
                gr.addColorStop(0, 'rgba(255, 170, 70, 0.8)'); gr.addColorStop(1, 'rgba(255, 120, 40, 0)');
                g.fillStyle = gr; g.fillRect(x - 140, y - 260, 280, 280);
                StoryArt.silhouette(g, x, y + 40, 0.9, '#06060e', { torch: true });
            }
            StoryArt.forestLine(g, W, H, H * 1.02, '#04050c', 44, 1);
        },
        hide_baby(g, W, H) {
            StoryArt.sky(g, W, H, '#0a1030', '#1e2a50', 140, 51);
            StoryArt.twinMoons(g, W * 0.24, H * 0.2, 50);
            // 大樹の根元
            g.fillStyle = '#1a1a30';
            g.beginPath(); g.moveTo(W * 0.5 - 200, H); g.quadraticCurveTo(W * 0.5 - 120, H * 0.4, W * 0.5 - 90, 0); g.lineTo(W * 0.5 + 90, 0); g.quadraticCurveTo(W * 0.5 + 120, H * 0.4, W * 0.5 + 220, H); g.closePath(); g.fill();
            // 青い花の光
            const rnd = storyRandom(52);
            for (let i = 0; i < 60; i++) {
                const x = W * 0.5 + (rnd() - 0.5) * 700, y = H * 0.78 + rnd() * H * 0.2;
                const gr = g.createRadialGradient(x, y, 1, x, y, 26);
                gr.addColorStop(0, 'rgba(180, 230, 255, 0.9)'); gr.addColorStop(1, 'rgba(120, 180, 255, 0)');
                g.fillStyle = gr; g.fillRect(x - 26, y - 26, 52, 52);
            }
            g.fillStyle = '#f4ecff'; g.beginPath(); g.ellipse(W * 0.5, H * 0.84, 60, 30, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#f6d8c4'; g.beginPath(); g.arc(W * 0.47, H * 0.83, 16, 0, Math.PI * 2); g.fill();
        },
        emma_finds(g, W, H) {
            StoryArt.sky(g, W, H, '#f0b890', '#fff0d0', 0, 61);
            StoryArt.forestLine(g, W, H, H * 0.62, '#7a8a8a', 62, 1.3);
            StoryArt.forestLine(g, W, H, H * 0.8, '#4a5a5a', 63, 1.1);
            const gr = g.createLinearGradient(0, 0, W, H);
            gr.addColorStop(0, 'rgba(255, 240, 200, 0.5)'); gr.addColorStop(1, 'rgba(255, 240, 200, 0)');
            g.fillStyle = gr; g.fillRect(0, 0, W, H);
            StoryArt.silhouette(g, W * 0.6, H * 0.98, 2.0, '#3a3236', { dress: true, basket: true });
            g.fillStyle = '#f4ecff'; g.beginPath(); g.ellipse(W * 0.44, H * 0.9, 56, 28, 0, 0, Math.PI * 2); g.fill();
        },
        emma_last(g, W, H) {
            g.fillStyle = '#120a0e'; g.fillRect(0, 0, W, H);
            const gr = g.createLinearGradient(W * 0.75, 0, W * 0.3, H);
            gr.addColorStop(0, 'rgba(255, 160, 110, 0.55)'); gr.addColorStop(1, 'rgba(255, 160, 110, 0)');
            g.fillStyle = gr; g.beginPath(); g.moveTo(W * 0.7, 0); g.lineTo(W * 0.9, 0); g.lineTo(W * 0.55, H); g.lineTo(W * 0.25, H); g.closePath(); g.fill();
            g.fillStyle = '#2a1c22';
            g.beginPath(); g.ellipse(W * 0.5, H * 0.82, 300, 60, 0, 0, Math.PI * 2); g.fill();
            StoryArt.silhouette(g, W * 0.42, H * 0.95, 1.9, '#1e1418', {});
        },
        generic(g, W, H, id) {
            StoryArt.sky(g, W, H, '#10142e', '#2a2a50', 120, 77);
            g.fillStyle = '#fff'; g.font = '28px sans-serif'; g.textAlign = 'center'; g.fillText(id, W / 2, H / 2);
        }
    }
};

// ---------- マップ ----------
class StoryMap extends ArenaMap {
    // def：maps.json の1つ / id：マップの id / state：見た目の状態
    constructor(def, id, state) {
        const TS = 32, W = def.size[0], H = def.size[1];
        super({
            id, name: def.name, safeZone: !!def.safe,
            width: Math.ceil(W / TS), height: Math.ceil(H / TS), tileSize: TS,
            layers: {
                ground: {}, groundDecoration: [], structures: [], objects: [], abovePlayer: [],
                collision: { rects: [], shotRects: [] },
                spawnPoints: { player: { x: W / 2, y: H / 2 }, enemies: {} }
            }
        });
        this.def = def;
        this.id = id;
        this.state = state || def.state || 'day';
        this.W = W; this.H = H;
        this.mapData = { safeZone: !!def.safe, id };
        const ok = (o) => !o.states || o.states.includes(this.state);
        this.terrain = (def.terrain || []).filter(t => t.t === 'decal' || ok(t));
        this.bridges = def.bridges || [];
        this.exits = def.exits || [];
        this.room = def.room || null;
        // 置き物（決まった物 + 散らした物）
        this.props = (def.props || []).filter(ok).map((p, i) => ({ ...p, seed: p.seed || i + 1 }));
        this.storyCond = null;   // StoryScene が入れる（when の確かめ）
        this.scatter();
        // 柵 → 短い区切り
        this.fencePieces = [];
        this.lines = [];   // 当たりの折れ線 { pts, r, water }
        for (const f of (def.fences || [])) {
            if (!ok(f)) continue;
            this.lines.push({ pts: f.pts, r: 8 });
            for (let i = 0; i < f.pts.length - 1; i++) this.addFence(f.pts[i], f.pts[i + 1], !!f.low);
        }
        for (const t of this.terrain) if (t.t === 'water') this.lines.push({ pts: t.pts, r: t.w / 2 + 4, water: true });
        // 置き物の当たり
        const rects = [];
        for (const p of this.props) {
            const c = StoryArt.col(p);
            if (c) rects.push({ x: p.x + c[0], y: p.y + c[1], w: c[2], h: c[3] });
        }
        for (const t of this.terrain) if (t.t === 'field') rects.push({ x: t.x - 6, y: t.y - 6, w: t.w + 12, h: t.h + 12 });
        this.solidRects = rects;
        this.shotRects = [];
        this.dynamic = [];       // 人の足元（StoryScene が毎フレーム入れる）
        this.bg = null;
        this.bgVersion = -1;
        this.time = 0;
    }
    
    // 木・茂みを決まった乱数で散らす（道・川・家などの上には置かない）
    scatter() {
        const def = this.def;
        const placed = this.props.map(p => ({ x: p.x, y: p.y, r: p.k === 'house' ? (p.w || 240) * 0.55 : p.k === 'great_tree' ? 220 : 50 }));
        const segDist = (x, y, a, b) => {
            const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L));
            return Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t));
        };
        const near = (x, y, pad) => {
            for (const t of this.terrain) {
                if (t.t === 'path' || t.t === 'water') {
                    for (let i = 0; i < t.pts.length - 1; i++) if (segDist(x, y, t.pts[i], t.pts[i + 1]) < t.w / 2 + pad) return true;
                } else if (t.t === 'plaza' || t.t === 'clearing') {
                    if (((x - t.x) / (t.rx + pad)) ** 2 + ((y - t.y) / (t.ry + pad)) ** 2 < 1) return true;
                } else if (t.t === 'field') {
                    if (x > t.x - pad && x < t.x + t.w + pad && y > t.y - pad && y < t.y + t.h + pad) return true;
                } else if (t.t === 'magic_circle') {
                    if (Math.hypot(x - t.x, y - t.y) < t.r + pad) return true;
                }
            }
            for (const f of (def.fences || [])) for (let i = 0; i < f.pts.length - 1; i++) if (segDist(x, y, f.pts[i], f.pts[i + 1]) < pad * 0.6) return true;
            for (const e of (def.exits || [])) { const r = e.rect; if (x > r[0] - 90 && x < r[0] + r[2] + 90 && y > r[1] - 90 && y < r[1] + r[3] + 90) return true; }
            for (const s of Object.values(def.spawns || {})) if (Math.hypot(x - s[0], y - s[1]) < 90) return true;
            for (const o of (def.objects || [])) if (Math.hypot(x - o.x, y - o.y) < 70) return true;
            for (const n of (def.npcs || [])) if (Math.hypot(x - n.x, y - n.y) < 80) return true;
            for (const d of (def.doors || [])) if (Math.hypot(x - d.x, y - d.y) < 70) return true;
            return false;
        };
        let seedN = 1000;
        for (const sc of (def.scatter || [])) {
            const rnd = storyRandom(sc.seed || 1);
            const [ax, ay, aw, ah] = sc.area;
            let made = 0;
            for (let tries = 0; made < sc.n && tries < sc.n * 30; tries++) {
                const x = ax + rnd() * aw, y = ay + rnd() * ah;
                const s = sc.s ? sc.s[0] + rnd() * (sc.s[1] - sc.s[0]) : 1;
                const min = sc.min || 80;
                if (near(x, y, sc.k === 'tree' ? 40 * s : 24 * s)) continue;
                if (placed.some(p => Math.hypot(p.x - x, p.y - y) < Math.max(min, p.r))) continue;
                placed.push({ x, y, r: min * 0.6 });
                this.props.push({ k: sc.k, x: Math.round(x), y: Math.round(y), s: Math.round(s * 100) / 100, variant: sc.variant, seed: seedN++ });
                made++;
            }
        }
    }
    
    addFence(a, b, low) {
        const horizontal = Math.abs(b[1] - a[1]) < Math.abs(b[0] - a[0]);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.max(1, Math.round(len / 128));
        for (let i = 0; i < n; i++) {
            const x0 = a[0] + (b[0] - a[0]) * i / n, y0 = a[1] + (b[1] - a[1]) * i / n;
            const x1 = a[0] + (b[0] - a[0]) * (i + 1) / n, y1 = a[1] + (b[1] - a[1]) * (i + 1) / n;
            if (horizontal) this.fencePieces.push({ x: Math.min(x0, x1), y: (y0 + y1) / 2, len: Math.abs(x1 - x0), low, horizontal: true });
            else this.fencePieces.push({ x: (x0 + x1) / 2, y: Math.max(y0, y1), len: Math.abs(y1 - y0), low, horizontal: false });
        }
    }
    
    getPlayerSpawn() { return new Vector2(this.W / 2, this.H / 2); }
    spawn(name) {
        const s = (this.def.spawns || {})[name];
        return s ? { pos: new Vector2(s[0], s[1]), dir: s[2] || 'down' } : null;
    }
    
    // ---------- 当たり判定 ----------
    isBoxBlocked(cx, cy, hw, hh) {
        const x0 = cx - hw, x1 = cx + hw, y0 = cy - hh, y1 = cy + hh;
        if (x0 < 0 || y0 < 0 || x1 >= this.W || y1 >= this.H) return true;
        if (this.room) {
            const R = this.room;
            const inRoom = x0 >= R.x && x1 <= R.x + R.w && y0 >= R.y && y1 <= R.y + R.h;
            if (!inRoom) {
                // 戸口（出口の四角の上）だけは、部屋の外に出られる
                const inDoor = this.exits.some(e => { const r = e.rect; return x0 >= r[0] && x1 <= r[0] + r[2] && y1 <= r[1] + r[3] && y0 >= R.y; });
                if (!inDoor) return true;
            }
        }
        for (const r of this.solidRects) if (x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h) return true;
        for (const r of this.dynamic) if (x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h) return true;
        const onBridge = this.bridges.some(b => cx > b.x - 4 && cx < b.x + b.w + 4 && cy > b.y + 4 && cy < b.y + b.h - 4);
        for (const L of this.lines) {
            if (L.water && onBridge) continue;
            for (let i = 0; i < L.pts.length - 1; i++) {
                if (StoryMap.segHitsBox(L.pts[i], L.pts[i + 1], x0 - L.r, y0 - L.r, x1 + L.r, y1 + L.r)) return true;
            }
        }
        return false;
    }
    
    // 線分 a-b が四角に重なるか（Liang–Barsky）
    static segHitsBox(a, b, x0, y0, x1, y1) {
        let t0 = 0, t1 = 1;
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const clip = (p, q) => {
            if (p === 0) return q >= 0;
            const r = q / p;
            if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
            else { if (r < t0) return false; if (r < t1) t1 = r; }
            return true;
        };
        return clip(-dx, a[0] - x0) && clip(dx, x1 - a[0]) && clip(-dy, a[1] - y0) && clip(dy, y1 - a[1]) && t0 <= t1;
    }
    
    isShotBlocked(pos) { return pos.x < 0 || pos.y < 0 || pos.x >= this.W || pos.y >= this.H; }
    update(dt) { this.time += dt; }
    buildBackground() {}
    
    // ---------- 描く ----------
    groundImage() { return StoryAssets.get(`maps.${this.id}.${this.state}`) || null; }
    
    makeBackground() {
        const [c, g] = StoryArt.canvas(this.W, this.H);
        try { StoryArt.drawGround(g, this); } catch (e) { console.warn('マップの地面を描けませんでした:', e); }
        return c;
    }
    
    draw(ctx, cam) {
        const cx = Math.round(cam.x), cy = Math.round(cam.y);
        const vw = ctx.canvas.width, vh = ctx.canvas.height;
        const img = this.groundImage();
        if (img) {
            const kx = img.width / this.W, ky = img.height / this.H;
            ctx.drawImage(img, cx * kx, cy * ky, vw * kx, vh * ky, 0, 0, vw, vh);
            return;
        }
        if (!this.bg) this.bg = this.makeBackground();
        const sx = Math.max(0, cx), sy = Math.max(0, cy);
        const sw = Math.min(vw, this.W - sx), sh = Math.min(vh, this.H - sy);
        if (sw > 0 && sh > 0) ctx.drawImage(this.bg, sx, sy, sw, sh, sx - cx, sy - cy, sw, sh);
    }
    
    // 置き物・柵：キャラと一緒に足元の奥から描く。主人公が大きな物の後ろに入ったら、うすくする
    getDepthDrawables(player) {
        const out = [];
        for (const p of this.props) {
            if (p.when && this.storyCond && !this.storyCond(p.when)) continue;
            out.push({ sortY: p.y, draw: (ctx, cam) => this.drawProp(ctx, cam, p, player) });
        }
        for (const f of this.fencePieces) {
            out.push({ sortY: f.y, draw: (ctx, cam) => {
                const sp = StoryArt.fenceSprite(f.len, f.low, f.horizontal);
                ctx.drawImage(sp.c, Math.round(f.x - sp.ax - cam.x), Math.round(f.y - sp.ay - cam.y));
            } });
        }
        return out;
    }
    
    drawProp(ctx, cam, p, player) {
        // 正式な絵（props.<種類>.<variant> / props.<種類>）があれば、仮の絵と同じ四角に伸ばして描く
        const img = (p.variant && StoryAssets.get(`props.${p.k}.${p.variant}`)) || StoryAssets.get(`props.${p.k}`);
        const sp = StoryArt.prop(p, this.state);
        const w = sp.c.width, h = sp.c.height;
        const left = p.x - sp.ax, top = p.y - sp.ay;
        const src = img || sp.c;
        const x = Math.round(left - cam.x), y = Math.round(top - cam.y);
        if (x > ctx.canvas.width || y > ctx.canvas.height || x + w < 0 || y + h < 0) return;
        let alpha = 1;
        if (player && StoryArt.tall(p.k)) {
            const pp = player.position, feet = pp.y + player.drawSize * 0.36;
            if (feet < p.y - 4 && pp.x > left - 10 && pp.x < left + w + 10 && pp.y + player.drawSize * 0.3 > top && pp.y - player.drawSize * 0.5 < p.y) alpha = 0.5;
        }
        if (alpha < 1) { ctx.save(); ctx.globalAlpha = alpha; }
        if (p.flip && img) { ctx.save(); ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(src, 0, 0, w, h); ctx.restore(); }
        else ctx.drawImage(src, x, y, w, h);
        if (alpha < 1) ctx.restore();
    }
    
    drawAbove() {}
    
    drawCollisionDebug(ctx, cam) {
        ctx.save();
        ctx.fillStyle = 'rgba(255, 40, 0, 0.35)';
        for (const r of this.solidRects) ctx.fillRect(r.x - cam.x, r.y - cam.y, r.w, r.h);
        ctx.strokeStyle = 'rgba(0, 200, 255, 0.6)';
        for (const L of this.lines) { ctx.lineWidth = L.r * 2; ctx.beginPath(); L.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x - cam.x, y - cam.y) : ctx.moveTo(x - cam.x, y - cam.y))); ctx.stroke(); }
        ctx.strokeStyle = 'rgba(255, 255, 0, 0.9)'; ctx.lineWidth = 2;
        for (const e of this.exits) ctx.strokeRect(e.rect[0] - cam.x, e.rect[1] - cam.y, e.rect[2], e.rect[3]);
        ctx.restore();
    }
}

// ---------- 登場人物（話す人・イベントで動く人） ----------
class StoryActor {
    constructor(id, charId, x, y, dir = 'down') {
        this.id = id;
        this.charId = charId;
        this.position = new Vector2(x, y);
        this.dir = dir;
        this.pose = 'stand';
        this.sword = true;
        this.frame = 1;
        this.animT = 0;
        this.moving = false;
        this.target = null;
        this.speed = 80;
        this.emote = null;     // { icon, t }
        this.wander = null;    // { home, r, t }
        this.drawSize = 90;
        this.hidden = false;
    }
    
    get def() { return (window.StoryData && StoryData.char(this.charId)) || {}; }
    
    moveTo(x, y, speed) {
        this.target = new Vector2(x, y);
        if (speed) this.speed = speed;
    }
    
    // map：当たり判定（歩き回る時だけ使う）
    update(dt, map) {
        if (this.emote) { this.emote.t += dt; if (this.emote.t > 1.6) this.emote = null; }
        this.moving = false;
        if (!this.target && this.wander && !this.busy) {
            const W = this.wander;
            W.t -= dt;
            if (W.t <= 0) {
                W.t = 2 + Math.random() * 3;
                const a = Math.random() * Math.PI * 2, d = Math.random() * W.r;
                this.target = new Vector2(W.home.x + Math.cos(a) * d, W.home.y + Math.sin(a) * d * 0.6);
                this.speed = 55;
                this.wandering = true;
            }
        }
        if (this.target) {
            const d = this.target.sub(this.position);
            const len = d.length();
            const step = this.speed * dt;
            if (len <= step || len < 1) {
                this.position = this.target.clone();
                this.target = null;
                this.wandering = false;
            } else {
                const v = d.mult(step / len);
                // 歩き回る時は、壁・置き物の前で止まる
                if (this.wandering && map && map.isBoxBlocked(this.position.x + v.x, this.position.y + v.y + 32, 12, 7)) { this.target = null; this.wandering = false; }
                else {
                    this.position = this.position.add(v);
                    this.moving = true;
                    if (Math.abs(d.x) > Math.abs(d.y)) this.dir = d.x < 0 ? 'left' : 'right';
                    else this.dir = d.y < 0 ? 'up' : 'down';
                }
            }
        }
        if (this.moving) {
            this.animT += dt;
            if (this.animT > 0.18) { this.animT = 0; this.frame = (this.frame + 1) % 3; }
        } else this.frame = 1;
    }
    
    // 足元（当たり判定・調べる距離）
    get feet() { return new Vector2(this.position.x, this.position.y + 32); }
    footRect() { return { x: this.position.x - 16, y: this.position.y + 24, w: 32, h: 16 }; }
    
    draw(ctx, cam) {
        if (this.hidden) return;
        const sx = Math.round(this.position.x - cam.x), sy = Math.round(this.position.y - cam.y);
        if (sx < -120 || sy < -160 || sx > ctx.canvas.width + 120 || sy > ctx.canvas.height + 160) return;
        const def = this.def;
        // 正式な絵：actors/<id>/<向き>_<1〜3>.png（ポーズは actors/<id>/<ポーズ>.png）
        const key = this.pose !== 'stand' ? `actor.${this.charId}.${this.pose}` : `actor.${this.charId}.${this.dir}_${this.frame + 1}`;
        const img = StoryAssets.get(key);
        if (img) {
            const S = this.drawSize * (def.small ? 0.8 : 1);
            ctx.drawImage(img, sx - S / 2, sy - S / 2 + (this.pose === 'lying' ? 20 : 0), S, S);
        } else {
            const sp = StoryArt.actor(this.charId, def.look, this.dir, this.frame, this.pose, { sword: this.sword, small: def.small });
            // 足元（position + 36）が絵の足元に来るように
            const footY = sy + this.drawSize * 0.36 + 4;
            ctx.drawImage(sp.c, sx - sp.ax, footY - sp.ay - (this.pose === 'lying' ? -4 : 0));
        }
        if (this.def.look && this.def.look.torch) {
            // 松明の光
            const g = ctx.createRadialGradient(sx + 20, sy - 24, 2, sx + 20, sy - 24, 70);
            g.addColorStop(0, 'rgba(255, 170, 70, 0.35)'); g.addColorStop(1, 'rgba(255, 120, 40, 0)');
            ctx.fillStyle = g; ctx.fillRect(sx - 50, sy - 94, 140, 140);
        }
    }
}

window.StoryArt = StoryArt;
window.StoryMap = StoryMap;
window.StoryActor = StoryActor;
window.storyRandom = storyRandom;
