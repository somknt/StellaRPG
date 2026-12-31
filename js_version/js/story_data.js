// メインストーリーのデータ（js_version/data/story/*.json）と絵（js_version/assets/story/）
//
// StoryData：JSON を読む（メインストーリーを開いた時に1回だけ。バトルモードの起動は遅くならない）
//   chapters・characters・quests・dialogues・events・maps・items・enemies・assets
// StoryAssets：絵を読む。assets.json にあるファイルを試しに読み、あった物だけ使う（ない物は仮の絵。エラーで止まらない）
// StoryCond：出る条件（when）を確かめる
//   { flag: 'a' | ['a','b'] }（全部ある）/ { notFlag: 'a' | [...] }（どれもない）/ { quest: { id: '状態' | ['状態', ...] } }
//   { questNot: { id: '状態' } } / { item: { id: 数 } }（その数以上持っている）/ { map: 'id' } / { any: [条件, ...] }（どれか）

const StoryData = {
    FILES: ['chapters', 'characters', 'quests', 'dialogues', 'events', 'maps', 'items', 'enemies', 'assets', 'levels'],
    loaded: false,
    _promise: null,
    error: null,
    
    load() {
        if (this._promise) return this._promise;
        this._promise = Promise.all(this.FILES.map(f =>
            fetch(`data/story/${f}.json?v=${(window.Updater && Updater.mine) || ''}`, { cache: 'no-cache' })
                .then(r => { if (!r.ok) throw new Error(`${f}.json：${r.status}`); return r.json(); })
                .then(j => [f, j])
        )).then((list) => {
            for (const [f, j] of list) this[f] = j;
            this.loaded = true;
            this.error = null;
            return this;
        }).catch((e) => {
            console.warn('メインストーリーのデータを読めませんでした:', e);
            this.error = e;
            this._promise = null;   // 次に開いた時にもう一度読む
            throw e;
        });
        return this._promise;
    },
    
    chapter(id) { return (this.chapters && this.chapters.chapters || []).find(c => c.id === id) || null; },
    char(id) { return (this.characters && this.characters.characters || {})[id] || null; },
    quest(id) { return (this.quests && this.quests.quests || {})[id] || null; },
    item(id) { return (this.items && this.items.items || {})[id] || null; },
    enemy(id) { return (this.enemies && this.enemies.enemies || {})[id] || null; },
    map(id) { return (this.maps && this.maps.maps || {})[id] || null; },
    region(id) { return (this.maps && this.maps.regions || []).find(r => r.id === id) || null; },
    // 会話・イベントの命令の並び（会話 → イベントの順に探す）
    script(id) {
        const d = this.dialogues && this.dialogues.dialogues && this.dialogues.dialogues[id];
        if (d) return d;
        const e = this.events && this.events.events && this.events.events[id];
        return e || null;
    },
    hint(id) { return (this.events && this.events.hints || {})[id] || null; },
    // ストーリーで、Lv から次のレベルまでに要る経験値（levels.json の toNext。表より上は最後の数）
    expToNext(lv) {
        const t = (this.levels && this.levels.toNext) || [];
        if (!t.length) return 30 * lv + 10 * lv * (lv - 1);
        return t[Math.min(t.length, Math.max(1, lv)) - 1];
    }
};

const StoryAssets = {
    images: new Map(),   // キー → Image（読めた物だけ）
    tried: new Set(),
    queue: [],
    active: 0,
    MAX_PARALLEL: 6,
    started: false,
    version: 0,          // 新しく絵が読めるたびに増える（仮の絵のキャッシュを作り直すため）
    
    get(key) { return this.images.get(key) || null; },
    
    // assets.json の全部を試す（はじめて遊ぶ時に1回だけ。待たない）
    start() {
        if (this.started || !StoryData.assets) return;
        this.started = true;
        const A = StoryData.assets, base = A.base || 'assets/story/';
        for (const group of ['cg', 'maps', 'props', 'icons']) {
            for (const [k, p] of Object.entries(A[group] || {})) this.request(`${group}.${k}`, base + p);
        }
        // 立ち絵：_normal があったら、ほかの表情も読む
        const P = A.portraits;
        if (P) for (const c of P.chars) {
            this.request(`portrait.${c}.normal`, `${base}${P.dir}${c}_normal.png`, () => {
                for (const f of P.faces) if (f !== 'normal') this.request(`portrait.${c}.${f}`, `${base}${P.dir}${c}_${f}.png`);
            });
        }
        // キャラの絵：down_2 があったら、ほかの向き・コマ・ポーズも読む
        const C = A.actors;
        if (C) for (const c of C.chars) {
            this.request(`actor.${c}.down_2`, `${base}${C.dir}${c}/down_2.png`, () => {
                for (const d of C.dirs) for (let f = 1; f <= C.frames; f++) this.request(`actor.${c}.${d}_${f}`, `${base}${C.dir}${c}/${d}_${f}.png`);
                for (const p of (C.poses || [])) this.request(`actor.${c}.${p}`, `${base}${C.dir}${c}/${p}.png`);
            });
        }
    },
    
    request(key, path, onOk) {
        if (this.tried.has(key)) return;
        this.tried.add(key);
        this.queue.push({ key, path, onOk });
        this.pump();
    },
    
    pump() {
        while (this.active < this.MAX_PARALLEL && this.queue.length) {
            const { key, path, onOk } = this.queue.shift();
            this.active++;
            const img = new Image();
            const done = (ok) => {
                this.active--;
                if (ok && img.naturalWidth > 0) {
                    this.images.set(key, img);
                    this.version++;
                    if (onOk) onOk();
                }
                this.pump();
            };
            img.onload = () => done(true);
            img.onerror = () => done(false);
            img.src = path;
        }
    }
};

const StoryCond = {
    list(v) { return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]; },
    // state：StoryScene の進行（flags・quests・items）
    test(when, state, ctx = {}) {
        if (!when) return true;
        if (Array.isArray(when)) return when.every(w => this.test(w, state, ctx));
        const F = state.flags || {};
        for (const f of this.list(when.flag)) if (!F[f]) return false;
        for (const f of this.list(when.notFlag)) if (F[f]) return false;
        if (when.quest) {
            for (const [id, s] of Object.entries(when.quest)) {
                const cur = StoryQuests.stateOf(state, id);
                if (!this.list(s).includes(cur)) return false;
            }
        }
        if (when.questNot) {
            for (const [id, s] of Object.entries(when.questNot)) {
                if (this.list(s).includes(StoryQuests.stateOf(state, id))) return false;
            }
        }
        if (when.item) {
            for (const [id, n] of Object.entries(when.item)) if ((state.items[id] || 0) < n) return false;
        }
        if (when.map && ctx.map !== when.map) return false;
        if (when.any && !this.list(when.any).some(w => this.test(w, state, ctx))) return false;
        return true;
    },
    // 条件つきの並び [{ when, ... }] から、最初に合う物
    pick(rules, state, ctx) {
        for (const r of this.list(rules)) if (this.test(r.when, state, ctx)) return r;
        return null;
    }
};

// クエストの状態と、目標の数え方
const StoryQuests = {
    STATES: ['locked', 'available', 'active', 'achieved', 'reportable', 'done'],
    LABELS: { locked: '未解放', available: '受注可能', active: '進行中', achieved: '目標達成', reportable: '報告可能', done: '完了' },
    TYPE_LABELS: { main: 'メイン', sub: 'サブ', hunt: '討伐', gather: '採集', explore: '探索', training: '修行', challenge: 'チャレンジ' },
    // クエストのメニューの分け方（クエストのボタン・左上のクエストを押すと開く）
    CATS: [
        { id: 'main', name: 'メインクエスト', desc: '物語を進めるクエスト。' },
        { id: 'sub', name: 'サブクエスト', desc: '出会った人から頼まれる、少し長いクエスト。' },
        { id: 'mini', name: 'ミニクエスト', desc: '採取・討伐・探索などの、すぐ終わる小さなクエスト。' },
        { id: 'challenge', name: 'チャレンジクエスト', desc: '強い敵やむずかしい条件にいどむ、腕だめしのクエスト。' }
    ],
    // quests.json の cat（なければ type から：main・training → メイン / sub → サブ / challenge → チャレンジ / ほか → ミニ）
    catOf(def) {
        if (!def) return 'main';
        if (def.cat) return def.cat;
        const t = def.type;
        return t === 'main' || t === 'training' ? 'main' : t === 'sub' ? 'sub' : t === 'challenge' ? 'challenge' : 'mini';
    },
    cat(id) { return this.CATS.find(c => c.id === id) || this.CATS[0]; },
    
    stateOf(state, id) {
        const q = state.quests && state.quests[id];
        return q ? q.s : 'locked';
    },
    
    // 目標1つの今の数と、要る数
    progress(state, quest, o) {
        const F = state.flags || {};
        switch (o.type) {
            case 'flag': return { n: F[o.flag] ? 1 : 0, need: 1 };
            case 'flags': return { n: o.flags.filter(f => F[f]).length, need: o.count || o.flags.length };
            case 'item': return { n: Math.min(o.count || 1, state.items[o.item] || 0), need: o.count || 1 };
            case 'talk': return { n: Math.min(o.count || o.npcs.length, o.npcs.filter(id => F[`talked_${id}`]).length), need: o.count || o.npcs.length };
            case 'kill': {
                const q = state.quests[quest.id] || {};
                return { n: Math.min(o.count || 1, (q.n && q.n[o.enemy || 'any']) || 0), need: o.count || 1 };
            }
            case 'map': return { n: F[`visited_${o.map}`] ? 1 : 0, need: 1 };
        }
        return { n: 0, need: 1 };
    },
    
    allMet(state, quest) {
        return (quest.objectives || []).every(o => { const p = this.progress(state, quest, o); return p.n >= p.need; });
    },
    
    // 画面に出す目標（seq のクエストは、まだ終わっていない最初の1つまで）
    visibleObjectives(state, quest) {
        const out = [];
        for (const o of (quest.objectives || [])) {
            const p = this.progress(state, quest, o);
            out.push({ o, ...p, met: p.n >= p.need });
            if (quest.seq && p.n < p.need) break;
        }
        return out;
    },
    
    objectiveText(row) {
        const { o, n, need } = row;
        return need > 1 ? `${o.text}（${n}/${need}）` : o.text;
    }
};

window.StoryData = StoryData;
window.StoryAssets = StoryAssets;
window.StoryCond = StoryCond;
window.StoryQuests = StoryQuests;
