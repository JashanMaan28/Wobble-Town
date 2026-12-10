// @generated from wobbly-soccer.html (the cosmetics registry and every pack, unchanged). Do not edit by hand.
// The old file loaded these as plain scripts that set window.Cosmetics; here the registry writes onto a
// local object and the packs see it as `Cosmetics`. Types: ./registry.d.ts.
/* eslint-disable */
const __root = {};
// ---- cosmetics/registry.js
/*
 * Wobbly Soccer cosmetics registry
 * ---------------------------------
 * One data-driven home for every cosmetic: skins, hats, boots, accessories,
 * balls and arenas. Items are declared in pack files under cosmetics/packs/
 * with Cosmetics.define(...), validated when they register, looked up by a
 * stable string id, and drawn through one renderer per category.
 *
 * Static items (no `anim: true`) are drawn once into a trimmed offscreen
 * sprite per (item, team, facing, size, zoom) and blitted after that, so the
 * per-frame cost of a cosmetic does not grow with how detailed it is.
 *
 * Authoring guide: docs/COSMETICS.md
 * This file has no game dependencies, so tools/cosmetics.js can load it in Node.
 */
(function (root) {
    'use strict';

    // ---------------------------------------------------------------------
    //  Categories
    //  bounds: the box (in multiples of the radius r, origin at the actor's
    //  centre, y down) a layer may draw inside. PAD px are added on every side
    //  for glows. Anything outside is cut off by the sprite cache, and the
    //  audit reports it as an error.
    // ---------------------------------------------------------------------
    const PAD = 24;
    const CATEGORIES = {
        skin:  { label: 'Skin',      def: 'classic', layers: { body: [-1.15, -1.4, 1.15, 1.8], extras: [-2.4, -2.6, 2.4, 2.1] } },
        hat:   { label: 'Hat',       def: 'none',    layers: { main: [-1.8, -3.2, 1.8, 0.6] } },
        boots: { label: 'Boots',     def: 'none',    layers: { main: [-1.2, 1.2, 1.2, 2.7] } },
        acc:   { label: 'Accessory', def: 'none',    layers: { main: [-1.7, -1.5, 1.7, 2.0] } },
        ball:  { label: 'Ball',      def: 'classic', layers: { main: [-1.25, -1.25, 1.25, 1.25] } },
        arena: { label: 'Arena',     def: 'night',   layers: {} }
    };
    const COMMON_KEYS = ['id', 'name', 'rarity', 'tags', 'anim', 'cache', 'bounds', 'hidden', 'desc'];
    const CATEGORY_KEYS = {
        skin:  ['fill', 'pattern', 'draw', 'extras'],
        hat:   ['draw', 'lift', 'clearTop'],
        boots: ['colors', 'under', 'over', 'draw'],
        acc:   ['draw'],
        ball:  ['fill', 'pattern', 'draw', 'outline', 'trail', 'goal', 'fx'],
        arena: ['sky', 'ground', 'grass', 'line', 'net', 'post']
    };
    const RARITIES = ['common', 'rare', 'epic', 'legendary'];
    const FX_PRESETS = ['fire', 'sparkle', 'smoke'];
    const FX_KEYS = ['color', 'speed', 'life', 'size', 'gravity', 'drag', 'every', 'minSpeed', 'spread', 'angle'];
    const GROUNDS = ['grass', 'neon', 'sand'];
    const ID_RE = /^[a-z][a-z0-9_]{1,31}$/;
    const TRAIL_RE = /^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/;

    const store = {};
    for (const cat in CATEGORIES) store[cat] = { list: [], byId: new Map(), visible: null, legacy: null };
    const problems = [];
    const packs = [];
    const hasDOM = typeof document !== 'undefined' && typeof document.createElement === 'function';
    let cacheOn = !(typeof location !== 'undefined' && /[?&]nocache\b/.test(location.search || ''));

    // ---------------------------------------------------------------------
    //  Validation helpers
    // ---------------------------------------------------------------------
    const COLOR_RE = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([^)]*\)|[a-z]+)$/i;
    function isColor(v) {
        if (typeof v !== 'string' || !v) return false;
        if (typeof CSS !== 'undefined' && CSS.supports) return CSS.supports('color', v);
        return COLOR_RE.test(v.trim());
    }
    const isFn = (v) => typeof v === 'function';
    const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

    function report(level, pack, cat, id, msg) {
        problems.push({ level, pack, category: cat, id, msg });
    }

    function validate(cat, it, pack) {
        const errs = [], warns = [];
        const known = new Set([...COMMON_KEYS, ...CATEGORY_KEYS[cat]]);
        for (const k of Object.keys(it)) if (!known.has(k)) warns.push(`unknown field "${k}" (typo?)`);
        if (!ID_RE.test(String(it.id))) errs.push(`id must be lowercase snake_case, 2-32 chars, starting with a letter (got ${JSON.stringify(it.id)})`);
        if (typeof it.name !== 'string' || !it.name.trim()) errs.push('name is required');
        else if (it.name.length > 18) errs.push(`name "${it.name}" is longer than 18 characters (it must fit the picker)`);
        if (it.rarity !== undefined && !RARITIES.includes(it.rarity)) errs.push(`rarity must be one of ${RARITIES.join(', ')}`);
        if (it.tags !== undefined && !(Array.isArray(it.tags) && it.tags.every(s => typeof s === 'string'))) errs.push('tags must be an array of strings');
        if (it.anim !== undefined && typeof it.anim !== 'boolean') errs.push('anim must be true or false');
        if (it.bounds !== undefined && !(Array.isArray(it.bounds) && it.bounds.length === 4 && it.bounds.every(isNum) && it.bounds[0] < it.bounds[2] && it.bounds[1] < it.bounds[3])) errs.push('bounds must be [x0, y0, x1, y1] in multiples of r');
        for (const k of ['draw', 'extras', 'under', 'over']) if (it[k] !== undefined && !isFn(it[k])) errs.push(`${k} must be a function (g, c)`);
        if (it.pattern !== undefined) {
            const list = normPatterns(it.pattern);
            if (!list) errs.push('pattern must be [name, ...args] or a list of those');
            else for (const p of list) if (!PATTERNS[p[0]]) errs.push(`unknown pattern "${p[0]}" (have: ${Object.keys(PATTERNS).join(', ')})`);
        }
        switch (cat) {
            case 'skin':
                if (it.fill !== undefined && !isFn(it.fill) && !isColor(it.fill)) errs.push('fill must be a colour or a function (g, c) returning a fill style');
                break;
            case 'hat':
                if (it.lift !== undefined && !(isNum(it.lift) && it.lift >= 0 && it.lift <= 120)) errs.push('lift must be a number from 0 to 120 (or leave it out to measure it)');
                if (it.clearTop !== undefined && typeof it.clearTop !== 'boolean') errs.push('clearTop must be true or false');
                break;
            case 'boots':
                if (it.colors !== undefined && !(Array.isArray(it.colors) && it.colors.length === 2 && it.colors.every(isColor))) errs.push('colors must be [bodyColour, soleColour]');
                if (it.draw && it.colors) warns.push('draw replaces the default boot, so colors is ignored');
                break;
            case 'ball':
                if (it.fill !== undefined && !isFn(it.fill) && !isColor(it.fill)) errs.push('fill must be a colour or a function (g, c) returning a fill style');
                if (it.outline !== undefined && it.outline !== false && !isColor(it.outline)) errs.push('outline must be a colour or false');
                if (it.trail !== undefined && !(typeof it.trail === 'string' && TRAIL_RE.test(it.trail))) errs.push('trail must be an "r,g,b" string like "255,120,40"');
                if (it.goal !== undefined && !(Array.isArray(it.goal) && it.goal.length && it.goal.every(isColor))) errs.push('goal must be a non-empty array of colours');
                if (it.fx !== undefined) {
                    if (typeof it.fx === 'string') { if (!FX_PRESETS.includes(it.fx)) errs.push(`fx preset must be one of ${FX_PRESETS.join(', ')}`); }
                    else if (it.fx && typeof it.fx === 'object') {
                        for (const k of Object.keys(it.fx)) if (!FX_KEYS.includes(k)) errs.push(`fx has unknown key "${k}"`);
                        const col = it.fx.color;
                        if (!(isColor(col) || (Array.isArray(col) && col.length && col.every(isColor)))) errs.push('fx.color must be a colour or an array of colours');
                        for (const k of FX_KEYS) if (k !== 'color' && it.fx[k] !== undefined && !isNum(it.fx[k])) errs.push(`fx.${k} must be a number`);
                    } else errs.push('fx must be a preset name or an emitter object');
                }
                break;
            case 'arena':
                if (!(Array.isArray(it.sky) && it.sky.length && it.sky.every(isColor))) errs.push('sky must be an array of colours (top to bottom)');
                if (!GROUNDS.includes(it.ground)) errs.push(`ground must be one of ${GROUNDS.join(', ')}`);
                if (it.ground === 'grass' && !(Array.isArray(it.grass) && it.grass.length === 2 && it.grass.every(isColor))) errs.push('grass arenas need grass: [stripeA, stripeB]');
                for (const k of ['line', 'net', 'post']) if (!isColor(it[k])) errs.push(`${k} must be a colour`);
                break;
        }
        return { errs, warns };
    }

    // ---------------------------------------------------------------------
    //  Registration
    // ---------------------------------------------------------------------
    /**
     * Cosmetics.define({ pack, category, author? }, items | (util) => items)
     * Each item is a plain object; see docs/COSMETICS.md for the fields.
     */
    function define(meta, items) {
        if (!meta || typeof meta !== 'object') throw new Error('Cosmetics.define: first argument must be { pack, category }');
        const cat = meta.category, pack = String(meta.pack || 'unnamed');
        if (!CATEGORIES[cat]) { report('error', pack, cat, '', `unknown category "${cat}" (have: ${Object.keys(CATEGORIES).join(', ')})`); return; }
        let list;
        try { list = isFn(items) ? items(util) : items; }
        catch (e) { report('error', pack, cat, '', `pack threw while building its items: ${e && e.message}`); return; }
        if (!Array.isArray(list)) { report('error', pack, cat, '', 'items must be an array'); return; }
        const s = store[cat];
        let added = 0;
        for (const raw of list) {
            if (!raw || typeof raw !== 'object') { report('error', pack, cat, '', 'item is not an object'); continue; }
            const { errs, warns } = validate(cat, raw, pack);
            for (const w of warns) report('warn', pack, cat, raw.id, w);
            if (s.byId.has(raw.id)) errs.push(`duplicate id "${raw.id}" (already defined by pack "${s.byId.get(raw.id).pack}")`);
            if (errs.length) { for (const e of errs) report('error', pack, cat, raw.id, e); continue; }
            const it = Object.freeze({
                ...raw,
                category: cat,
                pack,
                author: meta.author || '',
                rarity: raw.rarity || 'common',
                tags: Object.freeze((raw.tags || []).slice()),
                anim: !!raw.anim,
                patterns: normPatterns(raw.pattern) || null,
                index: s.list.length
            });
            s.list.push(it);
            s.byId.set(it.id, it);
            added++;
        }
        s.visible = null;
        packs.push({ pack, category: cat, author: meta.author || '', count: added });
    }

    /** Freeze the order of the cosmetics that saves and old clients referenced by number. */
    function legacy(cat, ids) { store[cat].legacy = ids.slice(); }

    // ---------------------------------------------------------------------
    //  Lookup
    // ---------------------------------------------------------------------
    function list(cat, opts) {
        const s = store[cat];
        if (opts && opts.all) return s.list;
        if (!s.visible) s.visible = s.list.filter(it => !it.hidden);
        return s.visible;
    }
    const has = (cat, id) => store[cat].byId.has(id);
    function defaultItem(cat) { const s = store[cat]; return s.byId.get(CATEGORIES[cat].def) || s.list[0] || null; }
    /** The item for an id, or the category default when the id is unknown. Never null once packs loaded. */
    function get(cat, id) { return store[cat].byId.get(id) || defaultItem(cat); }
    /** Turn anything a save file or the network might hold (id string, legacy index) into a valid id. */
    function resolve(cat, v) {
        const s = store[cat];
        if (typeof v === 'string' && s.byId.has(v)) return v;
        if (Number.isInteger(v) && s.legacy && v >= 0 && v < s.legacy.length && s.byId.has(s.legacy[v])) return s.legacy[v];
        const d = defaultItem(cat);
        return d ? d.id : '';
    }
    /** Next/previous visible id, wrapping around. */
    function step(cat, id, dir) {
        const l = list(cat);
        if (!l.length) return id;
        const it = store[cat].byId.get(id);
        let i = it ? l.indexOf(it) : -1;
        if (i < 0) i = 0; else i = (i + dir + l.length) % l.length;
        return l[i].id;
    }
    function count(cat) { return cat ? store[cat].list.length : Object.keys(store).reduce((n, c) => n + store[c].list.length, 0); }
    function search(cat, q) {
        q = String(q || '').trim().toLowerCase();
        const l = list(cat);
        if (!q) return l;
        return l.filter(it => it.name.toLowerCase().includes(q) || it.id.includes(q) || it.rarity === q || it.tags.some(t => t.toLowerCase().includes(q)));
    }

    // ---------------------------------------------------------------------
    //  Drawing helpers handed to every pack (Cosmetics.util, or the `u`
    //  argument of a define callback). All coordinates are in px around the
    //  actor's centre; multiply by c.r to stay resolution independent.
    // ---------------------------------------------------------------------
    const TAU = Math.PI * 2;
    function paint(g, fill, stroke, lw) {
        if (fill) { g.fillStyle = fill; g.fill(); }
        if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1.5; g.stroke(); }
    }
    function stops(gr, cols) {
        cols.forEach((c, i) => Array.isArray(c) ? gr.addColorStop(c[0], c[1]) : gr.addColorStop(cols.length === 1 ? 0 : i / (cols.length - 1), c));
        return gr;
    }
    function bodyPath(g, r) {
        g.beginPath();
        g.arc(0, -r * 0.3, r, Math.PI, 0, false);
        g.lineTo(r, r * 0.8);
        g.arc(0, r * 0.8, r * 0.9, 0, Math.PI, false);
        g.closePath();
    }
    function mulberry32(a) {
        return function () {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    // Patterns fill the whole body (or ball) area and are clipped to it.
    // Used declaratively: pattern: ['hoops', '#e74c3c'] or a list of them.
    const PATTERNS = {
        hoops(g, c, color, gap = 0.6, thick = 0.28) {
            const r = c.r; g.fillStyle = color;
            for (let y = -1.2; y < 1.6; y += gap) g.fillRect(-r * 1.3, y * r, r * 2.6, r * thick);
        },
        stripes(g, c, color, gap = 0.36, thick = 0.07) {
            const r = c.r; g.fillStyle = color;
            for (let x = -1.1; x < 1.2; x += gap) g.fillRect(x * r, -r * 1.5, r * thick, r * 3.4);
        },
        band(g, c, color, y = 0.35, thick = 0.4) { const r = c.r; g.fillStyle = color; g.fillRect(-r * 1.3, y * r, r * 2.6, r * thick); },
        collar(g, c, color, thick = 0.2) { const r = c.r; g.fillStyle = color; g.fillRect(-r * 1.3, -r * 1.02, r * 2.6, r * thick); },
        sash(g, c, color, width = 0.35, dir = 1) {
            const r = c.r; g.strokeStyle = color; g.lineWidth = r * width; g.lineCap = 'butt';
            g.beginPath(); g.moveTo(-r * 1.1 * dir, -r * 1.1); g.lineTo(r * 1.1 * dir, r * 1.1); g.stroke();
        },
        checker(g, c, color, size = 0.4) {
            const r = c.r, s = r * size; g.fillStyle = color;
            const n = Math.ceil(1.2 / size);
            for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) if (!((i + j) & 1)) g.fillRect(i * s, j * s, s, s);
        },
        dots(g, c, color, size = 0.12, gap = 0.5) {
            const r = c.r; g.fillStyle = color;
            let row = 0;
            for (let y = -1.4; y < 1.9; y += gap, row++) for (let x = -1.2 + (row & 1) * gap / 2; x < 1.3; x += gap) {
                g.beginPath(); g.arc(x * r, y * r, size * r, 0, TAU); g.fill();
            }
        },
        bands(g, c, colors) {
            const r = c.r, bw = (r * 2.4) / colors.length;
            colors.forEach((col, i) => { g.fillStyle = col; g.fillRect(-r * 1.2 + i * bw, -r * 1.5, bw + 1, r * 3.4); });
        },
        rows(g, c, colors) {
            const r = c.r, bh = (r * 3.3) / colors.length;
            colors.forEach((col, i) => { g.fillStyle = col; g.fillRect(-r * 1.3, -r * 1.5 + i * bh, r * 2.6, bh + 1); });
        },
        blobs(g, c, colors, n = 6, seed = 1) {
            const r = c.r, rnd = mulberry32(seed);
            for (let i = 0; i < n; i++) {
                g.fillStyle = colors[i % colors.length];
                g.beginPath(); g.ellipse((rnd() * 2.2 - 1.1) * r, (rnd() * 2.8 - 1.2) * r, (0.25 + rnd() * 0.2) * r, (0.18 + rnd() * 0.15) * r, rnd() * 3, 0, TAU); g.fill();
            }
        },
        belly(g, c, color, w = 0.55, h = 0.7, y = 0.95) { const r = c.r; g.fillStyle = color; g.beginPath(); g.ellipse(0, y * r, w * r, h * r, 0, 0, TAU); g.fill(); },
        gradient(g, c, colors, dir = 'down') {
            const r = c.r;
            const gr = dir === 'across' ? g.createLinearGradient(-r, 0, r, 0) : g.createLinearGradient(0, -r * 1.4, 0, r * 1.8);
            g.fillStyle = stops(gr, colors); g.fillRect(-r * 1.3, -r * 1.5, r * 2.6, r * 3.4);
        }
    };
    function normPatterns(p) {
        if (p === undefined || p === null) return null;
        if (!Array.isArray(p) || !p.length) return null;
        const listp = typeof p[0] === 'string' ? [p] : p;
        return listp.every(x => Array.isArray(x) && typeof x[0] === 'string') ? listp : null;
    }

    const util = Object.freeze({
        TAU,
        rng: mulberry32,
        bodyPath,
        circle(g, x, y, rad, fill, stroke, lw) { g.beginPath(); g.arc(x, y, Math.max(0, rad), 0, TAU); paint(g, fill, stroke, lw); },
        ellipse(g, x, y, rx, ry, rot, fill, stroke, lw) { g.beginPath(); g.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), rot || 0, 0, TAU); paint(g, fill, stroke, lw); },
        rect(g, x, y, w, h, fill, stroke, lw) { g.beginPath(); g.rect(x, y, w, h); paint(g, fill, stroke, lw); },
        poly(g, pts, fill, stroke, lw) {
            g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); paint(g, fill, stroke, lw);
        },
        line(g, pts, stroke, lw, cap) {
            g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
            g.strokeStyle = stroke; g.lineWidth = lw || 2; g.lineCap = cap || 'round'; g.stroke();
        },
        star(g, x, y, outer, inner, points, fill, stroke, lw, rot) {
            g.beginPath();
            for (let i = 0; i < points * 2; i++) {
                const a = (rot || -Math.PI / 2) + (i * Math.PI) / points, rr = i & 1 ? inner : outer;
                i ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
            }
            g.closePath(); paint(g, fill, stroke, lw);
        },
        /** Linear gradient. cols: ['#a', '#b'] spread evenly, or [[0, '#a'], [0.4, '#b'], ...]. */
        linear(g, x0, y0, x1, y1, cols) { return stops(g.createLinearGradient(x0, y0, x1, y1), cols); },
        radial(g, x0, y0, r0, x1, y1, r1, cols) { return stops(g.createRadialGradient(x0, y0, Math.max(0, r0), x1, y1, Math.max(0, r1)), cols); },
        /** The ball's disc, filled, with an optional outline. */
        disc(g, c, fill, outline, lw) { util.circle(g, 0, 0, c.r, fill, outline, lw); },
        /** Run fn with drawing clipped to the ball's disc. */
        clipDisc(g, c, fn) { g.save(); g.beginPath(); g.arc(0, 0, c.r, 0, TAU); g.clip(); fn(); g.restore(); },
        /** One default boot at foot x. */
        boot(g, c, x, body, sole) {
            const r = c.r;
            g.fillStyle = body; g.beginPath(); g.ellipse(x, 1.72 * r, 0.36 * r, 0.22 * r, 0, 0, TAU); g.fill();
            g.fillStyle = sole; g.fillRect(x - 0.36 * r, 1.84 * r, 0.72 * r, 0.09 * r);
        },
        /** Where the eyes are (accessories that sit on the face). */
        eyes(c) { const ex = c.r * 0.4 * c.look; return { x: ex, y: -c.r * 0.4, other: -ex }; },
        patterns: PATTERNS
    });

    // ---------------------------------------------------------------------
    //  Renderers: one per category layer. They draw an item in local space
    //  (origin at the centre, already rotated) and never leak canvas state.
    // ---------------------------------------------------------------------
    function applyPatterns(g, it, c) { if (it.patterns) for (const [name, ...args] of it.patterns) PATTERNS[name](g, c, ...args); }
    const RENDER = {
        skin: {
            body(g, it, c) {
                const r = c.r;
                g.fillStyle = isFn(it.fill) ? it.fill(g, c) : (it.fill || c.team);
                bodyPath(g, r); g.fill();
                g.shadowBlur = 0;
                g.save();
                bodyPath(g, r); g.clip();
                applyPatterns(g, it, c);
                if (it.draw) it.draw(g, c);
                g.fillStyle = util.linear(g, -r, 0, r, 0, ['rgba(255,255,255,0.16)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.18)']);
                g.fillRect(-r * 1.2, -r * 1.5, r * 2.4, r * 3.3);
                g.restore();
                g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,0.25)';
                bodyPath(g, r); g.stroke();
            },
            extras(g, it, c) { if (it.extras) it.extras(g, c); }
        },
        hat: { main(g, it, c) { if (it.draw) it.draw(g, c); } },
        boots: {
            main(g, it, c) {
                if (it.draw) { it.draw(g, c); return; }
                if (!it.colors && !it.under && !it.over) return;
                for (const x of [-0.45 * c.r, 0.45 * c.r]) {
                    if (it.under) { g.save(); it.under(g, c, x); g.restore(); }
                    if (it.colors) util.boot(g, c, x, it.colors[0], it.colors[1]);
                    if (it.over) { g.save(); it.over(g, c, x); g.restore(); }
                }
            }
        },
        acc: { main(g, it, c) { if (it.draw) it.draw(g, c); } },
        ball: {
            main(g, it, c) {
                if (it.draw) { it.draw(g, c); return; }
                const r = c.r;
                util.circle(g, 0, 0, r, isFn(it.fill) ? it.fill(g, c) : (it.fill || '#ffffff'));
                if (it.patterns) util.clipDisc(g, c, () => applyPatterns(g, it, c));
                if (it.outline !== false) util.circle(g, 0, 0, r, null, it.outline || 'rgba(0,0,0,0.25)', 1.5);
            }
        }
    };
    /** Whether a layer of an item draws anything at all (cheap, no pixels). */
    function layerUsed(cat, layer, it) {
        switch (cat) {
            case 'skin': return layer === 'body' || !!it.extras;
            case 'boots': return !!(it.draw || it.colors || it.under || it.over);
            case 'ball': return true;
            default: return !!it.draw;
        }
    }

    // ---------------------------------------------------------------------
    //  Sprite cache (LRU of trimmed offscreen canvases)
    // ---------------------------------------------------------------------
    const CACHE_MAX = 192;
    const sprites = new Map();
    const stats = { hits: 0, misses: 0, uncached: 0 };
    const warned = new WeakSet();
    function layerBounds(cat, layer, it) { return it.bounds || CATEGORIES[cat].layers[layer]; }
    function makeCanvas(w, h) {
        if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv;
    }
    // Draw a layer into a fresh canvas at `scale` device px per local px. Returns the canvas and the local origin offset.
    function rasterize(cat, layer, it, c, scale, bounds) {
        const r = c.r, b = bounds;
        const ox = -b[0] * r + PAD, oy = -b[1] * r + PAD;
        const w = Math.max(1, Math.ceil(((b[2] - b[0]) * r + PAD * 2) * scale));
        const h = Math.max(1, Math.ceil(((b[3] - b[1]) * r + PAD * 2) * scale));
        const cv = makeCanvas(w, h);
        const g = cv.getContext('2d', { willReadFrequently: true });
        g.setTransform(scale, 0, 0, scale, ox * scale, oy * scale);
        g.save(); RENDER[cat][layer](g, it, c); g.restore();
        return { cv, g, w, h, ox, oy };
    }
    function alphaBox(g, w, h) {
        const d = g.getImageData(0, 0, w, h).data;
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) {
            const row = y * w * 4;
            for (let x = 0; x < w; x++) if (d[row + x * 4 + 3] > 2) {
                if (x < x0) x0 = x; if (x > x1) x1 = x;
                if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
        }
        return x1 < 0 ? null : { x0, y0, x1, y1, data: d };
    }
    function sprite(cat, layer, it, c, scale) {
        const key = `${cat}|${layer}|${it.id}|${c.team}|${c.look}|${c.r}|${scale}|${c.hat && c.hat.clearTop ? 1 : 0}`;
        let s = sprites.get(key);
        if (s !== undefined) { sprites.delete(key); sprites.set(key, s); stats.hits++; return s; }
        stats.misses++;
        const ras = rasterize(cat, layer, it, c, scale, layerBounds(cat, layer, it));
        const box = alphaBox(ras.g, ras.w, ras.h);
        if (!box) s = null;
        else {
            const tw = box.x1 - box.x0 + 1, th = box.y1 - box.y0 + 1;
            const cv = makeCanvas(tw, th);
            cv.getContext('2d').drawImage(ras.cv, box.x0, box.y0, tw, th, 0, 0, tw, th);
            s = { cv, x: box.x0 / scale - ras.ox, y: box.y0 / scale - ras.oy, w: tw / scale, h: th / scale };
        }
        sprites.set(key, s);
        if (sprites.size > CACHE_MAX) sprites.delete(sprites.keys().next().value);
        return s;
    }
    /** The zoom of a context's current transform, rounded up to a 0.25 step so the sprite is never blurry. */
    function zoomOf(g) {
        if (!g.getTransform) return 1;
        const m = g.getTransform();
        return Math.min(4, Math.max(0.5, Math.ceil(Math.hypot(m.a, m.b) * 4 - 0.01) / 4));
    }

    /**
     * Draw one layer of an item at the context's current origin.
     * c: { r, t, look (1 right / -1 left), team (colour), teamNum, hat (hat item, for skin extras), zoom? }
     */
    function draw(cat, layer, g, it, c) {
        if (!it || !layerUsed(cat, layer, it)) return;
        if (cacheOn && hasDOM && !it.anim && it.cache !== false) {
            const s = sprite(cat, layer, it, c, c.zoom || zoomOf(g));
            if (s) g.drawImage(s.cv, s.x, s.y, s.w, s.h);
            return;
        }
        stats.uncached++;
        g.save();
        try { RENDER[cat][layer](g, it, c); }
        catch (e) { if (!warned.has(it)) { warned.add(it); console.warn(`[cosmetics] ${cat} "${it.id}" threw while drawing:`, e); } }
        g.restore();
    }

    // Hat lift: how far the charge meter and name tag rise above the head.
    const lifts = new Map();
    function hatLift(it, r) {
        if (!it) return 0;
        if (isNum(it.lift)) return it.lift;
        const key = it.id + '|' + r;
        if (lifts.has(key)) return lifts.get(key);
        let lift = 0;
        if (hasDOM && it.draw) {
            try {
                const ras = rasterize('hat', 'main', it, { r, t: 0, look: 1, team: '#00d2ff', teamNum: 1 }, 1, layerBounds('hat', 'main', it));
                const box = alphaBox(ras.g, ras.w, ras.h);
                if (box) lift = Math.max(0, Math.round(-(box.y0 - ras.oy) - 1.5 * r + 18));
            } catch (e) { /* measured as 0 */ }
        }
        lifts.set(key, lift);
        return lift;
    }

    // ---------------------------------------------------------------------
    //  Audit (browser): renders every item and checks it the way the game
    //  will use it. tools/cosmetics.js check runs this in headless Chromium.
    // ---------------------------------------------------------------------
    function audit(opts) {
        opts = opts || {};
        const out = problems.slice();
        if (!hasDOM) return out;
        const R = { skin: 32, hat: 32, boots: 32, acc: 32, ball: 18 };
        const add = (level, it, msg) => out.push({ level, pack: it.pack, category: it.category, id: it.id, msg });
        const variants = [{ look: 1, team: '#00d2ff', teamNum: 1 }, { look: -1, team: '#ff3838', teamNum: 2 }];
        const bare = { id: 'none', clearTop: true };
        const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i + 3] - b[i + 3]) > 8 || Math.abs(a[i] - b[i]) > 8 || Math.abs(a[i + 1] - b[i + 1]) > 8 || Math.abs(a[i + 2] - b[i + 2]) > 8) return false; return true; };
        const names = {};
        for (const cat of Object.keys(RENDER)) {
            names[cat] = new Map();
            for (const it of store[cat].list) {
                const lname = it.name.toLowerCase();
                if (names[cat].has(lname)) add('warn', it, `same name as "${names[cat].get(lname)}"`);
                else names[cat].set(lname, it.id);
                const r = R[cat];
                let drewSomething = false, usesTime = false, threw = false;
                for (const layer of Object.keys(CATEGORIES[cat].layers)) {
                    if (!layerUsed(cat, layer, it)) continue;
                    const big = CATEGORIES[cat].layers[layer].map(v => v * 2); // look for strays well outside the box
                    const allowed = layerBounds(cat, layer, it);
                    for (const v of variants) {
                        const c = { r, t: 0, ...v, hat: bare, zoom: 1 };
                        let a, b2, t1, t2;
                        try {
                            a = rasterize(cat, layer, it, c, 1, big);
                            b2 = rasterize(cat, layer, it, c, 1, big);
                            t1 = rasterize(cat, layer, it, { ...c, t: 1337 }, 1, big);
                            t2 = rasterize(cat, layer, it, { ...c, t: 523 }, 1, big);
                        } catch (e) { add('error', it, `${layer} threw: ${e && e.message}`); threw = true; break; }
                        const box = alphaBox(a.g, a.w, a.h);
                        if (!box) continue;
                        drewSomething = true;
                        const lx0 = box.x0 - a.ox, ly0 = box.y0 - a.oy, lx1 = box.x1 - a.ox, ly1 = box.y1 - a.oy;
                        const ax0 = allowed[0] * r - PAD, ay0 = allowed[1] * r - PAD, ax1 = allowed[2] * r + PAD, ay1 = allowed[3] * r + PAD;
                        if (lx0 < ax0 || ly0 < ay0 || lx1 > ax1 || ly1 > ay1) {
                            const f = (n) => (n / r).toFixed(2);
                            add('error', it, `${layer} draws outside its box: drew x ${f(lx0)}..${f(lx1)}, y ${f(ly0)}..${f(ly1)} (in r) but the box is [${allowed.join(', ')}] (+${PAD}px). Shrink it or set bounds.`);
                        }
                        if (!same(box.data, alphaBox(b2.g, b2.w, b2.h)?.data || [])) add('error', it, `${layer} draws differently each time at the same t (uses Math.random? use u.rng(seed) instead)`);
                        for (const tr of [t1, t2]) { const tb = alphaBox(tr.g, tr.w, tr.h); if (!tb || !same(box.data, tb.data)) usesTime = true; }
                    }
                    if (opts.timing !== false) {
                        const g = makeCanvas(8 * r, 8 * r).getContext('2d');
                        g.translate(4 * r, 4 * r);
                        const c = { r, t: 0, ...variants[0], hat: bare };
                        const N = 40, t0 = performance.now();
                        try { for (let i = 0; i < N; i++) { c.t = i * 16; g.save(); RENDER[cat][layer](g, it, c); g.restore(); } } catch (e) { /* reported above */ }
                        const ms = (performance.now() - t0) / N;
                        // Animated items are drawn every frame for up to 4 players; cached ones are drawn once.
                        if (it.anim && ms > (opts.slowAnimMs || 0.6)) add('error', it, `${layer} is animated and takes ${ms.toFixed(2)} ms per frame (budget 0.6 ms). Draw less, or drop anim so it is cached`);
                        else if (!it.anim && ms > (opts.slowMs || 4)) add('warn', it, `${layer} takes ${ms.toFixed(2)} ms to draw. It is cached, but keep it under 4 ms`);
                    }
                }
                const meantEmpty = it.id === 'none';
                if (!drewSomething && !meantEmpty && !threw) add('error', it, 'draws nothing');
                if (usesTime && !it.anim) add('error', it, 'changes over time but is missing anim: true (the cache would freeze it)');
                if (!usesTime && it.anim) add('warn', it, 'has anim: true but never changes over time; remove it so the item is cached');
            }
        }
        return out;
    }

    function summary() {
        const by = {};
        for (const cat in store) by[cat] = store[cat].list.length;
        return { total: count(), byCategory: by, packs: packs.slice(), errors: problems.filter(p => p.level === 'error').length, warnings: problems.filter(p => p.level === 'warn').length };
    }

    root.Cosmetics = Object.freeze({
        CATEGORIES, PAD, RARITIES, FX_PRESETS,
        define, legacy,
        get, has, list, resolve, step, count, search, defaultItem,
        draw, hatLift, zoomOf, util, patterns: PATTERNS,
        audit, summary, problems,
        cache: { stats, clear() { sprites.clear(); lifts.clear(); }, get enabled() { return cacheOn; }, set enabled(v) { cacheOn = !!v; sprites.clear(); } }
    });
})(__root);
const Cosmetics = __root.Cosmetics;
// ---- cosmetics/packs/skin-base.js
// Base skins (the originals). Order here is the picker order, and the first
// eighteen are frozen in the legacy index table in wobbly-soccer.html.
Cosmetics.define({ pack: 'skin-base', category: 'skin', author: 'core' }, (u) => {
    const srand = u.rng(42);
    const STARS = Array.from({ length: 18 }, () => ({ x: srand() * 2 - 1, y: srand() * 3 - 1.3, s: 0.6 + srand() * 1.3, ph: srand() * 6.28 }));
    const CRACKS = [
        [[-0.85, -0.7], [-0.45, -0.15], [-0.6, 0.35], [-0.25, 0.9]],
        [[0.75, -0.95], [0.4, -0.2], [0.65, 0.45], [0.35, 1.1]],
        [[-0.15, 1.05], [0.15, 1.35], [-0.05, 1.7]]
    ];
    return [
        { id: 'classic', name: 'Classic' },   // no fill: the team colour
        {
            id: 'gold', name: 'Golden', rarity: 'epic', anim: true,
            fill: (g, c) => u.linear(g, -c.r, -c.r * 1.3, c.r, c.r * 1.7, [[0, '#fff7c2'], [0.45, '#f1c40f'], [1, '#a67c00']]),
            draw(g, c) {
                const r = c.r, x = ((c.t * 0.12) % (r * 5)) - r * 2.5;
                u.poly(g, [[x, -r * 1.5], [x + 14, -r * 1.5], [x - r * 0.8 + 14, r * 1.8], [x - r * 0.8, r * 1.8]], 'rgba(255,255,255,0.35)');
            }
        },
        {
            id: 'galaxy', name: 'Galaxy', rarity: 'rare', anim: true,
            fill: (g, c) => u.radial(g, -c.r * 0.3, -c.r * 0.4, 2, 0, 0, c.r * 1.8, [[0, '#a29bfe'], [0.4, '#5f27cd'], [1, '#130828']]),
            draw(g, c) {
                for (const s of STARS) {
                    g.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(c.t * 0.003 + s.ph));
                    u.circle(g, s.x * c.r, s.y * c.r, s.s, '#fff');
                }
            }
        },
        {
            id: 'tiger', name: 'Tiger', fill: '#f39c12', pattern: ['belly', '#fdf2e9'],
            draw(g, c) {
                const r = c.r;
                g.strokeStyle = '#1e1e1e'; g.lineWidth = 5; g.lineCap = 'round';
                for (let y = -r * 1.1; y < r * 1.6; y += r * 0.42) {
                    g.beginPath(); g.moveTo(-r * 1.05, y); g.quadraticCurveTo(-r * 0.7, y + 4, -r * 0.45, y + 10); g.stroke();
                    g.beginPath(); g.moveTo(r * 1.05, y); g.quadraticCurveTo(r * 0.7, y + 4, r * 0.45, y + 10); g.stroke();
                }
            }
        },
        {
            id: 'ninja', name: 'Ninja', fill: '#2d3436', anim: true,
            draw(g, c) {
                const r = c.r;
                g.fillStyle = '#f5cba7'; g.fillRect(-r * 1.2, -r * 0.7, r * 2.4, r * 0.6);
                g.fillStyle = '#d63031'; g.fillRect(-r * 1.2, -r * 1.02, r * 2.4, r * 0.24);
            },
            extras(g, c) {   // headband tails flutter behind
                const r = c.r, look = c.look, bx = -look * r * 0.95, by = -r * 0.9;
                g.strokeStyle = '#d63031'; g.lineWidth = 5; g.lineCap = 'round';
                for (let k = 0; k < 2; k++) {
                    g.beginPath(); g.moveTo(bx, by);
                    g.quadraticCurveTo(bx - look * 14, by + 4 + Math.sin(c.t * 0.01 + k) * 5, bx - look * (26 + k * 5), by + 10 + k * 9 + Math.sin(c.t * 0.012 + k) * 6);
                    g.stroke();
                }
            }
        },
        {
            id: 'robot', name: 'Robot', rarity: 'rare', anim: true,
            fill: (g, c) => u.linear(g, -c.r, 0, c.r, 0, ['#dfe6e9', '#b2bec3', '#636e72']),
            draw(g, c) {
                const r = c.r, t = c.t;
                u.line(g, [[-r * 1.1, r * 0.25], [r * 1.1, r * 0.25]], 'rgba(0,0,0,0.25)', 2, 'butt');
                g.fillStyle = '#2d3436'; g.fillRect(-r * 0.45, r * 0.55, r * 0.9, r * 0.5);
                g.fillStyle = Math.floor(t / 400) % 2 ? '#00ff9d' : '#00995e'; g.fillRect(-r * 0.35, r * 0.68, r * 0.25, r * 0.22);
                g.fillStyle = Math.floor(t / 300) % 2 ? '#fdcb6e' : '#a07a2c'; g.fillRect(r * 0.08, r * 0.68, r * 0.25, r * 0.22);
                for (const x of [-0.75, 0.75]) u.circle(g, x * r, r * 0.25, 2.5, '#636e72');
            },
            extras(g, c) {   // antenna, only when the hat leaves the top of the head clear
                if (!c.hat || !c.hat.clearTop) return;
                const r = c.r;
                u.line(g, [[0, -r * 1.3], [0, -r * 1.3 - 14]], '#636e72', 3, 'butt');
                u.circle(g, 0, -r * 1.3 - 16, 4, Math.floor(c.t / 350) % 2 ? '#ff3838' : '#7f1d1d');
            }
        },
        {
            id: 'slime', name: 'Slime', anim: true,
            fill: (g, c) => u.radial(g, -c.r * 0.3, -c.r * 0.5, 2, 0, 0, c.r * 1.8, ['rgba(170,255,200,0.97)', 'rgba(30,170,90,0.92)']),
            draw(g, c) {
                const r = c.r, t = c.t;
                for (let i = 0; i < 5; i++) {
                    const yy = r * 1.6 - ((t * 0.03 + i * r * 0.6) % (r * 2.9));
                    const xx = Math.sin(i * 2.1 + t * 0.002) * r * 0.6;
                    u.circle(g, xx, yy, 2 + (i % 3) * 1.5, null, 'rgba(255,255,255,0.55)', 1.5);
                }
                u.ellipse(g, -r * 0.45, -r * 0.85, r * 0.22, r * 0.12, -0.6, 'rgba(255,255,255,0.4)');
            }
        },
        {
            id: 'magma', name: 'Magma', rarity: 'rare', anim: true,
            fill: (g, c) => u.radial(g, 0, c.r * 0.3, 2, 0, c.r * 0.2, c.r * 1.8, [[0, '#ffd166'], [0.45, '#e85d04'], [1, '#5c0a0a']]),
            draw(g, c) {
                const r = c.r;
                g.lineJoin = 'round';
                for (const k of CRACKS) u.line(g, k.map(([x, y]) => [x * r, y * r]), 'rgba(60,0,0,0.75)', 3, 'butt');
                g.fillStyle = `rgba(255,200,80,${0.12 + 0.1 * Math.sin(c.t * 0.005)})`;
                g.fillRect(-r * 1.2, -r * 1.5, r * 2.4, r * 3.3);
            }
        },
        // ---- Jerseys: mostly one-line pattern definitions ----
        { id: 'jersey_hoops',     name: 'Hoops',     fill: '#ffffff', pattern: ['hoops', '#e74c3c'], tags: ['jersey'] },
        { id: 'jersey_brazil',    name: 'Brazil',    fill: '#f9ca24', pattern: [['band', '#1e8449'], ['collar', '#2d3436']], tags: ['jersey'] },
        { id: 'jersey_pinstripe', name: 'Pinstripe', fill: '#1e3a8a', pattern: ['stripes', 'rgba(255,255,255,0.6)'], tags: ['jersey'] },
        { id: 'jersey_sash',      name: 'Sash',      pattern: ['sash', '#ffffff'], tags: ['jersey'] },
        { id: 'jersey_checker',   name: 'Checker',   fill: '#ecf0f1', pattern: ['checker', '#1e1e1e'], tags: ['jersey'] },
        { id: 'jersey_retro',     name: 'Retro',     fill: '#8e1b1b', pattern: [['collar', '#ffffff', 0.22], ['band', '#ffffff', 0.9, 0.18]], tags: ['jersey'] },
        {
            id: 'jersey_tuxedo', name: 'Tuxedo', fill: '#1e1e1e', tags: ['jersey'],
            draw(g, c) {
                u.ellipse(g, 0, c.r * 0.5, c.r * 0.42, c.r * 0.7, 0, '#ffffff');
                u.circle(g, 0, -c.r * 0.2, c.r * 0.13, '#d63031');
            }
        },
        {
            id: 'jersey_hawaiian', name: 'Hawaiian', fill: '#00b894', tags: ['jersey'],
            draw(g, c) {
                const dots = [[-0.6, -0.6, '#ff7675'], [0.5, -0.4, '#ffeaa7'], [-0.2, 0.2, '#fd79a8'], [0.7, 0.6, '#ff7675'], [-0.7, 0.9, '#ffeaa7'], [0.1, 1.1, '#fd79a8']];
                for (const [x, y, col] of dots) u.circle(g, x * c.r, y * c.r, c.r * 0.16, col);
            }
        },
        { id: 'jersey_rainbow', name: 'Rainbow', fill: '#ffffff', pattern: ['bands', ['#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6']], tags: ['jersey'] },
        {
            id: 'jersey_camo', name: 'Camo', fill: '#4b5320', tags: ['jersey'],
            draw(g, c) {
                const blobs = [[-0.6, -0.5, 0.35, '#2d3a1a'], [0.5, -0.2, 0.4, '#8a7a4a'], [-0.2, 0.5, 0.38, '#c9b98a'], [0.6, 0.8, 0.32, '#2d3a1a'], [-0.7, 1.0, 0.3, '#8a7a4a']];
                for (const [x, y, s, col] of blobs) u.ellipse(g, x * c.r, y * c.r, s * c.r, s * c.r * 0.7, 0.4, col);
            }
        }
    ];
});
// ---- cosmetics/packs/hat-base.js
// Base hats (the originals). lift values are kept from the old list; new hats
// can leave lift out and it is measured from the drawing.
Cosmetics.define({ pack: 'hat-base', category: 'hat', author: 'core' }, (u) => [
    { id: 'none', name: 'None', lift: 0, clearTop: true },
    {
        id: 'crown', name: 'Crown', lift: 26, rarity: 'epic',
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.5 * r, -1.15 * r], [-0.55 * r, -1.62 * r], [-0.27 * r, -1.4 * r], [0, -1.72 * r], [0.27 * r, -1.4 * r], [0.55 * r, -1.62 * r], [0.5 * r, -1.15 * r]], '#f1c40f', '#b7950b', 2);
            u.circle(g, 0, -1.32 * r, 3.5, '#e74c3c');
            g.fillStyle = '#3498db'; g.beginPath(); g.arc(-0.3 * r, -1.25 * r, 2.5, 0, u.TAU); g.arc(0.3 * r, -1.25 * r, 2.5, 0, u.TAU); g.fill();
        }
    },
    {
        id: 'cap', name: 'Cap', lift: 4,
        draw(g, c) {
            const r = c.r, look = c.look;
            const dome = (rad, a0, a1, fill) => { g.beginPath(); g.arc(0, -0.3 * r, r * rad, Math.PI * a0, Math.PI * a1); g.closePath(); g.fillStyle = fill; g.fill(); };
            dome(1.06, 1.12, 1.88, c.team); dome(1.06, 1.12, 1.88, 'rgba(0,0,0,0.25)'); dome(1.02, 1.14, 1.86, c.team);
            u.poly(g, [[look * 0.2 * r, -0.74 * r], [look * 1.5 * r, -0.66 * r], [look * 1.5 * r, -0.58 * r], [look * 0.2 * r, -0.62 * r]], '#2d3436');
            u.circle(g, 0, -1.36 * r, 3, '#fff');
        }
    },
    {
        id: 'party', name: 'Party Hat', lift: 44,
        draw(g, c) {
            const r = c.r, look = c.look;
            g.save();
            u.poly(g, [[-0.42 * r, -1.18 * r], [0.42 * r, -1.18 * r], [0.08 * look * r, -2.15 * r]], c.team);
            g.clip();
            for (let y = -1.3; y > -2.2; y -= 0.25) u.line(g, [[-r, y * r], [r, (y - 0.15) * r]], '#f1c40f', 4, 'butt');
            g.restore();
            u.circle(g, 0.08 * look * r, -2.15 * r, 5, '#fff');
        }
    },
    {
        id: 'viking', name: 'Viking', lift: 24,
        draw(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                g.beginPath();
                g.moveTo(s * 0.7 * r, -0.95 * r);
                g.quadraticCurveTo(s * 1.35 * r, -1.0 * r, s * 1.3 * r, -1.7 * r);
                g.quadraticCurveTo(s * 1.05 * r, -1.25 * r, s * 0.55 * r, -1.2 * r);
                g.closePath(); g.fillStyle = '#ecf0f1'; g.fill(); g.strokeStyle = '#b2bec3'; g.lineWidth = 1.5; g.stroke();
            }
            g.fillStyle = '#95a5a6';
            g.beginPath(); g.arc(0, -0.3 * r, r * 1.05, Math.PI * 1.15, Math.PI * 1.85); g.closePath(); g.fill();
            g.fillStyle = '#7f8c8d'; g.fillRect(-0.85 * r, -0.86 * r, 1.7 * r, 0.12 * r);
        }
    },
    {
        id: 'tophat', name: 'Top Hat', lift: 36,
        draw(g, c) {
            const r = c.r;
            g.fillStyle = '#1e1e1e';
            g.fillRect(-0.72 * r, -1.36 * r, 1.44 * r, 0.14 * r);
            g.fillRect(-0.46 * r, -2.05 * r, 0.92 * r, 0.72 * r);
            g.fillStyle = c.team; g.fillRect(-0.46 * r, -1.55 * r, 0.92 * r, 0.14 * r);
        }
    },
    {
        id: 'halo', name: 'Halo', lift: 28, clearTop: true, anim: true, rarity: 'legendary',
        draw(g, c) {
            const r = c.r, bob = Math.sin(c.t * 0.004) * 3;
            g.shadowBlur = 12; g.shadowColor = '#ffeaa7';
            g.strokeStyle = '#f9e076'; g.lineWidth = 4;
            g.beginPath(); g.ellipse(0, -1.75 * r + bob, 0.55 * r, 0.15 * r, 0, 0, u.TAU); g.stroke();
        }
    },
    {
        id: 'hat_beanie', name: 'Beanie', lift: 10,
        draw(g, c) {
            const r = c.r;
            g.fillStyle = c.team;
            g.beginPath(); g.arc(0, -0.5 * r, r * 1.05, Math.PI * 1.08, Math.PI * 1.92); g.closePath(); g.fill();
            g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-1.08 * r, -0.92 * r, 2.16 * r, 0.24 * r);
            u.circle(g, 0, -1.6 * r, 0.16 * r, '#ffffff');
        }
    },
    {
        id: 'hat_fedora', name: 'Fedora', lift: 26,
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -0.95 * r, 1.2 * r, 0.25 * r, 0, '#6d4c41');
            g.fillStyle = '#795548'; g.fillRect(-0.6 * r, -1.9 * r, 1.2 * r, 0.95 * r);
            g.fillStyle = '#3e2723'; g.fillRect(-0.6 * r, -1.1 * r, 1.2 * r, 0.14 * r);
        }
    },
    {
        id: 'hat_bunny', name: 'Bunny Ears', lift: 40,
        draw(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.ellipse(g, s * 0.45 * r, -1.5 * r, 0.2 * r, 0.7 * r, s * 0.15, '#ffffff', '#b2bec3', 1.5);
                u.ellipse(g, s * 0.45 * r, -1.5 * r, 0.09 * r, 0.5 * r, s * 0.15, '#fd79a8');
            }
        }
    },
    {
        id: 'hat_headband', name: 'Headband', lift: 6,
        draw(g, c) {
            const r = c.r;
            g.strokeStyle = '#ffffff'; g.lineWidth = 0.22 * r; g.lineCap = 'round';
            g.beginPath(); g.arc(0, -0.2 * r, r * 1.02, Math.PI * 1.2, Math.PI * 1.8); g.stroke();
        }
    },
    {
        id: 'hat_wizard', name: 'Wizard', lift: 56, rarity: 'rare',
        draw(g, c) {
            const r = c.r, look = c.look;
            g.fillStyle = '#6c5ce7'; g.strokeStyle = '#2d3436'; g.lineWidth = 1.5;
            g.beginPath(); g.moveTo(-0.6 * r, -0.98 * r); g.quadraticCurveTo(-0.5 * r, -1.8 * r, 0.35 * look * r, -2.5 * r);
            g.quadraticCurveTo(0.45 * r, -1.6 * r, 0.6 * r, -0.98 * r); g.closePath(); g.fill(); g.stroke();
            g.beginPath(); g.ellipse(0, -0.95 * r, 1.1 * r, 0.2 * r, 0, 0, u.TAU); g.fill(); g.stroke();
            u.circle(g, 0, -1.6 * r, 0.08 * r, '#f1c40f');
            u.circle(g, 0.2 * look * r, -2.0 * r, 0.07 * r, '#f1c40f');
        }
    },
    {
        id: 'hat_pirate', name: 'Pirate', lift: 26,
        draw(g, c) {
            const r = c.r;
            g.fillStyle = '#2d3436'; g.strokeStyle = '#000000'; g.lineWidth = 1.5;
            g.beginPath(); g.moveTo(-1.2 * r, -1.0 * r); g.quadraticCurveTo(-0.6 * r, -1.9 * r, 0, -1.7 * r);
            g.quadraticCurveTo(0.6 * r, -1.9 * r, 1.2 * r, -1.0 * r); g.quadraticCurveTo(0, -1.1 * r, -1.2 * r, -1.0 * r);
            g.closePath(); g.fill(); g.stroke();
            u.circle(g, 0, -1.42 * r, 0.16 * r, '#ffffff');
            g.fillStyle = '#2d3436'; g.fillRect(-0.08 * r, -1.46 * r, 0.05 * r, 0.05 * r); g.fillRect(0.03 * r, -1.46 * r, 0.05 * r, 0.05 * r);
        }
    },
    {
        id: 'hat_propeller', name: 'Propeller', lift: 26, anim: true,
        draw(g, c) {
            const r = c.r;
            g.fillStyle = '#e17055';
            g.beginPath(); g.arc(0, -0.3 * r, r * 1.04, Math.PI * 1.1, Math.PI * 1.9); g.closePath(); g.fill();
            g.translate(0, -1.45 * r); g.rotate(c.t * 0.01);
            g.fillStyle = '#fdcb6e';
            for (const a of [0, Math.PI / 2]) { g.save(); g.rotate(a); g.fillRect(-0.9 * r, -0.06 * r, 1.8 * r, 0.12 * r); g.restore(); }
        }
    },
    {
        id: 'hat_flower', name: 'Flower Crown', lift: 20,
        draw(g, c) {
            const r = c.r, cols = ['#ff7675', '#fdcb6e', '#fd79a8', '#a29bfe'];
            for (let i = 0; i < 5; i++) {
                const a = Math.PI * (1.15 + i * 0.175);
                const x = Math.cos(a) * r, y = -0.5 * r + Math.sin(a) * r;
                u.circle(g, x, y, 0.2 * r, cols[i % cols.length]);
                u.circle(g, x, y, 0.07 * r, '#ffeaa7');
            }
        }
    },
    {
        id: 'hat_santa', name: 'Santa', lift: 30,
        draw(g, c) {
            const r = c.r, look = c.look;
            g.fillStyle = '#d63031';
            g.beginPath(); g.moveTo(-0.7 * r, -0.98 * r); g.quadraticCurveTo(-0.5 * r, -1.9 * r, 0.85 * look * r, -1.45 * r);
            g.quadraticCurveTo(0.45 * look * r, -1.3 * r, 0.7 * r, -0.98 * r); g.closePath(); g.fill();
            u.ellipse(g, 0, -0.95 * r, 0.85 * r, 0.2 * r, 0, '#ffffff');
            u.circle(g, 0.85 * look * r, -1.45 * r, 0.16 * r, '#ffffff');
        }
    },
    {
        id: 'hat_horns', name: 'Devil Horns', lift: 22,
        draw(g, c) {
            const r = c.r;
            g.fillStyle = '#b71540'; g.strokeStyle = '#6d0a24'; g.lineWidth = 1.5;
            for (const s of [-1, 1]) {
                g.beginPath(); g.moveTo(s * 0.5 * r, -0.95 * r); g.quadraticCurveTo(s * 1.05 * r, -1.0 * r, s * 0.95 * r, -1.9 * r);
                g.quadraticCurveTo(s * 0.85 * r, -1.35 * r, s * 0.35 * r, -1.1 * r); g.closePath(); g.fill(); g.stroke();
            }
        }
    }
]);
// ---- cosmetics/packs/boots-base.js
// Base boots (the originals). Most boots only need colors: [body, sole].
Cosmetics.define({ pack: 'boots-base', category: 'boots', author: 'core' }, (u) => [
    { id: 'none',   name: 'None' },
    { id: 'cleats', name: 'Cleats',     colors: ['#dfe6e9', '#2d3436'] },
    { id: 'sneaks', name: 'Sneakers',   colors: ['#ecf0f1', '#e74c3c'] },
    { id: 'rain',   name: 'Rain Boots', colors: ['#f1c40f', '#7f6000'] },
    {
        id: 'rocket', name: 'Rocket Boots', colors: ['#e84393', '#ffeaa7'], anim: true, rarity: 'rare',
        under(g, c, x) {   // exhaust flame under each foot
            const r = c.r, flick = Math.sin(c.t * 0.03 + x) * 0.08 * r;
            u.poly(g, [[x - 0.12 * r, 1.9 * r], [x + 0.12 * r, 1.9 * r], [x, 2.25 * r + flick]], '#ff7675');
        }
    },
    { id: 'gold',   name: 'Gold Boots', colors: ['#f9ca24', '#a67c00'], rarity: 'epic' }
]);
// ---- cosmetics/packs/acc-base.js
// Base accessories (the originals). Drawn over the face, after the eyes.
Cosmetics.define({ pack: 'acc-base', category: 'acc', author: 'core' }, (u) => [
    { id: 'none', name: 'None' },
    {
        id: 'shades', name: 'Shades',
        draw(g, c) {
            const e = u.eyes(c);
            u.circle(g, e.x, e.y, 10, '#111111');
            u.circle(g, e.other, e.y, 10, '#111111');
            u.line(g, [[e.other, e.y], [e.x, e.y]], '#111111', 3, 'butt');
        }
    },
    {
        id: 'mustache', name: 'Mustache',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.22 * r, 0.12 * r, 0.3 * r, 0.1 * r, 0.35, '#3d2314');
            u.ellipse(g, 0.22 * r, 0.12 * r, 0.3 * r, 0.1 * r, -0.35, '#3d2314');
        }
    },
    {
        id: 'bowtie', name: 'Bow Tie',
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[0, 0.95 * r], [-0.3 * r, 0.75 * r], [-0.3 * r, 1.15 * r]], '#e74c3c');
            u.poly(g, [[0, 0.95 * r], [0.3 * r, 0.75 * r], [0.3 * r, 1.15 * r]], '#e74c3c');
            u.circle(g, 0, 0.95 * r, 0.09 * r, '#c0392b');
        }
    },
    {
        id: 'scarf', name: 'Scarf', anim: true,
        draw(g, c) {
            const r = c.r, look = c.look;
            g.fillStyle = '#e17055';
            g.fillRect(-1.0 * r, -0.2 * r, 2.0 * r, 0.22 * r);
            u.poly(g, [[look * 0.35 * r, 0.02 * r], [look * 0.7 * r, 0.02 * r], [look * 0.6 * r, 0.9 * r + Math.sin(c.t * 0.008) * 3], [look * 0.3 * r, 0.8 * r]], '#e17055');
        }
    },
    {
        id: 'medal', name: 'Medal', rarity: 'rare',
        draw(g, c) {
            const r = c.r, look = c.look;
            u.line(g, [[-0.3 * r, 0.1 * r], [look * 0.4 * r, 0.6 * r]], '#2980b9', 3, 'butt');
            u.circle(g, look * 0.4 * r, 0.7 * r, 0.2 * r, '#f1c40f', '#b7950b', 2);
        }
    }
]);
// ---- cosmetics/packs/ball-base.js
// Base balls (the originals).
// trail: "r,g,b" of the motion trail. goal: confetti colours when it scores.
// fx: a preset ('fire', 'sparkle', 'smoke') or an emitter object.
Cosmetics.define({ pack: 'ball-base', category: 'ball', author: 'core' }, (u) => [
    {
        id: 'classic', name: 'Classic', trail: '255,255,255',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff');
            g.strokeStyle = '#2c3e50'; g.lineWidth = 2;
            for (let i = 0; i < 5; i++) {
                g.beginPath(); g.arc(0, 0, r, (i * Math.PI) / 2.5, ((i + 0.5) * Math.PI) / 2.5); g.lineTo(0, 0); g.stroke();
            }
        }
    },
    {
        id: 'beach', name: 'Beach', trail: '255,209,102',
        draw(g, c) {
            const r = c.r, cols = ['#ff5252', '#ffffff', '#ffd740', '#ffffff', '#40c4ff', '#ffffff'];
            for (let i = 0; i < 6; i++) { g.fillStyle = cols[i]; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, (i * Math.PI) / 3, ((i + 1) * Math.PI) / 3); g.closePath(); g.fill(); }
            u.circle(g, 0, 0, r * 0.25, '#fff');
            u.circle(g, 0, 0, r, null, 'rgba(0,0,0,0.2)', 1.5);
        }
    },
    {
        id: 'fire', name: 'Fireball', trail: '255,120,40', fx: 'fire', rarity: 'rare',
        draw(g, c) {
            const r = c.r;
            g.shadowBlur = 18; g.shadowColor = '#ff7b00';
            u.circle(g, 0, 0, r, u.radial(g, -r * 0.3, -r * 0.3, 1, 0, 0, r, ['#fff3b0', '#ffb703', '#fb5607']));
            g.shadowBlur = 0;
            g.strokeStyle = 'rgba(150,40,0,0.5)'; g.lineWidth = 2;
            for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(0, 0, r * 0.6, i * 2.1, i * 2.1 + 1); g.stroke(); }
        }
    },
    {
        id: 'neon', name: 'Neon', trail: '0,255,200',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#0d0d1a');
            g.shadowBlur = 14; g.shadowColor = '#00ffc8';
            u.circle(g, 0, 0, r - 1, null, '#00ffc8', 2.5);
            const pts = [];
            for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; pts.push([Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45]); }
            u.poly(g, pts, null, '#00ffc8', 2.5);
        }
    },
    {
        id: 'eight', name: '8-Ball', trail: '180,180,200',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#111');
            u.circle(g, 0, 0, r * 0.5, '#fff');
            g.fillStyle = '#111'; g.font = `bold ${Math.round(r * 0.75)}px Segoe UI, Roboto, sans-serif`;
            g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('8', 0, 1);
            u.ellipse(g, -r * 0.4, -r * 0.5, r * 0.25, r * 0.12, -0.6, 'rgba(255,255,255,0.25)');
        }
    },
    {
        id: 'ball_ice', name: 'Ice', trail: '170,235,255', goal: ['#a8e6ff', '#ffffff', '#5bc0eb'], fx: 'sparkle',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -r * 0.3, -r * 0.35, 1, 0, 0, r, [[0, '#ffffff'], [0.6, '#bfe9ff'], [1, '#5bc0eb']]));
            for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; u.line(g, [[0, 0], [Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9]], 'rgba(255,255,255,0.8)', 1.5, 'butt'); }
            u.circle(g, 0, 0, r, null, 'rgba(40,120,170,0.5)', 1.5);
        }
    },
    {
        id: 'ball_galaxy', name: 'Starfield', trail: '160,90,255', goal: ['#a078ff', '#ffffff', '#3d1d7a'], fx: 'sparkle', rarity: 'rare',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -r * 0.3, -r * 0.3, 1, 0, 0, r, ['#6a4cc4', '#14063a']));
            for (const [sx, sy, sr] of [[-0.4, -0.2, 1.6], [0.3, -0.5, 1.2], [0.1, 0.4, 1.8], [-0.5, 0.45, 1.1], [0.55, 0.15, 1.4], [0, -0.1, 1]]) u.circle(g, sx * r, sy * r, sr, '#ffffff');
            u.circle(g, 0, 0, r - 1, null, 'rgba(200,170,255,0.5)', 1.5);
        }
    },
    {
        id: 'ball_candy', name: 'Candy', trail: '255,120,200', goal: ['#ff78c8', '#ffffff', '#ffd1ec'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff');
            g.fillStyle = '#ff5fa2';
            for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, i * Math.PI / 2, i * Math.PI / 2 + Math.PI / 4); g.closePath(); g.fill(); }
            u.circle(g, 0, 0, r, null, 'rgba(120,20,70,0.35)', 1.5);
        }
    },
    {
        id: 'ball_melon', name: 'Watermelon', trail: '255,80,110', goal: ['#3ddc84', '#ff5068', '#1b1b1b'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#2e9e4f');
            u.circle(g, 0, 0, r * 0.82, '#e8ffe0');
            u.circle(g, 0, 0, r * 0.74, '#ff4d5e');
            for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 + 0.2, d = r * 0.42; u.ellipse(g, Math.cos(a) * d, Math.sin(a) * d, 1.8, 3.2, a, '#1b1b1b'); }
        }
    },
    {
        id: 'ball_retro', name: 'Retro', trail: '255,160,0', goal: ['#ff9f1c', '#ffbf69', '#2b2118'], fx: 'smoke',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffbf69');
            g.fillStyle = '#2b2118';
            for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, i * 2.09 + 0.3, i * 2.09 + 0.9); g.closePath(); g.fill(); }
            u.circle(g, 0, 0, r, null, 'rgba(0,0,0,0.3)', 1.5);
        }
    },
    {
        id: 'ball_disco', name: 'Disco', trail: '220,220,255', goal: ['#ffffff', '#c0c0ff', '#ff6fd8', '#6fe7ff'], fx: 'sparkle', rarity: 'epic',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#c9c9dc');
            for (const [tx, ty, col] of [[-0.45, -0.2, '#ffffff'], [0.2, -0.45, '#9fd8ff'], [0.4, 0.2, '#ffffff'], [-0.2, 0.4, '#ff9ee6'], [-0.5, 0.5, '#9fd8ff']]) {
                g.fillStyle = col; g.fillRect(tx * r - r * 0.18, ty * r - r * 0.18, r * 0.36, r * 0.36);
            }
            u.ellipse(g, -r * 0.35, -r * 0.5, r * 0.22, r * 0.1, -0.6, 'rgba(255,255,255,0.7)');
            u.circle(g, 0, 0, r, null, 'rgba(40,40,70,0.4)', 1.5);
        }
    },
    {
        id: 'ball_bubble', name: 'Bubble', trail: '120,200,255', goal: ['#9ad8ff', '#e8f7ff', '#4aa8e8'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -r * 0.35, -r * 0.35, 1, 0, 0, r, ['rgba(255,255,255,0.95)', 'rgba(120,200,255,0.45)', 'rgba(60,150,230,0.6)']));
            u.circle(g, 0, 0, r - 0.5, null, 'rgba(40,120,200,0.6)', 1.5);
            u.ellipse(g, -r * 0.4, -r * 0.45, r * 0.22, r * 0.12, -0.7, 'rgba(255,255,255,0.9)');
        }
    },
    {
        id: 'ball_gold', name: 'Solid Gold', trail: '255,215,0', goal: ['#ffd700', '#fff3a3', '#b8860b'], fx: 'sparkle', rarity: 'legendary',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -r * 0.3, -r * 0.3, 1, 0, 0, r, ['#fff8c4', '#ffd700', '#b8860b']));
            for (const k of [0.65, 0.3, 1]) u.circle(g, 0, 0, r * k, null, 'rgba(120,80,0,0.55)', 1.5);
        }
    },
    {
        id: 'ball_rainbow', name: 'Rainbow', trail: '255,100,255', goal: ['#ff4d4d', '#ffd23f', '#3ddc84', '#4cc9f0', '#b185ff'],
        draw(g, c) {
            const r = c.r, cols = ['#ff4d4d', '#ffd23f', '#3ddc84', '#4cc9f0', '#b185ff', '#ff6fd8'];
            for (let i = 0; i < 6; i++) { g.fillStyle = cols[i]; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, (i * Math.PI) / 3, ((i + 1) * Math.PI) / 3); g.closePath(); g.fill(); }
            u.circle(g, 0, 0, r * 0.22, '#ffffff');
            u.circle(g, 0, 0, r, null, 'rgba(0,0,0,0.25)', 1.5);
        }
    },
    {
        id: 'ball_pixel', name: 'Pixel', trail: '120,255,120', goal: ['#78ff78', '#ffffff', '#000000'], fx: 'smoke',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#1d3b2a');
            u.clipDisc(g, c, () => {
                const px = Math.max(3, r * 0.42);
                g.fillStyle = '#78ff78';
                for (let y = -r; y < r; y += px) for (let x = -r; x < r; x += px) if (((Math.floor(x / px) + Math.floor(y / px)) & 1) === 0) g.fillRect(x, y, px, px);
            });
            u.circle(g, 0, 0, r - 1, null, '#000', 2);
        }
    }
]);
// ---- cosmetics/packs/arena-base.js
// Base arenas (data only; the game paints them in buildBackground).
Cosmetics.define({ pack: 'arena-base', category: 'arena', author: 'core' }, () => [
    { id: 'night',  name: 'Night Stadium', sky: ['#1e272e', '#0f1418'],            ground: 'grass', grass: ['#27ae60', '#229954'], line: 'rgba(255,255,255,0.3)', net: 'rgba(255,255,255,0.16)', post: '#ecf0f1' },
    { id: 'sunset', name: 'Sunset Park',   sky: ['#2c1a4a', '#c0426b', '#ff9a5a'], ground: 'grass', grass: ['#3fa34d', '#37944a'], line: 'rgba(255,255,255,0.35)', net: 'rgba(255,255,255,0.2)', post: '#fff4e6' },
    { id: 'neon',   name: 'Neon Grid',     sky: ['#07011a', '#1a0638', '#3a0a5c'], ground: 'neon',  line: '#ff2bd6', net: 'rgba(0,240,255,0.25)', post: '#00f0ff' },
    { id: 'beach',  name: 'Beach',         sky: ['#5ec8f2', '#bfeaff'],            ground: 'sand',  line: 'rgba(255,255,255,0.55)', net: 'rgba(255,255,255,0.35)', post: '#ffffff' }
]);
// ---- cosmetics/packs/acc-c-arcane.js
Cosmetics.define({ pack: 'acc-c-arcane', category: 'acc', author: 'helper' }, (u) => [
    {
        id: 'arcane_wand', name: 'Magic Wand', rarity: 'common', tags: ['magic', 'fantasy'],
        draw(g, c) {
            const r = c.r; const cx = 1.3 * r * c.look;
            u.line(g, [[cx, 1.3 * r], [cx - 0.2 * r * c.look, -0.6 * r]], '#5b3a1a', 5, 'round');
            u.star(g, cx, -0.9 * r, 0.32 * r, 0.14 * r, 5, '#fde047', '#713f12', 2);
        }
    },
    {
        id: 'arcane_amulet', name: 'Moon Amulet', rarity: 'common', tags: ['magic', 'jewel'],
        draw(g, c) {
            const r = c.r; const R = 0.3 * r;
            u.line(g, [[-0.55 * r, 0.1 * r], [0, 0.6 * r], [0.55 * r, 0.1 * r]], '#713f12', 2.5, 'round');
            g.beginPath();
            g.arc(0, 0.9 * r, R, Math.PI * 0.4, Math.PI * 1.6, false);
            g.arc(0.14 * r, 0.9 * r, R * 0.85, Math.PI * 1.5, Math.PI * 0.5, true);
            g.closePath();
            g.fillStyle = '#fde047'; g.fill();
            g.strokeStyle = '#713f12'; g.lineWidth = 2; g.stroke();
        }
    },
    {
        id: 'arcane_cloak', name: 'Wizard Cloak', rarity: 'common', tags: ['magic', 'clothing'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-1.05 * r, 0.3 * r], [1.05 * r, 0.3 * r], [1.25 * r, 1.1 * r], [0, 1.35 * r], [-1.25 * r, 1.1 * r]], '#7e22ce', '#3b0764', 2.5);
            u.line(g, [[-0.9 * r, 0.55 * r], [0.9 * r, 0.55 * r]], '#a855f7', 2);
            u.circle(g, 0, 0.42 * r, 0.17 * r, '#facc15', '#713f12', 2);
        }
    },
    {
        id: 'arcane_book', name: 'Spell Book', rarity: 'common', tags: ['magic', 'book'],
        draw(g, c) {
            const r = c.r; const cx = 1.3 * r * c.look;
            u.rect(g, cx - 0.35 * r, 0.1 * r, 0.7 * r, 0.95 * r, '#8d4e1f', '#3b1f0b', 2);
            u.rect(g, cx - 0.28 * r, 0.2 * r, 0.56 * r, 0.75 * r, '#f5e6c8', null, 0);
            u.star(g, cx, 0.5 * r, 0.2 * r, 0.09 * r, 5, '#facc15', '#713f12', 1.5);
        }
    },
    {
        id: 'arcane_potion', name: 'Potion Flask', rarity: 'common', tags: ['magic', 'potion'],
        draw(g, c) {
            const r = c.r; const cx = 1.3 * r * c.look;
            u.rect(g, cx - 0.1 * r, 0.1 * r, 0.2 * r, 0.3 * r, '#e5e7eb', '#374151', 2);
            u.rect(g, cx - 0.13 * r, -0.05 * r, 0.26 * r, 0.12 * r, '#92400e', '#3b1f0b', 1.5);
            u.circle(g, cx, 0.8 * r, 0.32 * r, u.radial(g, cx, 0.8 * r, 0.05 * r, cx, 0.8 * r, 0.32 * r, ['#bbf7d0', '#15803d']), '#14532d', 2);
            u.circle(g, cx - 0.1 * r, 0.7 * r, 0.07 * r, '#dcfce7', null, 0);
            u.circle(g, cx + 0.12 * r, 0.9 * r, 0.05 * r, '#dcfce7', null, 0);
        }
    },
    {
        id: 'arcane_wings', name: 'Fairy Wings', rarity: 'common', tags: ['magic', 'wings'],
        draw(g, c) {
            const r = c.r; const b = -c.look;
            const k = -c.look;
            u.poly(g, [[k * 0.8 * r, 0.1 * r], [k * 1.7 * r, -0.9 * r], [k * 1.9 * r, 0.1 * r], [k * 1.2 * r, 0.7 * r]], 'rgba(186,230,253,0.85)', '#0e7490', 2.5);
            u.poly(g, [[k * 0.8 * r, 0.5 * r], [k * 1.6 * r, 0.6 * r], [k * 1.4 * r, 1.4 * r], [k * 0.8 * r, 1.0 * r]], 'rgba(216,180,254,0.85)', '#6b21a8', 2.5);
        }
    },
    {
        id: 'arcane_orb', name: 'Crystal Orb', rarity: 'rare', tags: ['magic', 'crystal'],
        draw(g, c) {
            const r = c.r; const cx = 1.3 * r * c.look; const cy = 1.0 * r;
            u.rect(g, cx - 0.2 * r, cy + 0.3 * r, 0.4 * r, 0.12 * r, '#5b3a1a', '#2e1a0a', 2);
            u.circle(g, cx, cy, 0.34 * r, u.radial(g, cx - 0.1 * r, cy - 0.1 * r, 0.02 * r, cx, cy, 0.34 * r, ['#f5d0fe', '#7e22ce']), '#3b0764', 2.5);
            u.circle(g, cx - 0.12 * r, cy - 0.12 * r, 0.07 * r, 'rgba(255,255,255,0.8)', null, 0);
        }
    },
    {
        id: 'arcane_rune', name: 'Rune Brand', rarity: 'rare', tags: ['magic', 'rune'],
        draw(g, c) {
            const r = c.r;
            g.save();
            g.shadowColor = '#38bdf8'; g.shadowBlur = 14;
            u.circle(g, 0, 0.9 * r, 0.42 * r, 'rgba(14,30,100,0.55)', '#e0f2fe', 3);
            u.line(g, [[-0.28 * r, 0.6 * r], [0, 1.2 * r], [0.28 * r, 0.6 * r]], '#e0f2fe', 4, 'round');
            u.line(g, [[0, 1.2 * r], [0, 1.6 * r]], '#e0f2fe', 4, 'round');
            u.line(g, [[-0.16 * r, 1.4 * r], [0.16 * r, 1.4 * r]], '#e0f2fe', 4, 'round');
            g.restore();
        }
    },
    {
        id: 'arcane_staff', name: 'Dragon Staff', rarity: 'epic', tags: ['magic', 'staff'],
        draw(g, c) {
            const r = c.r; const cx = 1.4 * r * c.look;
            u.line(g, [[cx, 1.9 * r], [cx, -1.0 * r]], '#5b3a1a', 6, 'round');
            u.poly(g, [[cx - 0.14 * r, -0.9 * r], [cx + 0.14 * r, -0.9 * r], [cx + 0.1 * r, -0.6 * r], [cx - 0.1 * r, -0.6 * r]], '#facc15', '#713f12', 1.5);
            u.circle(g, cx, -1.2 * r, 0.22 * r, u.radial(g, cx - 0.06 * r, -1.26 * r, 0.02 * r, cx, -1.2 * r, 0.22 * r, ['#fca5a5', '#b91c1c']), '#7f1d1d', 2.5);
        }
    },
    {
        id: 'arcane_ring', name: 'Rune Ring', rarity: 'legendary', tags: ['magic', 'rune', 'animated'], anim: true,
        draw(g, c) {
            const r = c.r;
            const a = c.t / 600;
            u.ellipse(g, 0, 0.9 * r, 1.45 * r, 0.45 * r, 0, null, 'rgba(192,132,252,0.6)', 6);
            u.ellipse(g, 0, 0.9 * r, 1.45 * r, 0.45 * r, 0, null, '#e9d5ff', 2.5);
            for (let i = 0; i < 2; i++) {
                const t = a + i * Math.PI;
                const px = Math.cos(t) * 1.45 * r;
                const py = 0.9 * r + Math.sin(t) * 0.45 * r;
                u.circle(g, px, py, 0.16 * r, 'rgba(240,171,252,0.5)', null, 0);
                u.circle(g, px, py, 0.1 * r, '#f0abfc', '#581c87', 2);
            }
        }
    },
]);
// ---- cosmetics/packs/acc-c-glam.js
Cosmetics.define({ pack: 'acc-c-glam', category: 'acc', author: 'helper' }, (u) => [
    {
        id: 'glam_chain', name: 'Gold Chain', rarity: 'common', tags: ['glam', 'bling'],
        draw(g, c) {
            const r = c.r;
            for (let i = 0; i < 12; i++) {
                const t = i / 11;
                const x = -0.9 * r + 1.8 * r * t;
                const y = 0.5 * r + Math.sin(Math.PI * t) * 0.7 * r;
                u.circle(g, x, y, 0.1 * r, null, '#d4af37', 3);
            }
        }
    },
    {
        id: 'glam_heartshades', name: 'Heart Shades', rarity: 'rare', tags: ['glam', 'eyewear'],
        draw(g, c) {
            const r = c.r;
            const heart = (cx, cy, s) => {
                g.beginPath();
                g.moveTo(cx, cy + s * 0.35);
                g.bezierCurveTo(cx - s * 1.1, cy - s * 0.3, cx - s * 0.5, cy - s * 1.0, cx, cy - s * 0.4);
                g.bezierCurveTo(cx + s * 0.5, cy - s * 1.0, cx + s * 1.1, cy - s * 0.3, cx, cy + s * 0.35);
                g.closePath();
                g.fillStyle = '#ff5fa2';
                g.fill();
                g.strokeStyle = '#8a1f4f';
                g.lineWidth = 2;
                g.stroke();
            };
            u.line(g, [[-0.12 * r, -0.5 * r], [0.12 * r, -0.5 * r]], '#8a1f4f', 2.5);
            heart(-0.4 * r, -0.35 * r, 0.32 * r);
            heart(0.4 * r, -0.35 * r, 0.32 * r);
        }
    },
    {
        id: 'glam_bowtie_dot', name: 'Polka Bow', rarity: 'common', tags: ['party', 'bow'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.08 * r, 0.6 * r], [-0.75 * r, 0.35 * r], [-0.75 * r, 0.85 * r]], '#dc2626', '#7f1d1d', 1.5);
            u.poly(g, [[0.08 * r, 0.6 * r], [0.75 * r, 0.35 * r], [0.75 * r, 0.85 * r]], '#dc2626', '#7f1d1d', 1.5);
            u.rect(g, -0.1 * r, 0.48 * r, 0.2 * r, 0.24 * r, '#b91c1c', '#7f1d1d', 1.5);
            u.circle(g, -0.45 * r, 0.5 * r, 0.07 * r, '#ffffff');
            u.circle(g, -0.45 * r, 0.72 * r, 0.07 * r, '#ffffff');
            u.circle(g, 0.45 * r, 0.5 * r, 0.07 * r, '#ffffff');
            u.circle(g, 0.45 * r, 0.72 * r, 0.07 * r, '#ffffff');
        }
    },
    {
        id: 'glam_pearls', name: 'Pearl String', rarity: 'common', tags: ['glam', 'neck'],
        draw(g, c) {
            const r = c.r;
            const pts = [];
            for (let i = 0; i < 9; i++) {
                const t = i / 8;
                pts.push([-0.85 * r + 1.7 * r * t, 0.1 * r + Math.sin(Math.PI * t) * 0.5 * r]);
            }
            u.line(g, pts, '#c9c3b5', 1.5);
            for (const p of pts) {
                u.circle(g, p[0], p[1], 0.1 * r, '#fdfcf7', '#b8b3a6', 1);
            }
        }
    },
    {
        id: 'glam_tie', name: 'Power Tie', rarity: 'common', tags: ['office', 'tie'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.15 * r, 0.5 * r], [0.15 * r, 0.5 * r], [0.25 * r, 0.6 * r], [0.2 * r, 1.6 * r], [0, 1.8 * r], [-0.2 * r, 1.6 * r], [-0.25 * r, 0.6 * r]], c.team, '#222222', 1.5);
            u.line(g, [[-0.22 * r, 1.0 * r], [0.22 * r, 1.1 * r]], '#ffffff', 3);
            u.poly(g, [[-0.18 * r, 0.45 * r], [0.18 * r, 0.45 * r], [0.14 * r, 0.72 * r], [-0.14 * r, 0.72 * r]], c.team, '#222222', 1.5);
        }
    },
    {
        id: 'glam_cape', name: 'Hero Cape', rarity: 'common', tags: ['hero', 'cape'],
        draw(g, c) {
            const r = c.r;
            const b = -c.look;
            u.poly(g, [[b * 0.2 * r, -0.6 * r], [b * 0.9 * r, -0.1 * r], [b * 1.5 * r, 1.6 * r], [b * 0.7 * r, 1.9 * r], [b * 0.2 * r, 0.9 * r]], c.team, 'rgba(0,0,0,0.3)', 1.5);
        }
    },
    {
        id: 'glam_monoc', name: 'Gem Monocle', rarity: 'common', tags: ['fancy', 'eyewear'],
        draw(g, c) {
            const r = c.r;
            const e = u.eyes(c);
            u.circle(g, e.x, e.y, 0.35 * r, null, '#d4af37', 2.5);
            u.line(g, [[e.x, e.y + 0.35 * r], [e.x + 0.12 * r * c.look, 0.6 * r]], '#d4af37', 1.5);
            u.circle(g, e.x, e.y - 0.35 * r, 0.08 * r, '#2563eb', '#1e3a8a', 1);
        }
    },
    {
        id: 'glam_sash', name: 'Winner Sash', rarity: 'common', tags: ['winner', 'sash'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.95 * r, 0.1 * r], [-0.7 * r, 0.0 * r], [0.95 * r, 1.55 * r], [0.75 * r, 1.8 * r]], '#d4af37', '#8a6d12', 2);
        }
    },
    {
        id: 'glam_diamond', name: 'Diamond Pendant', rarity: 'epic', tags: ['glam', 'jewel'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.8 * r, 0.25 * r], [0, 0.85 * r], [0.8 * r, 0.25 * r]], '#d4af37', 2.5);
            u.poly(g, [[0, 0.85 * r], [0.3 * r, 1.1 * r], [0, 1.55 * r], [-0.3 * r, 1.1 * r]],
                u.linear(g, -0.3 * r, 0.85 * r, 0.3 * r, 1.55 * r, ['#e0f7ff', '#38bdf8', '#0ea5e9']), '#0369a1', 1.5);
            u.line(g, [[-0.3 * r, 1.1 * r], [0.3 * r, 1.1 * r]], '#bae6fd', 1.5);
            u.line(g, [[-0.12 * r, 1.1 * r], [0, 0.85 * r], [0.12 * r, 1.1 * r]], '#bae6fd', 1.5);
            u.star(g, 0.3 * r, 0.9 * r, 0.14 * r, 0.04 * r, 4, '#ffffff', null);
            u.star(g, -0.35 * r, 1.45 * r, 0.09 * r, 0.03 * r, 4, '#ffffff', null);
        }
    },
    {
        id: 'glam_aura', name: 'Star Aura', rarity: 'legendary', tags: ['magic', 'stars'], anim: true,
        draw(g, c) {
            const r = c.r;
            for (let i = 0; i < 6; i++) {
                const a = c.t / 1000 * 0.8 + i * Math.PI / 3;
                const x = Math.cos(a) * 1.3 * r;
                const y = 0.25 * r + Math.sin(a) * 0.85 * r;
                const size = (0.11 + 0.04 * Math.sin(c.t / 200 + i)) * r;
                u.star(g, x, y, size, size * 0.45, 5, '#fcd34d', '#b45309', 1);
            }
        }
    },
]);
// ---- cosmetics/packs/acc-c-jungle.js
Cosmetics.define({ pack: 'acc-c-jungle', category: 'acc', author: 'helper' }, (u) => [
    {
        id: 'jungle_vine', name: 'Vine Wrap', rarity: 'common', tags: ['jungle', 'nature'],
        draw(g, c) {
            const r = c.r;
            const pts = [];
            for (let i = 0; i <= 8; i++) {
                const t = i / 8;
                pts.push([(-0.9 + 1.8 * t) * r, (0.5 + 1.1 * t) * r]);
            }
            u.line(g, pts, '#1b3d1f', 0.3 * r, 'round');
            u.line(g, pts, '#4caf50', 0.18 * r, 'round');
            for (const i of [1, 3, 5, 7]) {
                const p = pts[i];
                u.ellipse(g, p[0] + 0.14 * r, p[1] - 0.12 * r, 0.2 * r, 0.1 * r, -0.6, '#66bb6a', '#1b3d1f', 2);
                u.ellipse(g, p[0] - 0.14 * r, p[1] + 0.12 * r, 0.2 * r, 0.1 * r, 2.5, '#43a047', '#1b3d1f', 2);
            }
        }
    },
    {
        id: 'jungle_feather', name: 'Tribal Feather', rarity: 'common', tags: ['tribal', 'jungle'],
        draw(g, c) {
            const r = c.r;
            const fx = 1.1 * r * c.look;
            u.ellipse(g, fx, -0.2 * r, 0.14 * r, 0.5 * r, 0.3 * c.look, '#ff7043', '#3e2723', 2);
            u.ellipse(g, fx - 0.2 * r * c.look, 0.0 * r, 0.12 * r, 0.42 * r, 0.1 * c.look, '#ffca28', '#3e2723', 2);
            u.line(g, [[fx, -0.6 * r], [fx, 0.3 * r]], '#3e2723', 2, 'round');
        }
    },
    {
        id: 'jungle_warpaint', name: 'War Paint', rarity: 'common', tags: ['tribal', 'war'],
        draw(g, c) {
            const r = c.r;
            const cols = ['#e53935', '#fdd835', '#1e88e5'];
            for (let i = 0; i < 3; i++) {
                const y0 = (0.0 + i * 0.18) * r;
                u.line(g, [[0.2 * r * c.look, y0], [0.75 * r * c.look, y0 + 0.22 * r]], cols[i], 0.14 * r, 'round');
            }
        }
    },
    {
        id: 'jungle_tooth', name: 'Tooth Necklace', rarity: 'common', tags: ['tribal', 'jungle'],
        draw(g, c) {
            const r = c.r;
            const arc = (t) => [(-0.9 + 1.8 * t) * r, 0.45 * r + Math.sin(Math.PI * t) * 0.35 * r];
            const cord = [];
            for (let i = 0; i <= 12; i++) cord.push(arc(i / 12));
            u.line(g, cord, '#5d4037', 0.1 * r, 'round');
            for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
                const p = arc(t);
                u.poly(g, [[p[0] - 0.15 * r, p[1]], [p[0] + 0.15 * r, p[1]], [p[0], p[1] + 0.36 * r]], '#fff8e1', '#333', 2);
            }
        }
    },
    {
        id: 'jungle_butterfly', name: 'Butterfly', rarity: 'common', tags: ['nature', 'jungle'],
        draw(g, c) {
            const r = c.r;
            const x = 0.9 * r * c.look;
            const y = 0.2 * r;
            u.ellipse(g, x + 0.2 * r * c.look, y - 0.12 * r, 0.24 * r, 0.2 * r, -0.4, '#ab47bc', '#2a1030', 2);
            u.ellipse(g, x + 0.16 * r * c.look, y + 0.16 * r, 0.18 * r, 0.14 * r, 0.3, '#ffca28', '#2a1030', 2);
            u.line(g, [[x, y - 0.2 * r], [x - 0.08 * r * c.look, y - 0.4 * r]], '#2a1030', 2, 'round');
            u.rect(g, x - 0.05 * r, y - 0.22 * r, 0.1 * r, 0.52 * r, '#3e2723', '#2a1030', 1.5);
        }
    },
    {
        id: 'jungle_leafcape', name: 'Leaf Cape', rarity: 'common', tags: ['jungle', 'nature'],
        draw(g, c) {
            const r = c.r;
            const b = -c.look;
            const leaves = [[0.95, 0.6, 0.6], [1.3, 1.0, 0.9], [0.8, 1.3, 1.2]];
            for (const [dx, dy, rot] of leaves) {
                const x = dx * r * b;
                const y = dy * r;
                const a = rot * b;
                u.ellipse(g, x, y, 0.42 * r, 0.2 * r, a, '#43a047', '#1b3d1f', 2);
                u.line(g, [[x - 0.3 * r * b, y], [x + 0.3 * r * b, y]], '#1b3d1f', 1.5, 'round');
            }
        }
    },
    {
        id: 'jungle_parrot', name: 'Parrot Pal', rarity: 'rare', tags: ['jungle', 'bird'],
        draw(g, c) {
            const r = c.r;
            const bx = 1.1 * r * c.look;
            const by = 0.3 * r;
            u.ellipse(g, bx, by + 0.1 * r, 0.22 * r, 0.32 * r, 0, '#e53935', '#333', 2);
            u.ellipse(g, bx - 0.05 * r * c.look, by + 0.15 * r, 0.14 * r, 0.26 * r, 0.2 * c.look, '#1e88e5', '#333', 2);
            u.circle(g, bx + 0.05 * r * c.look, by - 0.25 * r, 0.2 * r, '#e53935', '#333', 2);
            u.poly(g, [[bx + 0.14 * r * c.look, by - 0.3 * r], [bx + 0.38 * r * c.look, by - 0.2 * r], [bx + 0.14 * r * c.look, by - 0.12 * r]], '#ffc107', '#333', 2);
        }
    },
    {
        id: 'jungle_mush', name: 'Mushroom Cap', rarity: 'rare', tags: ['jungle', 'fungus'],
        draw(g, c) {
            const r = c.r;
            const mx = -0.55 * r * c.look;
            const my = 0.55 * r;
            u.rect(g, mx - 0.1 * r, my, 0.2 * r, 0.3 * r, '#fff3e0', '#3e1a1a', 2);
            u.ellipse(g, mx, my, 0.3 * r, 0.22 * r, 0, '#e53935', '#3e1a1a', 2);
            u.circle(g, mx - 0.12 * r, my - 0.06 * r, 0.07 * r, '#ffffff', null);
            u.circle(g, mx + 0.12 * r, my - 0.08 * r, 0.07 * r, '#ffffff', null);
            u.circle(g, mx, my - 0.14 * r, 0.07 * r, '#ffffff', null);
        }
    },
    {
        id: 'jungle_firefly', name: 'Firefly Swarm', rarity: 'epic', tags: ['jungle', 'glow'], anim: true,
        draw(g, c) {
            const r = c.r;
            for (let i = 0; i < 5; i++) {
                const a = c.t / 1000 * 1.3 + i * (2 * Math.PI / 5);
                const fx = Math.cos(a) * 0.95 * r;
                const fy = 0.2 * r + Math.sin(a + i) * 0.8 * r;
                u.circle(g, fx, fy, 0.3 * r, u.radial(g, fx, fy, 0, fx, fy, 0.3 * r, ['rgba(255,235,59,0.9)', 'rgba(255,235,59,0)']), null);
                u.circle(g, fx, fy, 0.09 * r, '#fff176', '#5d4037', 1.5);
            }
        }
    },
    {
        id: 'jungle_spirit', name: 'Jungle Spirit', rarity: 'legendary', tags: ['jungle', 'spirit', 'glow'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0.2 * r, 1.2 * r, u.radial(g, 0, 0.2 * r, 0, 0, 0.2 * r, 1.2 * r, ['rgba(105,240,174,0.3)', 'rgba(105,240,174,0)']), null);
            for (let i = 0; i < 6; i++) {
                const a = c.t / 1000 * 0.9 + i * (Math.PI / 3);
                const x = Math.cos(a) * 1.2 * r;
                const y = 0.25 * r + Math.sin(a) * 1.0 * r;
                u.ellipse(g, x, y, 0.2 * r, 0.09 * r, a + Math.PI / 2, 'rgba(105,240,174,0.75)', '#1b5e20', 1.5);
            }
        }
    },
]);
// ---- cosmetics/packs/acc-c-ocean.js
Cosmetics.define({ pack: 'acc-c-ocean', category: 'acc', author: 'helper' }, (u) => [
    {
        id: 'ocean_snorkel', name: 'Snorkel Mask', rarity: 'common', tags: ['ocean', 'beach', 'eyewear'],
        draw(g, c) {
            const r = c.r;
            const ex = 0.4 * r, ey = -0.4 * r, rr = 0.3 * r;
            // goggle lenses over both eyes
            u.circle(g, -ex, ey, rr, 'rgba(56,189,248,0.35)', '#0f172a', 2.5);
            u.circle(g, ex, ey, rr, 'rgba(56,189,248,0.35)', '#0f172a', 2.5);
            // bridge between lenses
            u.line(g, [[-ex + rr, ey], [ex - rr, ey]], '#0f172a', 2.5, 'round');
            // curved snorkel tube on the side the player faces
            u.line(g, [[0.85 * r * c.look, -0.2 * r], [1.2 * r * c.look, -0.9 * r], [1.05 * r * c.look, -1.3 * r], [0.8 * r * c.look, -1.35 * r]], '#ef4444', 4, 'round');
        }
    },
    {
        id: 'ocean_shell', name: 'Shell Necklace', rarity: 'common', tags: ['ocean', 'beach', 'necklace'],
        draw(g, c) {
            const r = c.r;
            // string of small shells sagging across the chest
            u.line(g, [[-0.9 * r, 0.45 * r], [0, 0.7 * r], [0.9 * r, 0.45 * r]], '#a16207', 1.5, 'round');
            const xs = [-0.8, -0.5, -0.2, 0.2, 0.5, 0.8];
            for (let i = 0; i < xs.length; i++) {
                const x = xs[i] * r;
                const y = (0.45 + 0.25 * (1 - (xs[i] / 0.9) * (xs[i] / 0.9))) * r;
                u.circle(g, x, y, 0.1 * r, i % 2 ? '#ffffff' : '#fbcfe8', '#f9a8d4', 1.5);
            }
        }
    },
    {
        id: 'ocean_lei', name: 'Flower Lei', rarity: 'common', tags: ['ocean', 'beach', 'flowers'],
        draw(g, c) {
            const r = c.r;
            // green string of the lei around the neck
            u.ellipse(g, 0, 0.5 * r, 0.85 * r, 0.22 * r, 0, null, '#65a30d', 2);
            const cols = ['#f43f5e', '#facc15', '#a855f7', '#fb923c', '#ec4899'];
            for (let i = 0; i < 10; i++) {
                const a = i * Math.PI * 2 / 10;
                const x = Math.cos(a) * 0.85 * r;
                const y = 0.5 * r + Math.sin(a) * 0.22 * r;
                u.circle(g, x, y, 0.11 * r, cols[i % cols.length], '#9f1239', 1);
            }
        }
    },
    {
        id: 'ocean_lifering', name: 'Life Ring', rarity: 'common', tags: ['ocean', 'beach', 'float'],
        draw(g, c) {
            const r = c.r;
            // red ring
            u.ellipse(g, 0, 1.0 * r, 1.3 * r, 0.45 * r, 0, null, '#dc2626', 0.3 * r);
            // white stripes over the red ring
            g.save();
            g.setLineDash([0.45 * r, 0.45 * r]);
            u.ellipse(g, 0, 1.0 * r, 1.3 * r, 0.45 * r, 0, null, '#ffffff', 0.3 * r);
            g.restore();
            u.ellipse(g, 0, 1.0 * r, 1.3 * r, 0.45 * r, 0, null, '#7f1d1d', 1);
        }
    },
    {
        id: 'ocean_starfish', name: 'Starfish Pin', rarity: 'common', tags: ['ocean', 'beach', 'pin'],
        draw(g, c) {
            const r = c.r;
            u.star(g, 0.5 * r * c.look, 0.95 * r, 0.24 * r, 0.11 * r, 5, '#fb923c', '#c2410c', 1.5);
        }
    },
    {
        id: 'ocean_pearl', name: 'Pearl Earring', rarity: 'common', tags: ['ocean', 'jewelry'],
        draw(g, c) {
            const r = c.r;
            const x = 1.0 * r * c.look;
            // hook/post line
            u.line(g, [[x, -0.1 * r], [x, 0.18 * r]], '#d4af37', 1.5, 'round');
            // glossy pearl
            const px = x, py = 0.3 * r, pr = 0.12 * r;
            u.circle(g, px, py, pr, u.radial(g, px - pr * 0.3, py - pr * 0.3, 1, px, py, pr, ['#ffffff', '#bae6fd']), '#7dd3fc', 1);
        }
    },
    {
        id: 'ocean_anchor', name: 'Anchor Charm', rarity: 'rare', tags: ['ocean', 'sailor', 'necklace'],
        draw(g, c) {
            const r = c.r;
            const navy = '#1e3a8a';
            // chain
            u.line(g, [[-0.6 * r, 0.2 * r], [0, 0.7 * r], [0.6 * r, 0.2 * r]], '#cbd5e1', 2.5, 'round');
            // anchor ring at top
            u.circle(g, 0, 0.8 * r, 0.1 * r, null, navy, 3);
            // shaft
            u.line(g, [[0, 0.9 * r], [0, 1.6 * r]], navy, 4, 'round');
            // crossbar
            u.line(g, [[-0.2 * r, 1.0 * r], [0.2 * r, 1.0 * r]], navy, 4, 'round');
            // curved flukes
            u.line(g, [[-0.4 * r, 1.15 * r], [-0.3 * r, 1.45 * r], [0, 1.6 * r], [0.3 * r, 1.45 * r], [0.4 * r, 1.15 * r]], navy, 4, 'round');
        }
    },
    {
        id: 'ocean_crab', name: 'Crab Buddy', rarity: 'rare', tags: ['ocean', 'beach', 'pet'],
        draw(g, c) {
            const r = c.r;
            const cx = 0.9 * r * c.look, cy = 0.3 * r;
            const red = '#dc2626', dark = '#7f1d1d';
            // legs
            u.line(g, [[cx - 0.15 * r, cy + 0.12 * r], [cx - 0.25 * r, cy + 0.3 * r]], dark, 2, 'round');
            u.line(g, [[cx + 0.15 * r, cy + 0.12 * r], [cx + 0.25 * r, cy + 0.3 * r]], dark, 2, 'round');
            // claws
            u.line(g, [[cx - 0.2 * r, cy - 0.02 * r], [cx - 0.3 * r, cy - 0.12 * r]], dark, 2.5, 'round');
            u.line(g, [[cx + 0.2 * r, cy - 0.02 * r], [cx + 0.3 * r, cy - 0.12 * r]], dark, 2.5, 'round');
            u.circle(g, cx - 0.32 * r, cy - 0.16 * r, 0.09 * r, red, dark, 1.5);
            u.circle(g, cx + 0.32 * r, cy - 0.16 * r, 0.09 * r, red, dark, 1.5);
            // body
            u.ellipse(g, cx, cy, 0.25 * r, 0.16 * r, 0, red, dark, 1.5);
            // eyes on stalks
            u.circle(g, cx - 0.08 * r, cy - 0.16 * r, 0.05 * r, '#ffffff', dark, 1);
            u.circle(g, cx + 0.08 * r, cy - 0.16 * r, 0.05 * r, '#ffffff', dark, 1);
        }
    },
    {
        id: 'ocean_trident', name: 'Trident', rarity: 'epic', tags: ['ocean', 'sea', 'weapon'],
        draw(g, c) {
            const r = c.r;
            const cx = 1.4 * r * c.look;
            const gold = '#facc15', dark = '#a16207';
            // shaft
            u.line(g, [[cx, 0.4 * r], [cx, 1.9 * r]], dark, 6, 'round');
            u.line(g, [[cx, 0.4 * r], [cx, 1.9 * r]], gold, 3, 'round');
            // three prongs
            u.line(g, [[cx - 0.22 * r, 0], [cx - 0.12 * r, 0.3 * r], [cx, 0.42 * r]], gold, 4, 'round');
            u.line(g, [[cx + 0.22 * r, 0], [cx + 0.12 * r, 0.3 * r], [cx, 0.42 * r]], gold, 4, 'round');
            u.line(g, [[cx, 0], [cx, 0.42 * r]], gold, 4, 'round');
            // crossguard
            u.line(g, [[cx - 0.2 * r, 0.55 * r], [cx + 0.2 * r, 0.55 * r]], dark, 3, 'round');
        }
    },
    {
        id: 'ocean_bubbles', name: 'Bubble Trail', rarity: 'legendary', tags: ['ocean', 'bubbles', 'animated'], anim: true,
        draw(g, c) {
            const r = c.r;
            const xs = [-1.35, -0.95, 0.95, 1.3, 1.5];
            const sizes = [0.12, 0.09, 0.11, 0.1, 0.08];
            for (let i = 0; i < xs.length; i++) {
                // each bubble rises on a repeating loop, staggered by index
                const ph = (c.t / 1800 + i * 0.2) % 1;
                const x = xs[i] * r;
                const y = (1.6 - ph * 2.6) * r;
                const br = sizes[i] * r;
                u.circle(g, x, y, br, 'rgba(125,211,252,0.35)', 'rgba(255,255,255,0.85)', 1.5);
                u.circle(g, x - br * 0.35, y - br * 0.35, br * 0.25, 'rgba(255,255,255,0.8)', null);
            }
        }
    },
]);
// ---- cosmetics/packs/acc-c-picnic.js
Cosmetics.define({ pack: 'acc-c-picnic', category: 'acc', author: 'helper' }, (u) => [
    {
        id: 'picnic_bib', name: 'Lobster Bib', rarity: 'common', tags: ['food', 'picnic'],
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            u.poly(g, [P(-0.55, 0.4), P(0.55, 0.4), P(0.7, 1.5), P(-0.7, 1.5)], '#ffffff', '#333333', 2);
            u.ellipse(g, 0, 0.95 * r, 0.3 * r, 0.25 * r, 0, '#e53935', '#333333', 2);
            u.circle(g, -0.36 * r, 0.72 * r, 0.12 * r, '#e53935', '#333333', 2);
            u.circle(g, 0.36 * r, 0.72 * r, 0.12 * r, '#e53935', '#333333', 2);
        }
    },
    {
        id: 'picnic_pizza', name: 'Pizza Slice', rarity: 'common', tags: ['food', 'picnic'],
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            u.poly(g, [P(1.0, 0.3), P(1.7, 0.3), P(1.35, 1.5)], '#ffc84a', '#333333', 2);
            u.line(g, [P(1.0, 0.3), P(1.7, 0.3)], '#c97a2b', 6, 'round');
            u.circle(g, 1.35 * r, 0.7 * r, 0.1 * r, '#c62828', '#333333', 1.5);
            u.circle(g, 1.25 * r, 1.1 * r, 0.09 * r, '#c62828', '#333333', 1.5);
        }
    },
    {
        id: 'picnic_burger', name: 'Burger Pin', rarity: 'common', tags: ['food', 'picnic'],
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            u.ellipse(g, 0, 0.5 * r, 0.6 * r, 0.28 * r, 0, '#e8a33d', '#333333', 2);
            u.circle(g, -0.25 * r, 0.42 * r, 0.05 * r, '#ffffff', null);
            u.circle(g, 0.05 * r, 0.36 * r, 0.05 * r, '#ffffff', null);
            u.circle(g, 0.3 * r, 0.44 * r, 0.05 * r, '#ffffff', null);
            u.poly(g, [P(-0.55, 0.72), P(0.55, 0.72), P(0.55, 0.84), P(-0.55, 0.84)], '#66bb6a', '#333333', 2);
            u.poly(g, [P(-0.5, 0.84), P(0.5, 0.84), P(0.5, 1.02), P(-0.5, 1.02)], '#6d4c41', '#333333', 2);
            u.poly(g, [P(-0.5, 1.02), P(0.5, 1.02), P(0.5, 1.12), P(-0.5, 1.12)], '#e53935', '#333333', 2);
            u.poly(g, [P(-0.6, 1.12), P(0.6, 1.12), P(0.5, 1.36), P(-0.5, 1.36)], '#e8a33d', '#333333', 2);
        }
    },
    {
        id: 'picnic_cone', name: 'Ice Cream Cone', rarity: 'common', tags: ['food', 'picnic'],
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            u.poly(g, [P(1.1, 0.3), P(1.5, 0.3), P(1.3, 1.5)], '#d4a056', '#333333', 2);
            u.line(g, [P(1.2, 0.6), P(1.4, 0.6)], '#8d5a2b', 2);
            u.line(g, [P(1.15, 0.9), P(1.45, 0.9)], '#8d5a2b', 2);
            u.circle(g, 1.3 * r, 0.2 * r, 0.28 * r, '#f48fb1', '#333333', 2);
        }
    },
    {
        id: 'picnic_napkin', name: 'Napkin Tuck', rarity: 'common', tags: ['food', 'picnic'],
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            u.poly(g, [P(-0.6, 0.45), P(0.6, 0.45), P(0, 1.3)], '#ffffff', '#333333', 2);
            u.line(g, [P(-0.4, 0.62), P(0.4, 0.62)], '#e53935', 3);
        }
    },
    {
        id: 'picnic_fries', name: 'Fry Box', rarity: 'common', tags: ['food', 'picnic'],
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            u.poly(g, [P(1.02, -0.05), P(1.18, -0.05), P(1.18, 0.4), P(1.02, 0.4)], '#ffd54f', '#8a6d00', 1.5);
            u.poly(g, [P(1.22, -0.25), P(1.38, -0.25), P(1.38, 0.4), P(1.22, 0.4)], '#ffd54f', '#8a6d00', 1.5);
            u.poly(g, [P(1.42, -0.05), P(1.58, -0.05), P(1.58, 0.4), P(1.42, 0.4)], '#ffd54f', '#8a6d00', 1.5);
            u.poly(g, [P(1.0, 0.3), P(1.6, 0.3), P(1.5, 1.5), P(1.1, 1.5)], '#e53935', '#333333', 2);
            u.line(g, [P(1.04, 0.75), P(1.56, 0.75)], '#ffffff', 4);
        }
    },
    {
        id: 'picnic_chef', name: 'Chef Scarf', rarity: 'common', tags: ['food', 'picnic'],
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            u.poly(g, [P(-0.65, 0.4), P(0.65, 0.4), P(0.6, 0.7), P(-0.6, 0.7)], '#e53935', '#333333', 2);
            u.poly(g, [P(0.1, 0.7), P(0.5, 0.7), P(0.35, 1.45)], '#c62828', '#333333', 2);
            u.circle(g, -0.3 * r, 0.55 * r, 0.08 * r, '#ffffff', null);
            u.circle(g, 0.05 * r, 0.6 * r, 0.08 * r, '#ffffff', null);
        }
    },
    {
        id: 'picnic_sushi', name: 'Sushi Charm', rarity: 'rare', tags: ['food', 'picnic'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 1.05 * r, 0.45 * r, '#263238', '#333333', 2);
            u.circle(g, 0, 1.05 * r, 0.3 * r, '#fafafa', '#333333', 1.5);
            u.ellipse(g, 0, 0.9 * r, 0.3 * r, 0.15 * r, 0, '#ff7043', '#333333', 2);
        }
    },
    {
        id: 'picnic_cake', name: 'Birthday Cake', rarity: 'epic', tags: ['food', 'party'], anim: true,
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            const fl = Math.sin(c.t / 120);
            u.poly(g, [P(1.0, 0.9), P(1.6, 0.9), P(1.6, 1.5), P(1.0, 1.5)], '#f8bbd0', '#333333', 2);
            u.poly(g, [P(0.95, 0.85), P(1.65, 0.85), P(1.65, 1.0), P(0.95, 1.0)], '#ffffff', '#333333', 2);
            u.poly(g, [P(1.24, 0.45), P(1.36, 0.45), P(1.36, 0.9), P(1.24, 0.9)], '#42a5f5', '#333333', 1.5);
            u.ellipse(g, 1.3 * r, (0.3 - 0.02 * fl) * r, (0.1 + 0.015 * fl) * r, (0.16 + 0.03 * fl) * r, 0, '#ff9800', '#333333', 1.5);
            u.circle(g, 1.3 * r, 0.36 * r, 0.06 * r, '#ffeb3b', null);
        }
    },
    {
        id: 'picnic_golden', name: 'Golden Fork', rarity: 'legendary', tags: ['food', 'fancy'], anim: true,
        draw(g, c) {
            const r = c.r; const P = (x, y) => [x * r, y * r];
            const tw = 0.5 + 0.5 * Math.sin(c.t / 200);
            const tw2 = 0.5 + 0.5 * Math.sin(c.t / 200 + 2);
            u.poly(g, [P(1.25, 0.3), P(1.45, 0.3), P(1.4, 1.6), P(1.3, 1.6)], '#ffd700', '#8a6d00', 2);
            u.poly(g, [P(1.0, -0.45), P(1.14, -0.45), P(1.14, 0.1), P(1.0, 0.1)], '#ffd700', '#8a6d00', 2);
            u.poly(g, [P(1.28, -0.45), P(1.42, -0.45), P(1.42, 0.1), P(1.28, 0.1)], '#ffd700', '#8a6d00', 2);
            u.poly(g, [P(1.56, -0.45), P(1.7, -0.45), P(1.7, 0.1), P(1.56, 0.1)], '#ffd700', '#8a6d00', 2);
            u.poly(g, [P(1.0, 0.0), P(1.7, 0.0), P(1.66, 0.3), P(1.04, 0.3)], '#ffd700', '#8a6d00', 2);
            u.star(g, -1.2 * r, -0.8 * r, (0.2 + 0.1 * tw) * r, 0.1 * r, 4, '#fffde7', '#d4a017', 1.5);
            u.star(g, -0.8 * r, -1.3 * r, (0.15 + 0.1 * tw2) * r, 0.08 * r, 4, '#fffde7', '#d4a017', 1.5);
        }
    }
]);
// ---- cosmetics/packs/acc-c-spooky.js
Cosmetics.define({ pack: 'acc-c-spooky', category: 'acc', author: 'helper' }, (u) => [
    {
        id: 'spooky_fangs', name: 'Vampire Fangs', rarity: 'common', tags: ['spooky', 'vampire'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.3 * r, 0.05 * r], [-0.1 * r, 0.05 * r], [-0.2 * r, 0.42 * r]], '#ffffff', '#263238', 2);
            u.poly(g, [[0.1 * r, 0.05 * r], [0.3 * r, 0.05 * r], [0.2 * r, 0.42 * r]], '#ffffff', '#263238', 2);
        }
    },
    {
        id: 'spooky_stitch', name: 'Stitches', rarity: 'common', tags: ['spooky', 'scar'],
        draw(g, c) {
            const r = c.r;
            const s = c.look;
            const x0 = 0.6 * r * s, y0 = -0.15 * r, x1 = 1.1 * r * s, y1 = 0.15 * r;
            u.line(g, [[x0, y0], [x1, y1]], '#3e2723', 2.5, 'round');
            for (let i = 0; i < 4; i++) {
                const t = (i + 0.5) / 4;
                const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
                u.line(g, [[px - 0.06 * r, py - 0.06 * r], [px + 0.06 * r, py + 0.06 * r]], '#3e2723', 2);
            }
        }
    },
    {
        id: 'spooky_bats', name: 'Bat Pin', rarity: 'common', tags: ['spooky', 'bat'],
        draw(g, c) {
            const r = c.r;
            const cy = 0.9 * r;
            g.save(); g.translate(0, cy); g.scale(1.9, 1.9); g.translate(0, -cy);
            u.poly(g, [[0, cy], [-0.2 * r, cy - 0.12 * r], [-0.24 * r, cy + 0.04 * r], [-0.12 * r, cy + 0.02 * r]], '#111111', null);
            u.poly(g, [[0, cy], [0.2 * r, cy - 0.12 * r], [0.24 * r, cy + 0.04 * r], [0.12 * r, cy + 0.02 * r]], '#111111', null);
            u.ellipse(g, 0, cy, 0.1 * r, 0.08 * r, 0, '#111111', null);
            u.circle(g, 0, cy - 0.08 * r, 0.05 * r, '#111111', null);
            u.circle(g, -0.03 * r, cy - 0.09 * r, 0.012 * r, '#ff5252', null);
            u.circle(g, 0.03 * r, cy - 0.09 * r, 0.012 * r, '#ff5252', null);
            g.restore();
        }
    },
    {
        id: 'spooky_cobweb', name: 'Cobweb', rarity: 'common', tags: ['spooky', 'web'],
        draw(g, c) {
            const r = c.r;
            const ax = -1.55 * r, ay = 1.9 * r;
            const angles = [0, 22.5, 45, 67.5, 90];
            for (const deg of angles) {
                const a = deg * Math.PI / 180;
                u.line(g, [[ax, ay], [ax + Math.cos(a) * 0.9 * r, ay - Math.sin(a) * 0.9 * r]], '#9e9e9e', 1.5);
            }
            for (const rad of [0.35, 0.65, 0.9]) {
                g.save();
                g.strokeStyle = '#9e9e9e';
                g.lineWidth = 1.5;
                g.beginPath();
                g.arc(ax, ay, rad * r, -Math.PI / 2, 0);
                g.stroke();
                g.restore();
            }
        }
    },
    {
        id: 'spooky_bolt', name: 'Neck Bolts', rarity: 'common', tags: ['spooky', 'monster'],
        draw(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                const x = s * 0.98 * r;
                u.rect(g, x - 0.14 * r, 0.24 * r, 0.28 * r, 0.12 * r, '#9e9e9e', '#263238', 2);
                u.circle(g, x, 0.3 * r, 0.12 * r, '#bdbdbd', '#263238', 2);
            }
        }
    },
    {
        id: 'spooky_cape', name: 'Count Collar', rarity: 'common', tags: ['spooky', 'vampire'],
        draw(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.poly(g, [[s * 0.6 * r, 0.9 * r], [s * 0.85 * r, -0.2 * r], [s * 0.4 * r, 0.4 * r]], '#111111', null);
                u.poly(g, [[s * 0.6 * r, 0.8 * r], [s * 0.76 * r, -0.05 * r], [s * 0.45 * r, 0.4 * r]], '#c62828', null);
            }
            u.line(g, [[-0.6 * r, 0.6 * r], [0.6 * r, 0.6 * r]], '#111111', 3, 'round');
        }
    },
    {
        id: 'spooky_pumpkin', name: 'Pumpkin Charm', rarity: 'rare', tags: ['spooky', 'harvest'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[0, 0.5 * r], [0, 0.9 * r]], '#5d4037', 1.5);
            u.ellipse(g, 0, 1.12 * r, 0.24 * r, 0.2 * r, 0, '#ff8f00', '#e65100', 1.5);
            u.ellipse(g, -0.11 * r, 1.12 * r, 0.1 * r, 0.19 * r, 0, null, '#e65100', 1.2);
            u.ellipse(g, 0.11 * r, 1.12 * r, 0.1 * r, 0.19 * r, 0, null, '#e65100', 1.2);
            u.rect(g, -0.03 * r, 0.86 * r, 0.06 * r, 0.1 * r, '#5d4037', null);
        }
    },
    {
        id: 'spooky_ghostbuddy', name: 'Ghost Buddy', rarity: 'rare', tags: ['spooky', 'ghost'],
        draw(g, c) {
            const r = c.r;
            const gx = 1.3 * r * c.look, gy = 0.8 * r;
            u.poly(g, [
                [gx - 0.22 * r, gy], [gx + 0.22 * r, gy], [gx + 0.22 * r, gy + 0.3 * r],
                [gx + 0.11 * r, gy + 0.2 * r], [gx, gy + 0.3 * r], [gx - 0.11 * r, gy + 0.2 * r],
                [gx - 0.22 * r, gy + 0.3 * r]
            ], '#ffffff', '#90a4ae', 1.5);
            u.circle(g, gx, gy, 0.22 * r, '#ffffff', '#90a4ae', 1.5);
            u.circle(g, gx - 0.08 * r, gy - 0.04 * r, 0.04 * r, '#263238', null);
            u.circle(g, gx + 0.08 * r, gy - 0.04 * r, 0.04 * r, '#263238', null);
        }
    },
    {
        id: 'spooky_skullmask', name: 'Skull Paint', rarity: 'epic', tags: ['spooky', 'skull'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [
                [-0.9 * r, 0.0], [0.9 * r, 0.0], [0.7 * r, 0.6 * r],
                [0.4 * r, 0.9 * r], [-0.4 * r, 0.9 * r], [-0.7 * r, 0.6 * r]
            ], '#f5f5f5', '#212121', 2);
            u.poly(g, [[0, -0.1 * r], [-0.1 * r, 0.05 * r], [0.1 * r, 0.05 * r]], '#212121', null);
            for (let i = -2; i <= 2; i++) {
                const x = i * 0.15 * r;
                u.line(g, [[x, 0.0], [x, 0.25 * r]], '#212121', 1.5);
            }
            u.line(g, [[-0.45 * r, 0.25 * r], [0.45 * r, 0.25 * r]], '#212121', 1.5);
        }
    },
    {
        id: 'spooky_wisp', name: 'Soul Wisp', rarity: 'legendary', tags: ['spooky', 'glow'], anim: true,
        draw(g, c) {
            const r = c.r;
            const a = c.t / 800;
            const x = Math.cos(a) * 1.25 * r;
            const y = 0.2 * r + Math.sin(a) * 0.6 * r;
            const glow = u.radial(g, x, y, 0, x, y, 0.3 * r, ['rgba(180,255,180,0.9)', 'rgba(0,255,100,0)']);
            u.circle(g, x, y, 0.3 * r, glow, null);
            u.circle(g, x, y, 0.09 * r, '#b9ffb9', null);
        }
    },
]);
// ---- cosmetics/packs/acc-c-tech.js
Cosmetics.define({ pack: 'acc-c-tech', category: 'acc', author: 'helper' }, (u) => [
    {
        id: 'tech_headset', name: 'Gamer Headset', rarity: 'common', tags: ['gaming', 'tech'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.95 * r, -0.5 * r], [0, -1.25 * r], [0.95 * r, -0.5 * r]], '#263238', 3.5, 'round');
            u.circle(g, -0.95 * r, -0.5 * r, 0.28 * r, '#263238', '#111827', 2);
            u.circle(g, 0.95 * r, -0.5 * r, 0.28 * r, '#263238', '#111827', 2);
            u.line(g, [[-0.95 * r, -0.2 * r], [-0.7 * r, 0.3 * r], [-0.35 * r, 0.45 * r]], '#263238', 2.5, 'round');
            u.circle(g, -0.35 * r, 0.45 * r, 0.1 * r, '#263238');
        }
    },
    {
        id: 'tech_vr', name: 'VR Visor', rarity: 'rare', tags: ['vr', 'eyewear'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-1.25 * r, -0.5 * r], [-1.6 * r, -0.5 * r]], '#111827', 4, 'round');
            u.line(g, [[1.25 * r, -0.5 * r], [1.6 * r, -0.5 * r]], '#111827', 4, 'round');
            u.poly(g, [[-1.2 * r, -0.75 * r], [1.2 * r, -0.75 * r], [1.05 * r, -0.12 * r], [-1.05 * r, -0.12 * r]], '#111827', '#374151', 2);
            u.line(g, [[-0.95 * r, -0.45 * r], [0.95 * r, -0.45 * r]], '#22d3ee', 3, 'round');
        }
    },
    {
        id: 'tech_watch', name: 'Smart Watch', rarity: 'common', tags: ['tech', 'wrist'],
        draw(g, c) {
            const r = c.r;
            const x = 1.1 * r * c.look, y = 1.0 * r;
            u.poly(g, [[x - 0.22 * r, y - 0.9 * r], [x + 0.22 * r, y - 0.9 * r], [x + 0.22 * r, y + 0.9 * r], [x - 0.22 * r, y + 0.9 * r]], '#374151', null);
            u.circle(g, x, y, 0.3 * r, '#1f2937', '#9ca3af', 2);
            u.circle(g, x, y, 0.18 * r, '#22d3ee');
        }
    },
    {
        id: 'tech_earbuds', name: 'Earbuds', rarity: 'common', tags: ['music', 'tech'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.95 * r, 0.05 * r], [-0.8 * r, 0.7 * r], [-0.55 * r, 1.2 * r]], '#e2e8f0', 2, 'round');
            u.line(g, [[0.95 * r, 0.05 * r], [0.8 * r, 0.7 * r], [0.55 * r, 1.2 * r]], '#e2e8f0', 2, 'round');
            u.circle(g, -1.0 * r, -0.1 * r, 0.16 * r, '#f8fafc', '#94a3b8', 1.5);
            u.circle(g, 1.0 * r, -0.1 * r, 0.16 * r, '#f8fafc', '#94a3b8', 1.5);
        }
    },
    {
        id: 'tech_badge', name: 'ID Badge', rarity: 'common', tags: ['work', 'tech'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.45 * r, 0.5 * r], [0, 1.1 * r], [0.45 * r, 0.5 * r]], '#2563eb', 3, 'round');
            u.poly(g, [[-0.25 * r, 1.05 * r], [0.25 * r, 1.05 * r], [0.25 * r, 1.55 * r], [-0.25 * r, 1.55 * r]], '#ffffff', '#94a3b8', 1.5);
            u.rect(g, -0.15 * r, 1.2 * r, 0.3 * r, 0.1 * r, '#2563eb', null);
        }
    },
    {
        id: 'tech_cyberscar', name: 'Cyber Eye', rarity: 'common', tags: ['cyber', 'tech'],
        draw(g, c) {
            const r = c.r;
            const x = 0.9 * r * c.look, y = -0.55 * r;
            u.line(g, [[0.6 * r * c.look, y], [0.7 * r * c.look, y]], '#374151', 2, 'round');
            u.circle(g, x, y, 0.2 * r, '#1f2937', '#7f1d1d', 2);
            u.circle(g, x, y, 0.11 * r, '#ef4444');
        }
    },
    {
        id: 'tech_jetpack', name: 'Jet Pack', rarity: 'rare', tags: ['flight', 'tech'],
        draw(g, c) {
            const r = c.r;
            const bx = (v) => v * c.look * r;
            u.poly(g, [[bx(-1.1), -0.4 * r], [bx(-0.5), -0.4 * r], [bx(-0.5), 1.2 * r], [bx(-1.1), 1.2 * r]], '#9ca3af', '#4b5563', 2);
            u.circle(g, bx(-0.95), 1.3 * r, 0.14 * r, '#f97316', '#7c2d12', 1.5);
            u.circle(g, bx(-0.65), 1.3 * r, 0.14 * r, '#f97316', '#7c2d12', 1.5);
        }
    },
    {
        id: 'tech_hologram', name: 'Hologram Halo', rarity: 'epic', tags: ['magic', 'tech'], anim: true,
        draw(g, c) {
            const r = c.r;
            const bob = 0.05 * r * Math.sin(c.t / 300);
            const pulse = 0.5 + 0.5 * Math.sin(c.t / 400);
            u.ellipse(g, 0, 1.7 * r + bob, 1.0 * r, 0.25 * r, 0, null, `rgba(34,211,238,${(0.5 + 0.5 * pulse).toFixed(3)})`, 2.5);
            u.ellipse(g, 0, 1.7 * r + bob, 0.7 * r, 0.17 * r, 0, null, `rgba(34,211,238,${(0.3 + 0.4 * pulse).toFixed(3)})`, 1.5);
        }
    },
    {
        id: 'tech_antenna', name: 'Antenna Pins', rarity: 'common', tags: ['radio', 'tech'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.8 * r, -0.7 * r], [-1.05 * r, -1.4 * r]], '#475569', 3, 'round');
            u.circle(g, -1.05 * r, -1.4 * r, 0.1 * r, '#ef4444');
            u.line(g, [[0.8 * r, -0.7 * r], [1.05 * r, -1.4 * r]], '#475569', 3, 'round');
            u.circle(g, 1.05 * r, -1.4 * r, 0.1 * r, '#ef4444');
        }
    },
    {
        id: 'tech_circuit', name: 'Circuit Tattoo', rarity: 'rare', tags: ['cyber', 'glow'],
        draw(g, c) {
            const r = c.r;
            g.shadowColor = '#4ade80';
            g.shadowBlur = 6;
            u.line(g, [[-0.85 * r, 0.0 * r], [-0.6 * r, 0.0 * r], [-0.6 * r, 0.25 * r], [-0.4 * r, 0.25 * r]], '#4ade80', 2.5, 'round');
            u.line(g, [[0.85 * r, 0.0 * r], [0.6 * r, 0.0 * r], [0.6 * r, 0.25 * r], [0.4 * r, 0.25 * r]], '#4ade80', 2.5, 'round');
            u.line(g, [[-0.3 * r, 0.9 * r], [-0.3 * r, 1.2 * r], [0.1 * r, 1.2 * r], [0.1 * r, 1.5 * r]], '#4ade80', 2.5, 'round');
            u.circle(g, 0.1 * r, 1.5 * r, 0.07 * r, '#4ade80');
            g.shadowBlur = 0;
            g.shadowColor = 'transparent';
        }
    },
]);
// ---- cosmetics/packs/arena-d-stadium.js
Cosmetics.define({ pack: 'arena-d-stadium', category: 'arena', author: 'helper' }, (u) => [
    {
        id: 'stadium_floodlit', name: 'Floodlit', rarity: 'common', tags: ['stadium', 'night'],
        sky: ['#0b1d3a', '#1e3a8a'], ground: 'grass', grass: ['#2e7d32', '#388e3c'],
        line: '#ffffff', net: 'rgba(255,255,255,0.25)', post: '#f5f5f5',
    },
    {
        id: 'stadium_dusk', name: 'Dusk Cup', rarity: 'common', tags: ['stadium', 'dusk'],
        sky: ['#f97316', '#7c3aed'], ground: 'grass', grass: ['#3f6b2a', '#4a7c33'],
        line: 'rgba(255,255,255,0.8)', net: 'rgba(255,255,255,0.2)', post: '#ffffff',
    },
    {
        id: 'stadium_rainy', name: 'Rainy Day', rarity: 'common', tags: ['stadium', 'rain'],
        sky: ['#6b7280', '#9ca3af'], ground: 'grass', grass: ['#1f4d2b', '#24573a'],
        line: 'rgba(230,240,230,0.6)', net: 'rgba(255,255,255,0.2)', post: '#cbd5e1',
    },
    {
        id: 'stadium_snow', name: 'Snow Pitch', rarity: 'rare', tags: ['stadium', 'snow'],
        sky: ['#dbeafe', '#f1f5f9'], ground: 'grass', grass: ['#e0f2fe', '#bae6fd'],
        line: '#2563eb', net: 'rgba(255,255,255,0.35)', post: '#1d4ed8',
    },
    {
        id: 'stadium_autumn', name: 'Autumn', rarity: 'common', tags: ['stadium', 'autumn'],
        sky: ['#fdba74', '#fde68a'], ground: 'grass', grass: ['#6b5a1e', '#7a6a2a'],
        line: 'rgba(255,248,220,0.7)', net: 'rgba(255,255,255,0.2)', post: '#fef3c7',
    },
    {
        id: 'stadium_golden', name: 'Golden Hour', rarity: 'common', tags: ['stadium', 'sunset'],
        sky: ['#facc15', '#f9a8d4'], ground: 'grass', grass: ['#4d7c2f', '#5a8c37'],
        line: '#fffbeb', net: 'rgba(255,255,255,0.25)', post: '#fff7ed',
    },
    {
        id: 'stadium_spring', name: 'Spring', rarity: 'common', tags: ['stadium', 'spring'],
        sky: ['#a5f3fc', '#e0f7fa'], ground: 'grass', grass: ['#86efac', '#9be7a4'],
        line: '#15803d', net: 'rgba(255,255,255,0.3)', post: '#166534',
    },
    {
        id: 'stadium_coliseum', name: 'Coliseum', rarity: 'rare', tags: ['stadium', 'sand'],
        sky: ['#f5deb3', '#e8c58a'], ground: 'sand',
        line: 'rgba(120,80,40,0.6)', net: 'rgba(120,80,40,0.25)', post: '#b08040',
    },
    {
        id: 'stadium_retro', name: 'Retro Turf', rarity: 'common', tags: ['stadium', 'retro'],
        sky: ['#5f8f8b', '#4b7a77'], ground: 'grass', grass: ['#98e6c0', '#7fd6ab'],
        line: '#f0fdf4', net: 'rgba(255,255,255,0.25)', post: '#ecfdf5',
    },
    {
        id: 'stadium_champion', name: 'Champions Night', rarity: 'rare', tags: ['stadium', 'champion'],
        sky: ['#0b1537', '#4c1d95'], ground: 'grass', grass: ['#22c55e', '#16a34a'],
        line: '#e9d5ff', net: 'rgba(250,204,21,0.25)', post: '#facc15',
    },
]);
// ---- cosmetics/packs/arena-d-wild.js
Cosmetics.define({ pack: 'arena-d-wild', category: 'arena', author: 'helper' }, (u) => [
    {
        id: 'wild_desert', name: 'Desert Dunes', rarity: 'common', tags: ['wild', 'desert'],
        sky: ['#fde68a', '#fbbf24'], ground: 'sand', line: '#fef3c7', net: 'rgba(255,255,255,0.2)', post: '#f5f5f4',
    },
    {
        id: 'wild_jungle', name: 'Jungle', rarity: 'common', tags: ['wild', 'jungle'],
        sky: ['#134e4a', '#166534'], ground: 'grass', grass: ['#14532d', '#166534'], line: 'rgba(255,255,255,0.3)', net: 'rgba(255,255,255,0.2)', post: '#d9f99d',
    },
    {
        id: 'wild_volcano', name: 'Volcano', rarity: 'rare', tags: ['wild', 'volcano'],
        sky: ['#1c0a09', '#7f1d1d'], ground: 'neon', line: '#fb923c', net: 'rgba(251,146,60,0.25)', post: '#fed7aa',
    },
    {
        id: 'wild_arctic', name: 'Arctic', rarity: 'common', tags: ['wild', 'arctic'],
        sky: ['#bae6fd', '#e0f2fe'], ground: 'neon', line: '#0369a1', net: 'rgba(255,255,255,0.3)', post: '#075985',
    },
    {
        id: 'wild_candy', name: 'Candy Land', rarity: 'rare', tags: ['wild', 'candy'],
        sky: ['#f9a8d4', '#c4b5fd'], ground: 'grass', grass: ['#f9a8d4', '#86efac'], line: 'rgba(255,255,255,0.6)', net: 'rgba(255,255,255,0.3)', post: '#fdf2f8',
    },
    {
        id: 'wild_space', name: 'Moon Surface', rarity: 'rare', tags: ['wild', 'space'],
        sky: ['#000000', '#111827'], ground: 'neon', line: '#9ca3af', net: 'rgba(156,163,175,0.25)', post: '#e5e7eb',
    },
    {
        id: 'wild_underwater', name: 'Reef', rarity: 'common', tags: ['wild', 'underwater'],
        sky: ['#0c4a6e', '#115e59'], ground: 'sand', line: '#ccfbf1', net: 'rgba(204,251,241,0.2)', post: '#e0f2f1',
    },
    {
        id: 'wild_cyber', name: 'Cyber Grid', rarity: 'rare', tags: ['wild', 'cyber'],
        sky: ['#000000', '#be185d'], ground: 'neon', line: '#22d3ee', net: 'rgba(34,211,238,0.25)', post: '#67e8f9',
    },
    {
        id: 'wild_swamp', name: 'Swamp', rarity: 'common', tags: ['wild', 'swamp'],
        sky: ['#3f4f23', '#4d5e2a'], ground: 'grass', grass: ['#3f3f1a', '#365314'], line: 'rgba(255,255,255,0.25)', net: 'rgba(255,255,255,0.15)', post: '#a3a36b',
    },
    {
        id: 'wild_sakura', name: 'Sakura', rarity: 'common', tags: ['wild', 'sakura'],
        sky: ['#fce7f3', '#fbcfe8'], ground: 'grass', grass: ['#bef264', '#a3e635'], line: '#be185d', net: 'rgba(255,255,255,0.3)', post: '#9d174d',
    },
]);
// ---- cosmetics/packs/ball-d-arcade.js
Cosmetics.define({ pack: 'ball-d-arcade', category: 'ball', author: 'helper' }, (u) => [
    {
        id: 'arcade_pacman', name: 'Chomp', rarity: 'common', tags: ['retro', 'game'],
        trail: '255,214,0', goal: ['#ffd600', '#1a1a2e', '#ffffff'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffd600', '#c79100', 0.08 * r);
            u.poly(g, [[0, 0], [1.2 * r * c.look, -0.8 * r], [1.2 * r * c.look, 0.8 * r]], '#1a1a2e', null);
            u.circle(g, 0.1 * r * c.look, -0.5 * r, 0.12 * r, '#222222', null);
        }
    },
    {
        id: 'arcade_invader', name: 'Invader', rarity: 'common', tags: ['retro', 'space'],
        trail: '57,255,20', goal: ['#39ff14', '#1b1b2f', '#00e5ff'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#1b1b2f', '#00e5ff', 0.08 * r);
            const rows = ['.X...X.', '..XXX..', '.XXXXX.', 'XX.X.XX', 'XXXXXXX', 'X.XXX.X', 'X.X.X.X'];
            const cell = 0.14 * r;
            const x0 = -3.5 * cell;
            const y0 = -3.5 * cell;
            rows.forEach((row, j) => [...row].forEach((ch, i) => {
                if (ch === 'X') u.rect(g, x0 + i * cell, y0 + j * cell, cell, cell, '#39ff14', null);
            }));
        }
    },
    {
        id: 'arcade_dice', name: 'Dice', rarity: 'common', tags: ['lucky', 'game'],
        trail: '240,240,240', goal: ['#ffffff', '#111111', '#e53935'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff', '#222222', 0.08 * r);
            const p = 0.4 * r;
            const pr = 0.13 * r;
            [[-p, -p], [p, -p], [0, 0], [-p, p], [p, p]].forEach(([x, y]) => u.circle(g, x, y, pr, '#111111', null));
        }
    },
    {
        id: 'arcade_chess', name: 'Chess', rarity: 'common', tags: ['classic', 'board'],
        trail: '200,200,200', goal: ['#111111', '#f5f5f5', '#8d6e63'],
        draw(g, c) {
            const r = c.r;
            g.save();
            g.beginPath();
            g.arc(0, 0, r, 0, Math.PI * 2);
            g.clip();
            for (let i = 0; i < 4; i++) {
                for (let j = 0; j < 4; j++) {
                    u.rect(g, -r + i * 0.5 * r, -r + j * 0.5 * r, 0.5 * r, 0.5 * r, (i + j) % 2 ? '#111111' : '#f5f5f5', null);
                }
            }
            g.restore();
            u.circle(g, 0, 0, r, null, '#222222', 0.08 * r);
        }
    },
    {
        id: 'arcade_cards', name: 'Ace', rarity: 'common', tags: ['cards', 'classic'],
        trail: '229,57,53', goal: ['#e53935', '#111111', '#ffffff'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff', '#222222', 0.08 * r);
            const suit = (cx, cy, s, f, fill) => {
                const P = (x, y) => [cx + x * s, cy + f * y * s];
                g.beginPath();
                g.moveTo(...P(0, 0.35));
                g.bezierCurveTo(...P(-0.6, 0.05), ...P(-0.45, -0.45), ...P(0, -0.15));
                g.bezierCurveTo(...P(0.45, -0.45), ...P(0.6, 0.05), ...P(0, 0.35));
                g.fillStyle = fill;
                g.fill();
            };
            suit(-0.3 * r, -0.2 * r, 0.45 * r, 1, '#e53935');
            suit(0.3 * r, 0.2 * r, 0.45 * r, -1, '#111111');
            u.poly(g, [[0.26 * r, 0.36 * r], [0.34 * r, 0.36 * r], [0.5 * r, 0.6 * r], [0.1 * r, 0.6 * r]], '#111111', null);
        }
    },
    {
        id: 'arcade_target', name: 'Target', rarity: 'common', tags: ['bullseye', 'sport'],
        trail: '229,57,53', goal: ['#e53935', '#ffffff', '#b71c1c'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#e53935', '#7f0000', 0.06 * r);
            u.circle(g, 0, 0, 0.8 * r, '#ffffff', null);
            u.circle(g, 0, 0, 0.6 * r, '#e53935', null);
            u.circle(g, 0, 0, 0.4 * r, '#ffffff', null);
            u.circle(g, 0, 0, 0.2 * r, '#e53935', null);
        }
    },
    {
        id: 'arcade_slot', name: 'Slot Seven', rarity: 'rare', tags: ['jackpot', 'casino'],
        trail: '255,193,7', goal: ['#ffc107', '#d32f2f', '#fff8e1'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffc107', '#8d6000', 0.08 * r);
            u.line(g, [[-0.4 * r, -0.55 * r], [0.4 * r, -0.55 * r], [-0.1 * r, 0.7 * r]], '#d32f2f', 0.22 * r, 'round');
        }
    },
    {
        id: 'arcade_vinyl', name: 'Vinyl', rarity: 'rare', tags: ['music', 'retro'],
        trail: '120,120,120', goal: ['#151515', '#e53935', '#f5f5f5'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#151515', '#000000', 0.04 * r);
            [0.85, 0.7, 0.55].forEach((k) => u.circle(g, 0, 0, k * r, null, '#3d3d3d', 0.03 * r));
            u.circle(g, 0, 0, 0.38 * r, '#e53935', null);
            u.circle(g, 0, 0, 0.06 * r, '#f5f5f5', null);
        }
    },
    {
        id: 'arcade_cd', name: 'Rainbow CD', rarity: 'epic', tags: ['shiny', 'music'],
        trail: '207,216,220', goal: ['#ff5252', '#ffd740', '#69f0ae', '#40c4ff', '#b388ff'], fx: 'sparkle',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#cfd8dc', '#78909c', 0.08 * r);
            g.save();
            g.globalAlpha = 0.55;
            u.circle(g, 0, 0, r, u.linear(g, -r, -r, r, r, ['#ff5252', '#ffd740', '#69f0ae', '#40c4ff', '#b388ff']), null);
            g.restore();
            u.circle(g, 0, 0, 0.2 * r, '#eceff1', '#90a4ae', 0.04 * r);
        }
    },
    {
        id: 'arcade_jackpot', name: 'Jackpot', rarity: 'legendary', tags: ['gold', 'casino'],
        anim: true,
        trail: '255,213,79', goal: ['#ffd54f', '#fff8e1', '#ffb300'], fx: 'sparkle',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#fff59d', '#ffc107', '#b8860b']), '#8a6100', 0.12 * r);
            u.star(g, 0, 0, 0.6 * r, 0.25 * r, 5, '#fff8e1', '#8a6100', 0.04 * r);
            g.save();
            g.beginPath();
            g.arc(0, 0, r, 0, Math.PI * 2);
            g.clip();
            const sx = Math.sin(c.t / 500) * 1.3 * r;
            g.fillStyle = u.linear(g, sx - 0.4 * r, -r, sx + 0.4 * r, r, ['rgba(255,255,255,0)', 'rgba(255,255,255,0.7)', 'rgba(255,255,255,0)']);
            g.fillRect(-r, -r, 2 * r, 2 * r);
            g.restore();
        }
    },
]);
// ---- cosmetics/packs/ball-d-critter.js
Cosmetics.define({ pack: 'ball-d-critter', category: 'ball', author: 'helper' }, (u) => [
    {
        id: 'critter_cat', name: 'Cat Face', rarity: 'common', tags: ['animal', 'cute'], trail: '255,152,0',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ff9800', null);
            u.poly(g, [[-0.75 * r, -0.2 * r], [-0.55 * r, -0.75 * r], [-0.15 * r, -0.45 * r]], '#e65100', null);
            u.poly(g, [[0.15 * r, -0.45 * r], [0.55 * r, -0.75 * r], [0.75 * r, -0.2 * r]], '#e65100', null);
            u.ellipse(g, 0, 0.15 * r, 0.5 * r, 0.4 * r, 0, '#ffe0b2', null);
            u.circle(g, -0.2 * r, 0, 0.08 * r, '#1b1b1b', null);
            u.circle(g, 0.2 * r, 0, 0.08 * r, '#1b1b1b', null);
            u.poly(g, [[-0.05 * r, 0.25 * r], [0.05 * r, 0.25 * r], [0, 0.33 * r]], '#e91e63', null);
            u.line(g, [[-0.85 * r, 0.25 * r], [-0.4 * r, 0.3 * r]], '#3e2723', 0.06 * r, 'round');
            u.line(g, [[0.4 * r, 0.3 * r], [0.85 * r, 0.25 * r]], '#3e2723', 0.06 * r, 'round');
            u.circle(g, 0, 0, r, null, '#e65100', 2);
        }
    },
    {
        id: 'critter_panda', name: 'Panda', rarity: 'common', tags: ['animal', 'black'], trail: '158,158,158',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff', null);
            u.circle(g, -0.45 * r, -0.5 * r, 0.22 * r, '#212121', null);
            u.circle(g, 0.45 * r, -0.5 * r, 0.22 * r, '#212121', null);
            u.ellipse(g, -0.3 * r, -0.05 * r, 0.2 * r, 0.26 * r, 0, '#212121', null);
            u.ellipse(g, 0.3 * r, -0.05 * r, 0.2 * r, 0.26 * r, 0, '#212121', null);
            u.circle(g, -0.3 * r, -0.05 * r, 0.08 * r, '#ffffff', null);
            u.circle(g, 0.3 * r, -0.05 * r, 0.08 * r, '#ffffff', null);
            u.ellipse(g, 0, 0.25 * r, 0.1 * r, 0.07 * r, 0, '#212121', null);
            u.line(g, [[-0.1 * r, 0.4 * r], [0, 0.45 * r], [0.1 * r, 0.4 * r]], '#212121', 0.05 * r, 'round');
            u.circle(g, 0, 0, r, null, '#9e9e9e', 2);
        }
    },
    {
        id: 'critter_frog', name: 'Frog', rarity: 'common', tags: ['animal', 'green'], trail: '124,179,66',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#7cb342', null);
            u.circle(g, -0.4 * r, -0.45 * r, 0.28 * r, '#8bc34a', null);
            u.circle(g, 0.4 * r, -0.45 * r, 0.28 * r, '#8bc34a', null);
            u.circle(g, -0.4 * r, -0.5 * r, 0.14 * r, '#ffffff', null);
            u.circle(g, 0.4 * r, -0.5 * r, 0.14 * r, '#ffffff', null);
            u.circle(g, -0.38 * r, -0.5 * r, 0.06 * r, '#111111', null);
            u.circle(g, 0.38 * r, -0.5 * r, 0.06 * r, '#111111', null);
            u.line(g, [[-0.55 * r, 0.2 * r], [-0.2 * r, 0.45 * r], [0.2 * r, 0.45 * r], [0.55 * r, 0.2 * r]], '#1b5e20', 0.07 * r, 'round');
            u.circle(g, 0, 0, r, null, '#558b2f', 2);
        }
    },
    {
        id: 'critter_chick', name: 'Chick', rarity: 'common', tags: ['animal', 'yellow'], trail: '253,216,53',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#fdd835', null);
            u.circle(g, -0.25 * r, -0.1 * r, 0.09 * r, '#111111', null);
            u.circle(g, 0.25 * r, -0.1 * r, 0.09 * r, '#111111', null);
            u.circle(g, -0.45 * r, 0.15 * r, 0.1 * r, 'rgba(255,87,34,0.35)', null);
            u.circle(g, 0.45 * r, 0.15 * r, 0.1 * r, 'rgba(255,87,34,0.35)', null);
            u.poly(g, [[-0.15 * r, 0.05 * r], [0.15 * r, 0.05 * r], [0, 0.3 * r]], '#ff6f00', null);
            u.circle(g, 0, 0, r, null, '#f9a825', 2);
        }
    },
    {
        id: 'critter_pig', name: 'Piggy', rarity: 'common', tags: ['animal', 'pink'], trail: '244,143,177',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#f48fb1', null);
            u.poly(g, [[-0.6 * r, -0.4 * r], [-0.3 * r, -0.8 * r], [-0.15 * r, -0.45 * r]], '#ec407a', null);
            u.poly(g, [[0.6 * r, -0.4 * r], [0.3 * r, -0.8 * r], [0.15 * r, -0.45 * r]], '#ec407a', null);
            u.ellipse(g, 0, 0.15 * r, 0.32 * r, 0.25 * r, 0, '#f8bbd0', '#ad1457', 1.5);
            u.circle(g, -0.12 * r, 0.15 * r, 0.05 * r, '#ad1457', null);
            u.circle(g, 0.12 * r, 0.15 * r, 0.05 * r, '#ad1457', null);
            u.circle(g, -0.35 * r, -0.3 * r, 0.09 * r, '#111111', null);
            u.circle(g, 0.35 * r, -0.3 * r, 0.09 * r, '#111111', null);
            u.circle(g, 0, 0, r, null, '#ec407a', 2);
        }
    },
    {
        id: 'critter_bee', name: 'Bee', rarity: 'common', tags: ['insect', 'stripes'], trail: '253,216,53',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#fdd835', null);
            g.save();
            g.beginPath();
            g.arc(0, 0, r, 0, Math.PI * 2);
            g.clip();
            u.rect(g, -r, -0.45 * r, 2 * r, 0.25 * r, '#212121', null);
            u.rect(g, -r, 0.1 * r, 2 * r, 0.25 * r, '#212121', null);
            g.restore();
            u.circle(g, 0, 0, r, null, '#212121', 2);
        }
    },
    {
        id: 'critter_ladybug', name: 'Ladybug', rarity: 'rare', tags: ['insect', 'spots'], trail: '229,57,53',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#e53935', null);
            u.line(g, [[0, -r], [0, r]], '#111111', 0.07 * r, 'butt');
            u.circle(g, -0.45 * r, -0.3 * r, 0.16 * r, '#111111', null);
            u.circle(g, 0.45 * r, -0.3 * r, 0.16 * r, '#111111', null);
            u.circle(g, -0.45 * r, 0.35 * r, 0.16 * r, '#111111', null);
            u.circle(g, 0.45 * r, 0.35 * r, 0.16 * r, '#111111', null);
            u.circle(g, 0, 0, r, null, '#111111', 2);
        }
    },
    {
        id: 'critter_owl', name: 'Owl', rarity: 'rare', tags: ['bird', 'feathers'], trail: '141,110,99',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#8d6e63', null);
            u.ellipse(g, -0.3 * r, 0.5 * r, 0.22 * r, 0.14 * r, 0.5, '#a1887f', null);
            u.ellipse(g, 0.3 * r, 0.5 * r, 0.22 * r, 0.14 * r, -0.5, '#a1887f', null);
            u.line(g, [[-0.5 * r, 0.7 * r], [-0.2 * r, 0.5 * r], [0, 0.7 * r], [0.2 * r, 0.5 * r], [0.5 * r, 0.7 * r]], '#5d4037', 0.05 * r, 'round');
            u.circle(g, -0.25 * r, -0.2 * r, 0.27 * r, '#ffffff', '#3e2723', 0.04 * r);
            u.circle(g, 0.25 * r, -0.2 * r, 0.27 * r, '#ffffff', '#3e2723', 0.04 * r);
            u.circle(g, -0.25 * r, -0.2 * r, 0.12 * r, '#111111', null);
            u.circle(g, 0.25 * r, -0.2 * r, 0.12 * r, '#111111', null);
            u.poly(g, [[-0.07 * r, 0.1 * r], [0.07 * r, 0.1 * r], [0, 0.25 * r]], '#ffb300', null);
            u.circle(g, 0, 0, r, null, '#5d4037', 2);
        }
    },
    {
        id: 'critter_dragon', name: 'Dragon Egg', rarity: 'epic', tags: ['dragon', 'fire'], trail: '255,145,0', fx: 'fire',
        draw(g, c) {
            const r = c.r;
            const rnd = u.rng(5);
            u.circle(g, 0, 0, r, '#1b5e20', null);
            for (let i = 0; i < 9; i++) {
                const a = rnd() * Math.PI * 2;
                const d = (0.2 + rnd() * 0.6) * r;
                u.circle(g, Math.cos(a) * d, Math.sin(a) * d, 0.14 * r, '#2e7d32', '#143d18', 1);
            }
            g.save();
            g.shadowColor = '#ff9100';
            g.shadowBlur = 0.35 * r;
            u.line(g, [[-0.5 * r, -0.1 * r], [-0.2 * r, 0.1 * r], [0, -0.05 * r], [0.2 * r, 0.15 * r], [0.5 * r, 0]], '#ff6d00', 0.09 * r, 'round');
            g.restore();
            u.line(g, [[-0.5 * r, -0.1 * r], [-0.2 * r, 0.1 * r], [0, -0.05 * r], [0.2 * r, 0.15 * r], [0.5 * r, 0]], '#ffd180', 0.03 * r, 'round');
            u.circle(g, 0, 0, r, null, '#0d3311', 2);
        }
    },
    {
        id: 'critter_unicorn', name: 'Unicorn', rarity: 'rare', tags: ['magic', 'rainbow'], trail: '224,64,251',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#fafafa', null);
            const grad = u.linear(g, -r, 0, r, 0, ['#ff5252', '#ffd740', '#69f0ae', '#40c4ff', '#e040fb']);
            g.save();
            g.beginPath();
            g.arc(0, 0, r, 0, Math.PI * 2);
            g.clip();
            g.beginPath();
            g.moveTo(-0.8 * r, -0.1 * r);
            g.quadraticCurveTo(-0.3 * r, -0.9 * r, 0.5 * r, -0.7 * r);
            g.lineCap = 'round';
            g.lineWidth = 0.25 * r;
            g.strokeStyle = grad;
            g.stroke();
            g.restore();
            u.circle(g, 0.25 * r, 0.05 * r, 0.07 * r, '#111111', null);
            u.circle(g, 0.15 * r, -0.2 * r, 0.1 * r, '#ffd54f', '#f9a825', 1);
            u.circle(g, 0, 0, r, null, '#90a4ae', 2);
        }
    },
]);
// ---- cosmetics/packs/ball-d-elem.js
Cosmetics.define({ pack: 'ball-d-elem', category: 'ball', author: 'helper' }, (u) => [
    {
        id: 'elem_water', name: 'Water', rarity: 'common', tags: ['element', 'water'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#90caf9', '#1565c0']));
            for (const dy of [-0.4, 0.1, 0.6]) {
                u.line(g, [[-0.6 * r, dy * r], [-0.3 * r, (dy - 0.15) * r], [0, dy * r], [0.3 * r, (dy - 0.15) * r], [0.6 * r, dy * r]], '#bbdefb', 3, 'round');
            }
        }
    },
    {
        id: 'elem_earth', name: 'Stone', rarity: 'common', tags: ['element', 'earth'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#a1887f', '#5d4037']));
            u.line(g, [[-0.5 * r, -0.2 * r], [-0.1 * r, 0], [-0.2 * r, 0.4 * r]], '#3e2723', 3, 'round');
            u.line(g, [[0.1 * r, -0.6 * r], [0.2 * r, -0.2 * r], [0.6 * r, -0.1 * r]], '#3e2723', 3, 'round');
            u.line(g, [[0.3 * r, 0.3 * r], [0.6 * r, 0.6 * r]], '#3e2723', 3, 'round');
        }
    },
    {
        id: 'elem_leaf', name: 'Leaf', rarity: 'common', tags: ['element', 'nature'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#a5d6a7', '#2e7d32']));
            u.line(g, [[-0.6 * r, 0.6 * r], [0.6 * r, -0.6 * r]], '#1b5e20', 3, 'round');
            for (const t of [-0.3, 0, 0.3]) {
                const px = t * r, py = -t * r;
                u.line(g, [[px, py], [px - 0.3 * r, py - 0.1 * r]], '#1b5e20', 2, 'round');
                u.line(g, [[px, py], [px + 0.1 * r, py + 0.3 * r]], '#1b5e20', 2, 'round');
            }
        }
    },
    {
        id: 'elem_sand', name: 'Sand', rarity: 'common', tags: ['element', 'desert'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#f5deb3', '#d7b77a']));
            const rnd = u.rng(5);
            for (let i = 0; i < 18; i++) {
                const x = (rnd() * 1.6 - 0.8) * r;
                const y = (rnd() * 1.6 - 0.8) * r;
                if (Math.hypot(x, y) < 0.85 * r) u.circle(g, x, y, 0.07 * r, '#a67c3d');
            }
        }
    },
    {
        id: 'elem_storm', name: 'Storm', rarity: 'common', tags: ['element', 'sky'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#607d8b', '#263238']));
            u.ellipse(g, -0.3 * r, -0.35 * r, 0.5 * r, 0.25 * r, 0, '#37474f');
            u.ellipse(g, 0.2 * r, -0.4 * r, 0.45 * r, 0.22 * r, 0, '#37474f');
            u.poly(g, [[0.15 * r, -0.05 * r], [-0.2 * r, 0.4 * r], [0.02 * r, 0.4 * r], [-0.15 * r, 0.85 * r], [0.3 * r, 0.3 * r], [0.05 * r, 0.3 * r], [0.25 * r, -0.05 * r]], '#ffd600', '#f57f17', 2);
        }
    },
    {
        id: 'elem_snow', name: 'Snowball', rarity: 'common', tags: ['element', 'winter'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#ffffff', '#cfe8ff']));
            u.ellipse(g, 0.3 * r, 0.4 * r, 0.6 * r, 0.35 * r, -0.5, 'rgba(120,160,200,0.25)');
        }
    },
    {
        id: 'elem_lava', name: 'Lava', rarity: 'rare', tags: ['element', 'fire'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#4e342e', '#212121']));
            u.line(g, [[-0.6 * r, -0.4 * r], [-0.2 * r, -0.1 * r], [-0.4 * r, 0.3 * r], [-0.1 * r, 0.7 * r]], '#ff6d00', 4, 'round');
            u.line(g, [[0.2 * r, -0.7 * r], [0.3 * r, -0.2 * r], [0.7 * r, 0]], '#ff6d00', 4, 'round');
            u.line(g, [[0.2 * r, 0.1 * r], [0.5 * r, 0.5 * r]], '#ffab40', 3, 'round');
        }
    },
    {
        id: 'elem_thunder', name: 'Thunder', rarity: 'rare', tags: ['element', 'electric'], fx: 'sparkle',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#fff9c4', '#ffd600']));
            u.line(g, [[-0.6 * r, -0.5 * r], [-0.2 * r, -0.1 * r], [-0.5 * r, 0.1 * r], [-0.1 * r, 0.6 * r]], '#ffffff', 4, 'round');
            u.line(g, [[0.5 * r, -0.6 * r], [0.2 * r, -0.1 * r], [0.5 * r, 0], [0.1 * r, 0.6 * r]], '#ffffff', 4, 'round');
        }
    },
    {
        id: 'elem_frost', name: 'Frost Core', rarity: 'epic', tags: ['element', 'ice'], fx: 'sparkle',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#e1f5fe', '#4fc3f7']));
            for (let k = 0; k < 6; k++) {
                const a = k * Math.PI / 3;
                const tipX = Math.cos(a) * 0.9 * r, tipY = Math.sin(a) * 0.9 * r;
                const b1x = Math.cos(a + 0.35) * 0.3 * r, b1y = Math.sin(a + 0.35) * 0.3 * r;
                const b2x = Math.cos(a - 0.35) * 0.3 * r, b2y = Math.sin(a - 0.35) * 0.3 * r;
                u.poly(g, [[tipX, tipY], [b1x, b1y], [b2x, b2y]], '#e1f5fe', '#0288d1', 2);
            }
        }
    },
    {
        id: 'elem_plasma', name: 'Plasma', rarity: 'legendary', tags: ['element', 'energy'], anim: true,
        draw(g, c) {
            const r = c.r;
            const t = c.t / 600;
            u.circle(g, 0, 0, r, u.radial(g, 0, 0, 0.1 * r, 0, 0, r, ['#ff4fd8', '#00838f']));
            for (let i = 0; i < 4; i++) {
                const a = t + i * Math.PI / 2;
                const pts = [];
                for (let s = 0; s <= 20; s++) {
                    const ang = a + s * 0.3;
                    const rad = (0.2 + s * 0.03) * r;
                    pts.push([Math.cos(ang) * rad, Math.sin(ang) * rad]);
                }
                u.line(g, pts, i % 2 ? '#00e5ff' : '#ff4fd8', 3, 'round');
            }
        }
    },
]);
// ---- cosmetics/packs/ball-d-food.js
Cosmetics.define({ pack: 'ball-d-food', category: 'ball', author: 'helper' }, (u) => [
    {
        id: 'food_pizza', name: 'Pizza', rarity: 'common', tags: ['food', 'pizza'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffd54f', '#f9a825', 2);
            u.circle(g, -0.4 * r, -0.2 * r, 0.22 * r, '#e53935', null);
            u.circle(g, 0.3 * r, -0.4 * r, 0.22 * r, '#e53935', null);
            u.circle(g, 0.1 * r, 0.35 * r, 0.22 * r, '#e53935', null);
            u.circle(g, 0.55 * r, 0.2 * r, 0.2 * r, '#e53935', null);
        }
    },
    {
        id: 'food_donut', name: 'Donut', rarity: 'common', tags: ['food', 'donut'],
        draw(g, c) {
            const r = c.r;
            const rnd = u.rng(5);
            const cols = ['#ffffff', '#42a5f5', '#ffee58', '#66bb6a'];
            u.circle(g, 0, 0, r, '#f48fb1', '#c2185b', 2);
            for (let i = 0; i < 10; i++) {
                const a = rnd() * Math.PI * 2;
                const d = (0.55 + rnd() * 0.25) * r;
                const x = Math.cos(a) * d;
                const y = Math.sin(a) * d;
                u.line(g, [[x, y], [x + 0.08 * r * Math.cos(a + 1), y + 0.08 * r * Math.sin(a + 1)]], cols[i % 4], 0.1 * r, 'round');
            }
            u.circle(g, 0, 0, 0.3 * r, '#fff3e0', '#c2185b', 2);
        }
    },
    {
        id: 'food_cookie', name: 'Cookie', rarity: 'common', tags: ['food', 'cookie'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#d7a86e', '#8d5b2e', 2);
            const chips = [[-0.4, -0.3], [0.3, -0.45], [0.45, 0.1], [-0.1, 0.1], [-0.35, 0.45], [0.15, 0.5]];
            for (const [x, y] of chips) {
                u.circle(g, x * r, y * r, 0.14 * r, '#3e2723', null);
            }
        }
    },
    {
        id: 'food_orange', name: 'Orange', rarity: 'common', tags: ['food', 'orange', 'fruit'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ff9800', '#e65100', 2);
            u.line(g, [[0, -0.95 * r], [0.05 * r, -1.15 * r]], '#5d4037', 0.08 * r, 'round');
            u.ellipse(g, 0.2 * r, -1.0 * r, 0.3 * r, 0.14 * r, -0.4, '#43a047', null);
        }
    },
    {
        id: 'food_watermelon', name: 'Watermelon Slice', rarity: 'common', tags: ['food', 'watermelon', 'fruit'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#2e7d32', null);
            u.circle(g, 0, 0, 0.8 * r, '#ef5350', null);
            const seeds = [[-0.4, -0.3], [0.4, -0.3], [0, -0.15], [-0.45, 0.1], [0.45, 0.1], [-0.2, 0.3], [0.2, 0.3], [0, 0.5]];
            for (const [x, y] of seeds) {
                u.ellipse(g, x * r, y * r, 0.05 * r, 0.09 * r, 0, '#212121', null);
            }
        }
    },
    {
        id: 'food_egg', name: 'Fried Egg', rarity: 'common', tags: ['food', 'egg'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, 0, 0.95 * r, 0.8 * r, 0, '#ffffff', '#e0e0e0', 2);
            u.circle(g, 0, 0, 0.35 * r, '#ffca28', '#f9a825', 2);
        }
    },
    {
        id: 'food_cheese', name: 'Cheese', rarity: 'rare', tags: ['food', 'cheese'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffee58', '#fbc02d', 2);
            u.circle(g, -0.45 * r, -0.25 * r, 0.2 * r, '#fbc02d', null);
            u.circle(g, 0.3 * r, -0.4 * r, 0.14 * r, '#fbc02d', null);
            u.circle(g, 0.4 * r, 0.3 * r, 0.2 * r, '#fbc02d', null);
            u.circle(g, -0.1 * r, 0.4 * r, 0.13 * r, '#fbc02d', null);
            u.circle(g, 0, -0.05 * r, 0.12 * r, '#fbc02d', null);
        }
    },
    {
        id: 'food_burger', name: 'Burger', rarity: 'rare', tags: ['food', 'burger'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#d7a05a', null);
            g.save();
            g.beginPath();
            g.arc(0, 0, r, 0, Math.PI * 2);
            g.clip();
            u.rect(g, -r, -0.6 * r, 2 * r, 0.45 * r, '#d7a05a', null);
            u.rect(g, -r, -0.15 * r, 2 * r, 0.25 * r, '#43a047', null);
            u.rect(g, -r, 0.1 * r, 2 * r, 0.3 * r, '#5d4037', null);
            u.rect(g, -r, 0.4 * r, 2 * r, 0.6 * r, '#d7a05a', null);
            g.restore();
            u.circle(g, 0, 0, r, null, '#8d5524', 2);
        }
    },
    {
        id: 'food_sushi', name: 'Sushi Roll', rarity: 'rare', tags: ['food', 'sushi'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#1b1b1b', null);
            u.circle(g, 0, 0, 0.78 * r, '#ffffff', null);
            u.circle(g, 0, 0, 0.4 * r, '#ff7043', null);
        }
    },
    {
        id: 'food_goldegg', name: 'Golden Egg', rarity: 'epic', tags: ['food', 'egg', 'gold'], fx: 'sparkle',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r,
                u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#fff9c4', '#ffd54f', '#b8860b']),
                '#8d6e00', 2);
            u.ellipse(g, -0.35 * r, -0.35 * r, 0.22 * r, 0.14 * r, -0.6, 'rgba(255,255,255,0.9)', null);
            u.circle(g, -0.2 * r, -0.5 * r, 0.07 * r, 'rgba(255,255,255,0.95)', null);
        }
    },
]);
// ---- cosmetics/packs/ball-d-gem.js
Cosmetics.define({ pack: 'ball-d-gem', category: 'ball', author: 'helper' }, (u) => [
    {
        id: 'gem_ruby', name: 'Ruby', rarity: 'common', tags: ['gem', 'red'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#ff6b7a', '#c4001f', '#5a0010']), null);
            u.poly(g, [[0, -r], [0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.6 * r, -0.4 * r]], 'rgba(255,255,255,0.25)', null);
            u.poly(g, [[-0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.7 * r, 0.3 * r]], 'rgba(0,0,0,0.18)', null);
            u.poly(g, [[0.6 * r, -0.4 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r]], 'rgba(255,255,255,0.1)', null);
            u.poly(g, [[-0.7 * r, 0.3 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r], [0, r]], 'rgba(0,0,0,0.15)', null);
            u.circle(g, 0, 0, r, null, '#3a0009', 2);
        }
    },
    {
        id: 'gem_emerald', name: 'Emerald', rarity: 'common', tags: ['gem', 'green'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#6ee7a0', '#00a152', '#00421f']), null);
            u.poly(g, [[0, -r], [0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.6 * r, -0.4 * r]], 'rgba(255,255,255,0.25)', null);
            u.poly(g, [[-0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.7 * r, 0.3 * r]], 'rgba(0,0,0,0.18)', null);
            u.poly(g, [[0.6 * r, -0.4 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r]], 'rgba(255,255,255,0.1)', null);
            u.poly(g, [[-0.7 * r, 0.3 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r], [0, r]], 'rgba(0,0,0,0.15)', null);
            u.circle(g, 0, 0, r, null, '#00291a', 2);
        }
    },
    {
        id: 'gem_sapphire', name: 'Sapphire', rarity: 'common', tags: ['gem', 'blue'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#6fb7ff', '#0747c4', '#031a4d']), null);
            u.poly(g, [[0, -r], [0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.6 * r, -0.4 * r]], 'rgba(255,255,255,0.25)', null);
            u.poly(g, [[-0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.7 * r, 0.3 * r]], 'rgba(0,0,0,0.18)', null);
            u.poly(g, [[0.6 * r, -0.4 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r]], 'rgba(255,255,255,0.1)', null);
            u.poly(g, [[-0.7 * r, 0.3 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r], [0, r]], 'rgba(0,0,0,0.15)', null);
            u.circle(g, 0, 0, r, null, '#021033', 2);
        }
    },
    {
        id: 'gem_amber', name: 'Amber', rarity: 'common', tags: ['gem', 'orange'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#ffd166', '#f08a00', '#8a4300']), null);
            u.poly(g, [[0, -r], [0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.6 * r, -0.4 * r]], 'rgba(255,255,255,0.25)', null);
            u.poly(g, [[-0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.7 * r, 0.3 * r]], 'rgba(0,0,0,0.18)', null);
            u.poly(g, [[0.6 * r, -0.4 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r]], 'rgba(255,255,255,0.1)', null);
            u.poly(g, [[-0.7 * r, 0.3 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r], [0, r]], 'rgba(0,0,0,0.15)', null);
            u.circle(g, 0.2 * r, 0.25 * r, 0.22 * r, 'rgba(90,30,0,0.55)', null);
            u.circle(g, 0.15 * r, 0.2 * r, 0.08 * r, 'rgba(255,255,255,0.5)', null);
            u.circle(g, 0, 0, r, null, '#5a2b00', 2);
        }
    },
    {
        id: 'gem_amethyst', name: 'Amethyst', rarity: 'common', tags: ['gem', 'purple'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#c79bff', '#7b2fd1', '#2e0a5c']), null);
            u.poly(g, [[0, -r], [0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.6 * r, -0.4 * r]], 'rgba(255,255,255,0.25)', null);
            u.poly(g, [[-0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.7 * r, 0.3 * r]], 'rgba(0,0,0,0.18)', null);
            u.poly(g, [[0.6 * r, -0.4 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r]], 'rgba(255,255,255,0.1)', null);
            u.poly(g, [[-0.7 * r, 0.3 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r], [0, r]], 'rgba(0,0,0,0.15)', null);
            u.circle(g, 0, 0, r, null, '#1c0538', 2);
        }
    },
    {
        id: 'gem_pearl', name: 'Pearl', rarity: 'common', tags: ['gem', 'white'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.35 * r, -0.35 * r, 0.1 * r, 0, 0, r, ['#ffffff', '#ffe4ec', '#e8b4c4']), null);
            u.ellipse(g, -0.35 * r, -0.4 * r, 0.3 * r, 0.18 * r, -0.6, 'rgba(255,255,255,0.9)', null);
            u.circle(g, 0, 0, r, null, '#c98aa0', 2);
        }
    },
    {
        id: 'gem_opal', name: 'Opal', rarity: 'rare', tags: ['gem', 'rainbow'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#ffffff', '#f4f1f7', '#d9d4e3']), null);
            u.ellipse(g, -0.4 * r, -0.3 * r, 0.45 * r, 0.25 * r, -0.5, 'rgba(255,170,220,0.7)', null);
            u.ellipse(g, 0.3 * r, -0.4 * r, 0.4 * r, 0.22 * r, 0.4, 'rgba(160,220,255,0.7)', null);
            u.ellipse(g, 0.4 * r, 0.3 * r, 0.4 * r, 0.2 * r, -0.2, 'rgba(180,255,190,0.65)', null);
            u.ellipse(g, -0.3 * r, 0.4 * r, 0.35 * r, 0.2 * r, 0.3, 'rgba(255,230,150,0.7)', null);
            u.ellipse(g, 0.05 * r, 0.05 * r, 0.25 * r, 0.15 * r, 0.8, 'rgba(210,180,255,0.6)', null);
            u.circle(g, 0, 0, r, null, '#9a93ad', 2);
        }
    },
    {
        id: 'gem_diamond', name: 'Diamond', rarity: 'rare', tags: ['gem', 'white'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#ffffff', '#cfe9ff', '#7fb3e0']), null);
            u.poly(g, [[0, -r], [0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.6 * r, -0.4 * r]], 'rgba(255,255,255,0.7)', null);
            u.poly(g, [[-0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.7 * r, 0.3 * r]], 'rgba(120,170,220,0.35)', null);
            u.poly(g, [[0.6 * r, -0.4 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r]], 'rgba(255,255,255,0.2)', null);
            u.poly(g, [[-0.7 * r, 0.3 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r], [0, r]], 'rgba(90,140,200,0.3)', null);
            u.line(g, [[-0.6 * r, -0.4 * r], [0, -0.1 * r], [0.6 * r, -0.4 * r]], 'rgba(255,255,255,0.9)', 2);
            u.star(g, -0.45 * r, -0.5 * r, 0.22 * r, 0.05 * r, 4, '#ffffff', null);
            u.circle(g, 0, 0, r, null, '#4f7fb8', 2);
        }
    },
    {
        id: 'gem_obsidian', name: 'Obsidian', rarity: 'rare', tags: ['gem', 'black'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#3a3346', '#14101c', '#050309']), null);
            u.ellipse(g, -0.35 * r, -0.4 * r, 0.3 * r, 0.14 * r, -0.6, 'rgba(255,255,255,0.45)', null);
            u.circle(g, 0, 0, 0.82 * r, null, '#b388ff', 3);
            u.circle(g, 0, 0, r, null, '#7e4fd6', 2);
        }
    },
    {
        id: 'gem_crystal', name: 'Crystal Heart', rarity: 'epic', tags: ['gem', 'heart'], fx: 'sparkle',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#ffb3de', '#ff3d9a', '#8a0a4f']), null);
            u.poly(g, [[0, -r], [0.6 * r, -0.4 * r], [0, -0.1 * r], [-0.6 * r, -0.4 * r]], 'rgba(255,255,255,0.22)', null);
            u.poly(g, [[-0.7 * r, 0.3 * r], [0, -0.1 * r], [0.7 * r, 0.3 * r], [0, r]], 'rgba(60,0,30,0.18)', null);
            g.save();
            g.beginPath();
            g.moveTo(0, 0.35 * r);
            g.bezierCurveTo(-0.9 * r, -0.2 * r, -0.5 * r, -0.9 * r, 0, -0.4 * r);
            g.bezierCurveTo(0.5 * r, -0.9 * r, 0.9 * r, -0.2 * r, 0, 0.35 * r);
            g.closePath();
            g.fillStyle = u.radial(g, -0.15 * r, -0.2 * r, 0.05 * r, 0, -0.1 * r, 0.6 * r, ['#ffffff', '#ffd6ec', '#ff7fbf']);
            g.shadowColor = 'rgba(255,255,255,0.9)';
            g.shadowBlur = 0.3 * r;
            g.fill();
            g.restore();
            u.star(g, 0.55 * r, -0.55 * r, 0.16 * r, 0.04 * r, 4, 'rgba(255,255,255,0.95)', null);
            u.star(g, -0.5 * r, 0.45 * r, 0.12 * r, 0.03 * r, 4, 'rgba(255,255,255,0.95)', null);
            u.circle(g, 0, 0, r, null, '#8a0a4f', 2);
        }
    },
]);
// ---- cosmetics/packs/ball-d-space.js
Cosmetics.define({ pack: 'ball-d-space', category: 'ball', author: 'helper' }, (u) => [
    {
        id: 'space_moon', name: 'Moon', rarity: 'common', tags: ['space', 'grey'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#bdbdbd', '#616161', 2);
            u.circle(g, -0.35 * r, -0.2 * r, 0.28 * r, '#9e9e9e', null);
            u.circle(g, 0.3 * r, 0.3 * r, 0.22 * r, '#9e9e9e', null);
            u.circle(g, 0.1 * r, -0.5 * r, 0.14 * r, '#8a8a8a', null);
        }
    },
    {
        id: 'space_mars', name: 'Mars', rarity: 'common', tags: ['space', 'red'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#e64a19', '#8d2a0b', 2);
            u.line(g, [[-0.9 * r, -0.4 * r], [0.9 * r, -0.2 * r]], '#bf360c', 0.12 * r, 'round');
            u.line(g, [[-0.8 * r, 0.2 * r], [0.8 * r, 0.45 * r]], '#ff8a65', 0.1 * r, 'round');
            u.line(g, [[-0.6 * r, 0.7 * r], [0.6 * r, 0.75 * r]], '#bf360c', 0.1 * r, 'round');
        }
    },
    {
        id: 'space_earth', name: 'Earth', rarity: 'common', tags: ['space', 'blue'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#1e88e5', '#0d47a1', 2);
            u.ellipse(g, -0.35 * r, -0.2 * r, 0.42 * r, 0.3 * r, 0.3, '#43a047', null);
            u.ellipse(g, 0.4 * r, 0.3 * r, 0.35 * r, 0.25 * r, -0.2, '#43a047', null);
            u.ellipse(g, 0.1 * r, -0.65 * r, 0.22 * r, 0.12 * r, 0, '#ffffff', null);
            u.ellipse(g, -0.5 * r, 0.6 * r, 0.25 * r, 0.12 * r, 0, '#ffffff', null);
            u.ellipse(g, 0.55 * r, -0.4 * r, 0.2 * r, 0.1 * r, 0, '#ffffff', null);
        }
    },
    {
        id: 'space_jupiter', name: 'Jupiter', rarity: 'common', tags: ['space', 'tan'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#d7ccc8', null);
            g.save();
            g.beginPath();
            g.arc(0, 0, r, 0, Math.PI * 2);
            g.clip();
            u.rect(g, -r, -0.55 * r, 2 * r, 0.3 * r, '#d7a86e', null);
            u.rect(g, -r, -0.2 * r, 2 * r, 0.3 * r, '#8d6e63', null);
            u.rect(g, -r, 0.15 * r, 2 * r, 0.25 * r, '#bcaaa4', null);
            u.rect(g, -r, 0.5 * r, 2 * r, 0.3 * r, '#6d4c41', null);
            g.restore();
            u.circle(g, 0, 0, r, null, '#5d4037', 2);
        }
    },
    {
        id: 'space_comet', name: 'Comet', rarity: 'common', tags: ['space', 'ice'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, 0, 0, 0, 0, 0, r, ['#ffffff', '#b3e5fc', '#4fc3f7']), '#0288d1', 2);
            u.circle(g, 0, 0, 0.35 * r, '#ffffff', null);
        }
    },
    {
        id: 'space_saturn', name: 'Saturn', rarity: 'rare', tags: ['space', 'gold', 'ring'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, 0.85 * r, u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, 0.9 * r, ['#fff8e1', '#f5e6a8', '#d4b865']), null);
            u.ellipse(g, 0, 0, 1.2 * r, 0.35 * r, -0.4, null, '#c9a227', 0.14 * r);
        }
    },
    {
        id: 'space_sun', name: 'Sun', rarity: 'rare', tags: ['space', 'fire', 'bright'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, 1.2 * r, 'rgba(255,193,7,0.35)', null);
            u.circle(g, 0, 0, r, u.radial(g, -0.2 * r, -0.2 * r, 0.1 * r, 0, 0, r, ['#fff59d', '#ffb300', '#ff6f00']), '#e65100', 2);
        }
    },
    {
        id: 'space_nebula', name: 'Nebula', rarity: 'rare', tags: ['space', 'purple', 'pink'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, u.radial(g, 0.2 * r, -0.2 * r, 0.1 * r, 0, 0, r, ['#f48fb1', '#8e24aa', '#311b92']), '#4a148c', 2);
            u.line(g, [[-0.8 * r, -0.3 * r], [-0.3 * r, -0.6 * r], [0.2 * r, -0.2 * r], [0.7 * r, -0.5 * r]], '#f8bbd0', 0.12 * r, 'round');
            u.line(g, [[-0.6 * r, 0.4 * r], [-0.1 * r, 0.1 * r], [0.4 * r, 0.5 * r], [0.8 * r, 0.2 * r]], '#ce93d8', 0.12 * r, 'round');
            u.circle(g, 0.3 * r, 0.1 * r, 0.14 * r, '#ffffff', null);
        }
    },
    {
        id: 'space_blackhole', name: 'Black Hole', rarity: 'epic', tags: ['space', 'dark', 'void'], fx: 'sparkle',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#000000', '#37474f', 2);
            u.ellipse(g, 0, 0, 1.15 * r, 0.38 * r, -0.3, null, '#ff9800', 0.2 * r);
            u.ellipse(g, 0, 0, 1.15 * r, 0.38 * r, -0.3, null, '#fff3e0', 0.07 * r);
            u.circle(g, 0, 0, 0.6 * r, '#000000', null);
        }
    },
    {
        id: 'space_supernova', name: 'Supernova', rarity: 'epic', tags: ['space', 'burst', 'fire'], fx: 'fire',
        draw(g, c) {
            const r = c.r;
            u.star(g, 0, 0, 1.2 * r, 0.55 * r, 12, '#ffee58', '#ffb300', 2);
            u.circle(g, 0, 0, 0.8 * r, u.radial(g, 0, 0, 0, 0, 0, 0.8 * r, ['#ffffff', '#fff59d']), null);
        }
    },
]);
// ---- cosmetics/packs/ball-d-sport.js
Cosmetics.define({ pack: 'ball-d-sport', category: 'ball', author: 'helper' }, (u) => [
    {
        id: 'sport_tennis', name: 'Tennis', rarity: 'common', tags: ['sport', 'tennis'], trail: '217,249,157', goal: ['#d9f99d', '#ffffff'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#d9f99d', '#a3e635', 2);
            g.beginPath(); g.strokeStyle = '#ffffff'; g.lineWidth = 0.12 * r;
            g.moveTo(-0.8 * r, -0.6 * r); g.quadraticCurveTo(0, -0.1 * r, -0.5 * r, 0.7 * r); g.stroke();
            g.beginPath(); g.moveTo(0.8 * r, -0.6 * r); g.quadraticCurveTo(0, 0.1 * r, 0.5 * r, 0.7 * r); g.stroke();
        }
    },
    {
        id: 'sport_basket', name: 'Basketball', rarity: 'common', tags: ['sport', 'basketball'], trail: '249,115,22', goal: ['#f97316', '#fb923c'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#f97316', '#7c2d12', 2);
            u.line(g, [[0, -r], [0, r]], '#111827', 0.1 * r);
            u.line(g, [[-r, 0], [r, 0]], '#111827', 0.1 * r);
            g.beginPath(); g.strokeStyle = '#111827'; g.lineWidth = 0.1 * r;
            g.moveTo(-0.7 * r, -0.7 * r); g.quadraticCurveTo(-0.1 * r, 0, -0.7 * r, 0.7 * r); g.stroke();
            g.beginPath(); g.moveTo(0.7 * r, -0.7 * r); g.quadraticCurveTo(0.1 * r, 0, 0.7 * r, 0.7 * r); g.stroke();
        }
    },
    {
        id: 'sport_volley', name: 'Volleyball', rarity: 'common', tags: ['sport', 'volleyball'], trail: '59,130,246', goal: ['#2563eb', '#facc15'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff', '#94a3b8', 2);
            u.poly(g, [[-0.9 * r, -0.1 * r], [-0.1 * r, -0.8 * r], [0.4 * r, -0.5 * r], [-0.5 * r, 0.3 * r]], '#2563eb', null);
            u.poly(g, [[0.5 * r, 0.3 * r], [0.9 * r, -0.2 * r], [0.6 * r, 0.7 * r], [0.1 * r, 0.8 * r]], '#facc15', null);
        }
    },
    {
        id: 'sport_rugby', name: 'Rugby Ball', rarity: 'common', tags: ['sport', 'rugby'], trail: '141,85,36', goal: ['#8d5524', '#ffffff'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#8d5524', '#3f1d0b', 2);
            u.line(g, [[-0.7 * r, 0], [0.7 * r, 0]], '#ffffff', 0.1 * r);
            [-0.5, -0.25, 0, 0.25, 0.5].forEach((x) => {
                u.line(g, [[x * r, -0.14 * r], [x * r, 0.14 * r]], '#ffffff', 0.07 * r);
            });
        }
    },
    {
        id: 'sport_bowling', name: 'Bowling Ball', rarity: 'common', tags: ['sport', 'bowling'], trail: '100,116,139', goal: ['#1e293b', '#94a3b8'],
        draw(g, c) {
            const r = c.r;
            const shade = u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#475569', '#1e293b', '#020617']);
            u.circle(g, 0, 0, r, shade, '#000000', 2);
            g.beginPath(); g.strokeStyle = 'rgba(148,163,184,0.35)'; g.lineWidth = 0.08 * r;
            g.arc(0.2 * r, 0.3 * r, 0.5 * r, 0, Math.PI * 1.5); g.stroke();
            u.ellipse(g, -0.5 * r, 0.3 * r, 0.2 * r, 0.1 * r, -0.6, 'rgba(255,255,255,0.5)', null);
            u.circle(g, -0.25 * r, -0.5 * r, 0.13 * r, '#020617', '#94a3b8', 1);
            u.circle(g, 0.2 * r, -0.5 * r, 0.13 * r, '#020617', '#94a3b8', 1);
            u.circle(g, 0, -0.15 * r, 0.13 * r, '#020617', '#94a3b8', 1);
        }
    },
    {
        id: 'sport_pingpong', name: 'Ping Pong', rarity: 'common', tags: ['sport', 'table tennis'], trail: '226,232,240', goal: ['#ffffff', '#f97316'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff', '#cbd5e1', 2);
            u.circle(g, 0.45 * r, -0.35 * r, 0.2 * r, '#f97316', null);
        }
    },
    {
        id: 'sport_golf', name: 'Golf Ball', rarity: 'rare', tags: ['sport', 'golf'], trail: '203,213,225', goal: ['#ffffff', '#cbd5e1'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff', '#cbd5e1', 2);
            [[-0.4, -0.4], [0, -0.45], [0.4, -0.4], [-0.5, 0], [-0.15, -0.1], [0.2, -0.1], [0.5, 0.05], [-0.3, 0.35], [0.1, 0.35], [0.45, 0.4]].forEach((p) => {
                u.circle(g, p[0] * r, p[1] * r, 0.1 * r, '#cbd5e1', null);
            });
        }
    },
    {
        id: 'sport_baseball', name: 'Baseball', rarity: 'rare', tags: ['sport', 'baseball'], trail: '239,68,68', goal: ['#ffffff', '#dc2626'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#ffffff', '#e2e8f0', 2);
            g.beginPath(); g.strokeStyle = '#dc2626'; g.lineWidth = 0.1 * r; g.setLineDash([0.12 * r, 0.1 * r]);
            g.moveTo(-0.7 * r, -0.5 * r); g.quadraticCurveTo(-0.3 * r, 0, -0.7 * r, 0.5 * r); g.stroke();
            g.beginPath(); g.moveTo(0.7 * r, -0.5 * r); g.quadraticCurveTo(0.3 * r, 0, 0.7 * r, 0.5 * r); g.stroke();
            g.setLineDash([]);
        }
    },
    {
        id: 'sport_hockey', name: 'Puck Ball', rarity: 'epic', tags: ['sport', 'hockey', 'ice'], trail: '125,211,252', goal: ['#111827', '#cbd5e1', '#7dd3fc'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0, r, '#111827', '#000000', 2);
            u.circle(g, 0, 0, 0.6 * r, null, '#cbd5e1', 0.16 * r);
        }
    },
    {
        id: 'sport_trophy', name: 'Trophy Ball', rarity: 'legendary', tags: ['sport', 'trophy', 'gold'], anim: true, fx: 'sparkle', trail: '253,224,71', goal: ['#fde047', '#facc15', '#fff7ad'],
        draw(g, c) {
            const r = c.r;
            const pulse = 1 + 0.06 * Math.sin(c.t / 250);
            const gold = u.radial(g, -0.3 * r, -0.3 * r, 0.1 * r, 0, 0, r, ['#fff7ad', '#facc15', '#b45309']);
            u.circle(g, 0, 0, r, gold, '#92400e', 2);
            u.star(g, 0, 0, 0.6 * r * pulse, 0.26 * r * pulse, 5, '#fff7ad', '#b45309', 1.5);
            u.star(g, 0.72 * r, -0.62 * r, 0.16 * r * pulse, 0.06 * r, 4, '#ffffff', null);
            u.star(g, -0.7 * r, 0.6 * r, 0.12 * r * pulse, 0.05 * r, 4, '#ffffff', null);
        }
    },
]);
// ---- cosmetics/packs/boots-c-blaze.js
Cosmetics.define({ pack: 'boots-c-blaze', category: 'boots', author: 'helper' }, (u) => [
    {
        id: 'blaze_ember', name: 'Ember Kicks', rarity: 'common', tags: ['elemental', 'fire'],
        colors: ['#fb923c', '#7f1d1d'],
    },
    {
        id: 'blaze_frost', name: 'Frostbite', rarity: 'common', tags: ['elemental', 'ice'],
        colors: ['#e0f2fe', '#a5f3fc'],
    },
    {
        id: 'blaze_sprout', name: 'Sprout', rarity: 'common', tags: ['elemental', 'nature'],
        colors: ['#4ade80', '#78350f'],
    },
    {
        id: 'blaze_sand', name: 'Dune Walkers', rarity: 'common', tags: ['elemental', 'earth'],
        colors: ['#d6b48a', '#78350f'],
    },
    {
        id: 'blaze_storm', name: 'Stormers', rarity: 'common', tags: ['elemental', 'storm'],
        colors: ['#4b5563', '#facc15'],
    },
    {
        id: 'blaze_tidal', name: 'Tidal', rarity: 'common', tags: ['elemental', 'water'],
        colors: ['#14b8a6', '#1e3a8a'],
    },
    {
        id: 'blaze_magma', name: 'Magma Steps', rarity: 'rare', tags: ['elemental', 'fire', 'lava'],
        colors: ['#111111', '#ea580c'],
        over(g, c, x) {
            const r = c.r;
            u.line(g, [[x - 0.15 * r, 1.4 * r], [x - 0.05 * r, 1.6 * r], [x - 0.18 * r, 1.8 * r]], '#fb923c', 0.06 * r, 'round');
            u.line(g, [[x + 0.05 * r, 1.5 * r], [x + 0.2 * r, 1.7 * r], [x + 0.08 * r, 1.95 * r]], '#f97316', 0.06 * r, 'round');
            u.line(g, [[x - 0.02 * r, 2.0 * r], [x + 0.12 * r, 2.2 * r]], '#fdba74', 0.05 * r, 'round');
        },
    },
    {
        id: 'blaze_volt', name: 'Voltage', rarity: 'rare', tags: ['elemental', 'storm', 'electric'],
        colors: ['#facc15', '#111111'],
        over(g, c, x) {
            const r = c.r;
            u.line(g, [[x - 0.1 * r, 1.5 * r], [x + 0.06 * r, 1.8 * r], [x - 0.06 * r, 1.8 * r], [x + 0.1 * r, 2.1 * r]], '#000000', 0.08 * r, 'round');
        },
    },
    {
        id: 'blaze_inferno', name: 'Inferno', rarity: 'epic', tags: ['elemental', 'fire', 'flame'],
        colors: ['#dc2626', '#7c2d12'], anim: true,
        under(g, c, x) {
            const r = c.r;
            const f = 0.5 + 0.5 * Math.sin(c.t / 120);
            for (const dx of [-0.35, 0, 0.35]) {
                const h = (0.7 + 0.35 * f) * r;
                const cx = x + dx * r;
                u.poly(g, [[cx - 0.14 * r, 2.5 * r], [cx + 0.14 * r, 2.5 * r], [cx, 2.5 * r - h]], '#f97316', null);
                const h2 = (0.45 + 0.25 * (1 - f)) * r;
                u.poly(g, [[cx - 0.07 * r, 2.5 * r], [cx + 0.07 * r, 2.5 * r], [cx, 2.5 * r - h2]], '#facc15', null);
            }
        },
    },
    {
        id: 'blaze_aurora', name: 'Aurora Treads', rarity: 'legendary', tags: ['elemental', 'light', 'aurora'],
        colors: ['#7e22ce', '#2dd4bf'], anim: true,
        over(g, c, x) {
            const r = c.r;
            const p = (c.t / 1000) % 1;
            const sx = x + (-0.3 + 0.6 * p) * r;
            u.line(g, [[sx, 1.6 * r], [sx + 0.1 * r, 1.82 * r]], 'rgba(255,255,255,0.8)', 0.08 * r, 'round');
            u.line(g, [[x - 0.3 * r, 1.74 * r], [x + 0.3 * r, 1.74 * r]], 'rgba(45,212,191,0.7)', 0.05 * r, 'round');
        },
    },
]);
// ---- cosmetics/packs/boots-c-critter.js
Cosmetics.define({ pack: 'boots-c-critter', category: 'boots', author: 'helper' }, (u) => [
    {
        id: 'critter_kitty', name: 'Kitty Paws', rarity: 'common', tags: ['animal', 'kitty'],
        colors: ['#cfd3d8', '#f9a8d4'],
    },
    {
        id: 'critter_pup', name: 'Puppy Paws', rarity: 'common', tags: ['animal', 'puppy'],
        colors: ['#d2a679', '#6b4423'],
    },
    {
        id: 'critter_bunny', name: 'Bunny Hops', rarity: 'common', tags: ['animal', 'bunny'],
        colors: ['#ffffff', '#f9a8d4'],
    },
    {
        id: 'critter_frog', name: 'Froggy', rarity: 'common', tags: ['animal', 'frog'],
        colors: ['#4caf50', '#cddc39'],
    },
    {
        id: 'critter_duck', name: 'Duck Feet', rarity: 'common', tags: ['animal', 'duck'],
        colors: ['#ff9800', '#e65100'],
    },
    {
        id: 'critter_panda', name: 'Panda Paws', rarity: 'common', tags: ['animal', 'panda'],
        colors: ['#ffffff', '#1a1a1a'],
    },
    {
        id: 'critter_tiger', name: 'Tiger Toes', rarity: 'rare', tags: ['animal', 'tiger'],
        colors: ['#ff8c1a', '#111111'],
        over(g, c, x) {
            const r = c.r;
            for (const dx of [-0.2, 0.2]) u.line(g, [[x + dx * r, 1.45 * r], [x + (dx + 0.05) * r, 1.85 * r]], '#111111', 0.09 * r);
        },
    },
    {
        id: 'critter_dino', name: 'Dino Claws', rarity: 'rare', tags: ['animal', 'dino'],
        colors: ['#4caf50', '#fff8e1'],
        over(g, c, x) {
            const r = c.r;
            const tx = x + c.look * 0.32 * r;
            for (const by of [1.62, 1.72, 1.82]) {
                u.poly(g, [
                    [tx - c.look * 0.15 * r, (by - 0.07) * r],
                    [tx - c.look * 0.15 * r, (by + 0.07) * r],
                    [tx + c.look * 0.1 * r, by * r],
                ], '#fff8e1', null);
            }
        },
    },
    {
        id: 'critter_dragon', name: 'Dragon Feet', rarity: 'epic', tags: ['animal', 'dragon'],
        colors: ['#c62828', '#ffc107'],
        over(g, c, x) {
            const r = c.r;
            g.save();
            g.strokeStyle = '#ffc107';
            g.lineWidth = 0.06 * r;
            for (const dx of [-0.25, 0.1]) {
                for (const dy of [1.62, 1.78]) {
                    g.beginPath();
                    g.arc(x + dx * r, dy * r, 0.09 * r, 0, Math.PI);
                    g.stroke();
                }
            }
            g.restore();
        },
    },
    {
        id: 'critter_unicorn', name: 'Unicorn Hooves', rarity: 'legendary', tags: ['animal', 'unicorn'],
        colors: ['#ffffff', '#d946ef'], anim: true,
        over(g, c, x) {
            const r = c.r;
            const hue = (c.t / 8) % 360;
            u.rect(g, x - 0.34 * r, 1.84 * r, 0.68 * r, 0.1 * r, 'hsl(' + hue + ',90%,65%)', null);
            const tw = 0.5 + 0.5 * Math.sin(c.t / 200);
            u.star(g, x + 0.25 * r * c.look, 1.45 * r, 0.22 * r * tw, 0.09 * r * tw, 5, '#fde047', null);
        },
    },
]);
// ---- cosmetics/packs/boots-c-knight.js
Cosmetics.define({ pack: 'boots-c-knight', category: 'boots', author: 'helper' }, (u) => [
    {
        id: 'knight_iron', name: 'Iron Greaves', rarity: 'common', tags: ['knight', 'adventure'],
        colors: ['#94a3b8', '#334155'],
    },
    {
        id: 'knight_leather', name: 'Leather Boots', rarity: 'common', tags: ['knight', 'adventure'],
        colors: ['#8d6e63', '#4e342e'],
    },
    {
        id: 'knight_ranger', name: 'Ranger', rarity: 'common', tags: ['knight', 'adventure'],
        colors: ['#166534', '#78350f'],
    },
    {
        id: 'knight_pirate', name: 'Buccaneer', rarity: 'common', tags: ['knight', 'adventure'],
        colors: ['#111111', '#d2b48c'],
    },
    {
        id: 'knight_cowboy', name: 'Rodeo', rarity: 'common', tags: ['knight', 'western'],
        colors: ['#8b5a2b', '#fef3c7'],
    },
    {
        id: 'knight_ninja', name: 'Shadow Steps', rarity: 'common', tags: ['knight', 'adventure'],
        colors: ['#1e293b', '#0a0a0a'],
    },
    {
        id: 'knight_spur', name: 'Spurs', rarity: 'rare', tags: ['knight', 'western'],
        colors: ['#8d6e63', '#cbd5e1'],
        over(g, c, x) { const r = c.r; u.star(g, x - c.look * 0.36 * r, 1.82 * r, 0.12 * r, 0.06 * r, 5, '#cbd5e1', '#64748b', 0.02 * r); },
    },
    {
        id: 'knight_wizard', name: 'Wizard Shoes', rarity: 'rare', tags: ['knight', 'fantasy'],
        colors: ['#7e22ce', '#facc15'],
        over(g, c, x) { const r = c.r; u.star(g, x, 1.8 * r, 0.13 * r, 0.055 * r, 5, '#facc15', null); },
    },
    {
        id: 'knight_royal', name: 'Royal Boots', rarity: 'epic', tags: ['knight', 'fantasy'],
        colors: ['#9b1c1c', '#facc15'],
        over(g, c, x) {
            const r = c.r;
            u.rect(g, x - 0.35 * r, 1.45 * r, 0.7 * r, 0.08 * r, '#facc15', null);
            u.circle(g, x, 1.5 * r, 0.06 * r, '#38bdf8', null);
        },
    },
    {
        id: 'knight_dragonscale', name: 'Dragonscale', rarity: 'legendary', tags: ['knight', 'fantasy'],
        colors: ['#047857', '#facc15'], anim: true,
        over(g, c, x) {
            const r = c.r;
            const sweep = (((c.t / 1000) % 2) - 1) * 0.28 * r;
            u.ellipse(g, x + sweep, 1.66 * r, 0.06 * r, 0.14 * r, 0.4, 'rgba(255,255,255,0.6)', null);
        },
    },
]);
// ---- cosmetics/packs/boots-c-retro.js
Cosmetics.define({ pack: 'boots-c-retro', category: 'boots', author: 'helper' }, (u) => [
    {
        id: 'retro_court', name: 'Court Classics', rarity: 'common', tags: ['retro', 'sport'],
        colors: ['#ffffff', '#d62828'],
    },
    {
        id: 'retro_high', name: 'High Tops', rarity: 'common', tags: ['retro', 'sport'],
        colors: ['#d62828', '#ffffff'],
    },
    {
        id: 'retro_skate', name: 'Skater', rarity: 'common', tags: ['retro', 'street'],
        colors: ['#111111', '#ffffff'],
    },
    {
        id: 'retro_jogger', name: 'Jogger', rarity: 'common', tags: ['retro', 'street'],
        colors: ['#8a8a8a', '#ff7f11'],
    },
    {
        id: 'retro_varsity', name: 'Varsity', rarity: 'common', tags: ['retro', 'team'],
        colors: ['#1d2d5c', '#d4a017'],
    },
    {
        id: 'retro_mint', name: 'Mint Runner', rarity: 'common', tags: ['retro', 'sport'],
        colors: ['#98ffd0', '#ffffff'],
    },
    {
        id: 'retro_stripe', name: 'Three Stripe', rarity: 'rare', tags: ['retro', 'sport'],
        colors: ['#ffffff', '#111111'],
        over(g, c, x) {
            const r = c.r;
            for (const dx of [-0.18, 0, 0.18]) {
                u.line(g, [[x + (dx - 0.12) * r, 1.9 * r], [x + (dx + 0.12) * r, 1.45 * r]], '#1b1b1b', 0.08 * r);
            }
        },
    },
    {
        id: 'retro_checker', name: 'Checker Kicks', rarity: 'rare', tags: ['retro', 'street'],
        colors: ['#ffffff', '#111111'],
        over(g, c, x) {
            const r = c.r;
            const s = 0.16 * r;
            const x0 = x + 0.1 * r;
            const y0 = 1.9 * r;
            for (let row = 0; row < 2; row++) {
                for (let col = 0; col < 2; col++) {
                    u.rect(g, x0 + col * s, y0 + row * s, s, s, (row + col) % 2 === 0 ? '#111111' : '#ffffff', null);
                }
            }
        },
    },
    {
        id: 'retro_neon80', name: 'Neon 80s', rarity: 'epic', tags: ['retro', 'neon'],
        colors: ['#111111', '#ff1493'], anim: true,
        over(g, c, x) {
            const r = c.r;
            const pulse = 0.5 + 0.5 * Math.sin(c.t / 180);
            const alpha = (0.45 + 0.55 * pulse).toFixed(2);
            g.save();
            g.shadowColor = '#00ffff';
            g.shadowBlur = 4 + 6 * pulse;
            u.line(g, [[x - 0.3 * r, 1.78 * r], [x + 0.3 * r, 1.78 * r]], `rgba(0,255,255,${alpha})`, 0.08 * r, 'round');
            g.restore();
        },
    },
    {
        id: 'retro_champ', name: 'Champion Gold', rarity: 'rare', tags: ['retro', 'gold'],
        colors: ['#d4a017', '#ffffff'],
        over(g, c, x) {
            const r = c.r;
            u.star(g, x, 1.7 * r, 0.22 * r, 0.09 * r, 5, '#fff7cc', '#8a6100', 0.03 * r);
        },
    },
]);
// ---- cosmetics/packs/boots-c-sweet.js
Cosmetics.define({ pack: 'boots-c-sweet', category: 'boots', author: 'helper' }, (u) => [
    {
        id: 'sweet_donut', name: 'Donut Dash', rarity: 'common', tags: ['sweet', 'candy'],
        colors: ['#f9a8d4', '#d6b98c'],
    },
    {
        id: 'sweet_cocoa', name: 'Cocoa', rarity: 'common', tags: ['sweet', 'chocolate'],
        colors: ['#5d3a1a', '#fff3e0'],
    },
    {
        id: 'sweet_lemon', name: 'Lemon Drop', rarity: 'common', tags: ['sweet', 'citrus'],
        colors: ['#fde047', '#ffffff'],
    },
    {
        id: 'sweet_berry', name: 'Berry Blast', rarity: 'common', tags: ['sweet', 'fruit'],
        colors: ['#7e22ce', '#f472b6'],
    },
    {
        id: 'sweet_cotton', name: 'Cotton Candy', rarity: 'common', tags: ['sweet', 'candy'],
        colors: ['#bae6fd', '#f472b6'],
    },
    {
        id: 'sweet_cream', name: 'Ice Cream', rarity: 'common', tags: ['sweet', 'dessert'],
        colors: ['#fef3c7', '#6ee7b7'],
    },
    {
        id: 'sweet_sprinkle', name: 'Sprinkles', rarity: 'rare', tags: ['sweet', 'dessert'],
        colors: ['#f9a8d4', '#ffffff'],
        over(g, c, x) {
            const r = c.r;
            const rnd = u.rng(11);
            const cols = ['#facc15', '#38bdf8', '#22c55e', '#a855f7', '#f97316'];
            for (let i = 0; i < 5; i++) {
                const sx = x + (rnd() - 0.5) * 0.8 * r;
                const sy = (1.5 + rnd() * 0.9) * r;
                const ang = rnd() * Math.PI;
                const dx = Math.cos(ang) * 0.1 * r;
                const dy = Math.sin(ang) * 0.1 * r;
                u.line(g, [[sx - dx, sy - dy], [sx + dx, sy + dy]], cols[i % cols.length], 0.07 * r, 'round');
            }
        },
    },
    {
        id: 'sweet_gummy', name: 'Gummy Bears', rarity: 'rare', tags: ['sweet', 'candy'],
        colors: ['#dc2626', '#f97316'],
        over(g, c, x) {
            const r = c.r;
            u.ellipse(g, x - 0.22 * r, 1.7 * r, 0.09 * r, 0.05 * r, -0.4, 'rgba(255,255,255,0.6)', null);
            u.ellipse(g, x + 0.14 * r, 2.05 * r, 0.09 * r, 0.05 * r, -0.4, 'rgba(255,255,255,0.6)', null);
        },
    },
    {
        id: 'sweet_lolli', name: 'Lollipop Swirl', rarity: 'epic', tags: ['sweet', 'candy'],
        colors: ['#ffffff', '#ff1493'],
        over(g, c, x) {
            const r = c.r;
            const pts = [];
            for (let i = 0; i <= 12; i++) {
                const a = (i / 12) * Math.PI * 1.6 - 0.4;
                pts.push([x + Math.cos(a) * 0.3 * r, 2.0 * r + Math.sin(a) * 0.3 * r * 0.6]);
            }
            u.line(g, pts, '#ff69b4', 0.09 * r, 'round');
        },
    },
    {
        id: 'sweet_golden', name: 'Golden Syrup', rarity: 'legendary', tags: ['sweet', 'syrup'],
        colors: ['#f59e0b', '#78350f'], anim: true,
        over(g, c, x) {
            const r = c.r;
            const p = (c.t % 1600) / 1600;
            const sx = x + (-0.28 + 0.56 * p) * r;
            u.ellipse(g, sx, 1.68 * r, 0.06 * r, 0.14 * r, 0.4, 'rgba(255,255,255,0.8)', null);
        },
    },
]);
// ---- cosmetics/packs/hat-b-animal.js
Cosmetics.define({ pack: 'hat-b-animal', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'animal_cat', name: 'Cat Ears', rarity: 'common', tags: ['animal', 'cat'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.95 * r, -1.0 * r], [-0.9 * r, -2.1 * r], [-0.2 * r, -1.2 * r]], '#ff9800', '#e65100', 0.05 * r);
            u.poly(g, [[0.95 * r, -1.0 * r], [0.9 * r, -2.1 * r], [0.2 * r, -1.2 * r]], '#ff9800', '#e65100', 0.05 * r);
            u.poly(g, [[-0.8 * r, -1.1 * r], [-0.78 * r, -1.85 * r], [-0.35 * r, -1.25 * r]], '#f48fb1');
            u.poly(g, [[0.8 * r, -1.1 * r], [0.78 * r, -1.85 * r], [0.35 * r, -1.25 * r]], '#f48fb1');
        }
    },
    {
        id: 'animal_dog', name: 'Puppy Ears', rarity: 'common', tags: ['animal', 'dog'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -1.0 * r, -1.6 * r, 0.32 * r, 0.6 * r, 0.3, '#6d4c41', '#3e2723', 0.04 * r);
            u.ellipse(g, 1.0 * r, -1.6 * r, 0.32 * r, 0.6 * r, -0.3, '#6d4c41', '#3e2723', 0.04 * r);
            u.ellipse(g, -1.0 * r, -1.55 * r, 0.14 * r, 0.35 * r, 0.3, '#a1887f');
            u.ellipse(g, 1.0 * r, -1.55 * r, 0.14 * r, 0.35 * r, -0.3, '#a1887f');
        }
    },
    {
        id: 'animal_fox', name: 'Fox Ears', rarity: 'rare', tags: ['animal', 'fox'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-1.0 * r, -1.0 * r], [-1.0 * r, -2.5 * r], [-0.1 * r, -1.2 * r]], '#ef6c00', '#bf360c', 0.05 * r);
            u.poly(g, [[1.0 * r, -1.0 * r], [1.0 * r, -2.5 * r], [0.1 * r, -1.2 * r]], '#ef6c00', '#bf360c', 0.05 * r);
            u.poly(g, [[-1.0 * r, -2.5 * r], [-0.82 * r, -2.1 * r], [-1.15 * r, -2.1 * r]], '#ffffff');
            u.poly(g, [[1.0 * r, -2.5 * r], [0.82 * r, -2.1 * r], [1.15 * r, -2.1 * r]], '#ffffff');
        }
    },
    {
        id: 'animal_mouse', name: 'Mouse Ears', rarity: 'common', tags: ['animal', 'mouse'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, -0.9 * r, -1.5 * r, 0.5 * r, '#9e9e9e', '#616161', 0.05 * r);
            u.circle(g, 0.9 * r, -1.5 * r, 0.5 * r, '#9e9e9e', '#616161', 0.05 * r);
            u.circle(g, -0.9 * r, -1.5 * r, 0.27 * r, '#f8bbd0');
            u.circle(g, 0.9 * r, -1.5 * r, 0.27 * r, '#f8bbd0');
        }
    },
    {
        id: 'animal_bear', name: 'Bear Cap', rarity: 'common', tags: ['animal', 'bear'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.25 * r, 1.0 * r, 0.3 * r, 0, '#8d6e63', '#4e342e', 0.04 * r);
            u.circle(g, -0.85 * r, -1.45 * r, 0.4 * r, '#8d6e63', '#4e342e', 0.04 * r);
            u.circle(g, 0.85 * r, -1.45 * r, 0.4 * r, '#8d6e63', '#4e342e', 0.04 * r);
            u.ellipse(g, 0, -1.1 * r, 0.45 * r, 0.25 * r, 0, '#d7b58a');
        }
    },
    {
        id: 'animal_panda', name: 'Panda Ears', rarity: 'common', tags: ['animal', 'panda'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.9 * r, -1.2 * r, 1.8 * r, 0.2 * r, '#ffffff', '#212121', 0.04 * r);
            u.circle(g, -0.85 * r, -1.45 * r, 0.4 * r, '#212121');
            u.circle(g, 0.85 * r, -1.45 * r, 0.4 * r, '#212121');
        }
    },
    {
        id: 'animal_unicorn', name: 'Unicorn Horn', rarity: 'rare', tags: ['animal', 'unicorn'],
        draw(g, c) {
            const r = c.r;
            const L = c.look;
            u.poly(g, [[-0.22 * r, -1.2 * r], [0.22 * r, -1.2 * r], [0, -2.9 * r]], '#ffffff', '#b0bec5', 0.04 * r);
            u.poly(g, [[-0.09 * r, -2.5 * r], [0.09 * r, -2.5 * r], [0, -2.9 * r]], '#ffd54f');
            u.line(g, [[-0.2 * r, -1.6 * r], [0.2 * r, -1.8 * r]], '#b0bec5', 0.04 * r, 'round');
            u.line(g, [[-0.16 * r, -2.0 * r], [0.16 * r, -2.2 * r]], '#b0bec5', 0.04 * r, 'round');
            u.circle(g, -0.8 * L * r, -1.2 * r, 0.22 * r, '#e53935');
            u.circle(g, -1.0 * L * r, -1.0 * r, 0.22 * r, '#fdd835');
            u.circle(g, -0.6 * L * r, -1.0 * r, 0.22 * r, '#43a047');
        }
    },
    {
        id: 'animal_bee', name: 'Bee Antennae', rarity: 'common', tags: ['animal', 'bee'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.9 * r, -1.25 * r, 1.8 * r, 0.25 * r, '#fdd835');
            u.rect(g, -0.5 * r, -1.25 * r, 0.16 * r, 0.25 * r, '#212121');
            u.rect(g, -0.1 * r, -1.25 * r, 0.16 * r, 0.25 * r, '#212121');
            u.rect(g, 0.3 * r, -1.25 * r, 0.16 * r, 0.25 * r, '#212121');
            u.line(g, [[-0.4 * r, -1.25 * r], [-0.6 * r, -2.3 * r]], '#212121', 0.07 * r, 'round');
            u.line(g, [[0.4 * r, -1.25 * r], [0.6 * r, -2.3 * r]], '#212121', 0.07 * r, 'round');
            u.circle(g, -0.6 * r, -2.35 * r, 0.12 * r, '#fdd835', '#212121', 0.03 * r);
            u.circle(g, 0.6 * r, -2.35 * r, 0.12 * r, '#fdd835', '#212121', 0.03 * r);
        }
    },
    {
        id: 'animal_rooster', name: 'Rooster Comb', rarity: 'epic', tags: ['animal', 'rooster'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.5 * r, -1.3 * r, 1.0 * r, 0.3 * r, '#e53935', '#b71c1c', 0.04 * r);
            u.circle(g, -0.45 * r, -1.5 * r, 0.28 * r, '#e53935', '#b71c1c', 0.04 * r);
            u.circle(g, 0, -1.7 * r, 0.33 * r, '#e53935', '#b71c1c', 0.04 * r);
            u.circle(g, 0.45 * r, -1.5 * r, 0.28 * r, '#e53935', '#b71c1c', 0.04 * r);
            u.poly(g, [[0.5 * c.look * r, -1.0 * r], [0.7 * c.look * r, -0.8 * r], [0.45 * c.look * r, -0.75 * r]], '#ff5252');
        }
    },
    {
        id: 'animal_phoenix', name: 'Phoenix Crest', rarity: 'legendary', tags: ['animal', 'phoenix'], anim: true,
        draw(g, c) {
            const r = c.r;
            const L = c.look;
            const k = 1 + 0.12 * Math.sin(c.t / 120);
            u.poly(g, [[-1.1 * L * r, -1.0 * r], [-0.6 * L * r, -1.0 * r], [-1.1 * L * r, -2.0 * r * k], [-0.4 * L * r, -1.6 * r]], '#ff7043');
            u.poly(g, [[-0.85 * r, -1.0 * r], [0.85 * r, -1.0 * r], [0.5 * r, -2.2 * r * k], [0, -2.8 * r * k], [-0.5 * r, -2.2 * r * k]], '#e53935');
            u.poly(g, [[-0.6 * r, -1.0 * r], [0.6 * r, -1.0 * r], [0.25 * r, -2.1 * r * k], [0, -2.4 * r * k], [-0.3 * r, -2.0 * r * k]], '#fb8c00');
            u.poly(g, [[-0.35 * r, -1.0 * r], [0.35 * r, -1.0 * r], [0, -1.9 * r * k]], '#ffeb3b');
        }
    },
]);
// ---- cosmetics/packs/hat-b-fantasy.js
Cosmetics.define({ pack: 'hat-b-fantasy', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'fantasy_knight', name: 'Knight Helm', rarity: 'common', tags: ['fantasy', 'silver'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.6 * r, -1.95 * r, 1.2 * r, 0.95 * r, '#cfd8dc', '#90a4ae', 0.05 * r);   // helmet
            u.rect(g, -0.5 * r, -1.5 * r, 1.0 * r, 0.1 * r, '#37474f');                          // visor slit
            u.ellipse(g, 0.1 * c.look * r, -2.25 * r, 0.22 * r, 0.42 * r, 0, '#e53935');          // red plume
        }
    },
    {
        id: 'fantasy_elf', name: 'Elf Circlet', rarity: 'rare', tags: ['fantasy', 'silver'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.85 * r, -1.22 * r, 1.7 * r, 0.22 * r, '#cfd8dc', '#90a4ae', 0.04 * r);  // circlet band
            u.ellipse(g, 0, -1.2 * r, 0.14 * r, 0.2 * r, 0, '#43a047');                          // leaf gem
        }
    },
    {
        id: 'fantasy_dwarf', name: 'Dwarf Helm', rarity: 'common', tags: ['fantasy', 'iron'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.7 * r, -1.95 * r, 1.4 * r, 0.95 * r, '#78909c', '#546e7a', 0.05 * r);   // iron dome
            u.rect(g, -0.78 * r, -1.14 * r, 1.56 * r, 0.14 * r, '#6d4c41');                      // brown beard braid band
        }
    },
    {
        id: 'fantasy_druid', name: 'Druid Wreath', rarity: 'common', tags: ['fantasy', 'nature'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.3 * r, 1.0 * r, 0.2 * r, 0, null, '#2e7d32', 0.2 * r);            // wreath ring
            u.circle(g, -0.95 * r, -1.3 * r, 0.14 * r, '#43a047');                               // leaves
            u.circle(g, -0.5 * r, -1.47 * r, 0.14 * r, '#43a047');
            u.circle(g, 0.5 * r, -1.47 * r, 0.14 * r, '#43a047');
            u.circle(g, 0.95 * r, -1.3 * r, 0.14 * r, '#43a047');
            u.circle(g, -0.25 * r, -1.49 * r, 0.09 * r, '#e53935');                              // red berries
            u.circle(g, 0.25 * r, -1.49 * r, 0.09 * r, '#e53935');
        }
    },
    {
        id: 'fantasy_dragon', name: 'Dragon Helm', rarity: 'rare', tags: ['fantasy', 'red'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.65 * r, -1.95 * r, 1.3 * r, 0.95 * r, '#c62828', '#8e0000', 0.04 * r);  // red scaled helmet
            u.poly(g, [[-0.55 * r, -1.8 * r], [-0.95 * r, -2.5 * r], [-0.35 * r, -1.95 * r]], '#ffc107', '#8d6e63', 0.04 * r);  // left horn
            u.poly(g, [[0.55 * r, -1.8 * r], [0.95 * r, -2.5 * r], [0.35 * r, -1.95 * r]], '#ffc107', '#8d6e63', 0.04 * r);    // right horn
            u.poly(g, [[-0.2 * r, -1.95 * r], [0, -2.25 * r], [0.2 * r, -1.95 * r]], '#ffc107');   // spike
        }
    },
    {
        id: 'fantasy_witch', name: 'Witch Hat', rarity: 'common', tags: ['fantasy', 'black'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.6 * r, -1.15 * r], [0.6 * r, -1.15 * r], [0.35 * c.look * r, -2.9 * r]], '#212121');  // pointed cone
            u.ellipse(g, 0, -1.12 * r, 1.1 * r, 0.18 * r, 0, '#212121');                         // brim
            u.rect(g, -0.5 * r, -1.4 * r, 1.0 * r, 0.22 * r, '#7b1fa2');                         // purple band
            u.rect(g, -0.12 * r, -1.37 * r, 0.24 * r, 0.16 * r, '#ffd54f');                      // buckle
        }
    },
    {
        id: 'fantasy_mage', name: 'Mage Hood', rarity: 'common', tags: ['fantasy', 'blue'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.75 * r, -1.0 * r], [-0.6 * r, -1.5 * r], [-0.2 * r, -2.0 * r], [0.15 * r, -2.7 * r], [0.5 * r, -1.9 * r], [0.75 * r, -1.0 * r]], '#1e88e5', '#0d47a1', 0.05 * r);  // hood
            u.star(g, -0.3 * r, -1.6 * r, 0.14 * r, 0.06 * r, 5, '#eceff1');                     // silver stars
            u.star(g, 0.2 * r, -2.0 * r, 0.12 * r, 0.05 * r, 5, '#eceff1');
            u.star(g, 0, -1.25 * r, 0.1 * r, 0.04 * r, 5, '#eceff1');
        }
    },
    {
        id: 'fantasy_paladin', name: 'Paladin Crest', rarity: 'epic', tags: ['fantasy', 'gold'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.6 * r, -1.9 * r], [-1.7 * r, -2.5 * r], [-1.5 * r, -1.6 * r], [-0.6 * r, -1.3 * r]], '#ffffff', '#b0bec5', 0.04 * r);  // left wing
            u.poly(g, [[0.6 * r, -1.9 * r], [1.7 * r, -2.5 * r], [1.5 * r, -1.6 * r], [0.6 * r, -1.3 * r]], '#ffffff', '#b0bec5', 0.04 * r);    // right wing
            u.rect(g, -0.6 * r, -1.95 * r, 1.2 * r, 0.95 * r, '#ffca28', '#f9a825', 0.05 * r);  // gold helm
            u.rect(g, -0.5 * r, -1.5 * r, 1.0 * r, 0.1 * r, '#5d4037');                          // visor slit
        }
    },
    {
        id: 'fantasy_frost', name: 'Frost Crown', rarity: 'rare', tags: ['fantasy', 'ice'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.8 * r, -1.2 * r, 1.6 * r, 0.2 * r, '#81d4fa', '#4fc3f7', 0.04 * r);    // crown base
            u.poly(g, [[-0.8 * r, -1.2 * r], [-0.6 * r, -2.2 * r], [-0.35 * r, -1.2 * r], [-0.1 * r, -2.6 * r], [0.15 * r, -1.2 * r], [0.4 * r, -2.3 * r], [0.8 * r, -1.2 * r]], '#b3e5fc', '#29b6f6', 0.04 * r);  // icicles
        }
    },
    {
        id: 'fantasy_archmage', name: 'Archmage', rarity: 'legendary', tags: ['fantasy', 'violet'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.7 * r, -1.2 * r], [-0.55 * r, -2.6 * r], [-0.2 * r, -1.9 * r], [0, -3.0 * r], [0.2 * r, -1.9 * r], [0.55 * r, -2.6 * r], [0.7 * r, -1.2 * r]], '#7e57c2', '#4527a0', 0.04 * r);  // tall crown
            u.rect(g, -0.7 * r, -1.2 * r, 1.4 * r, 0.2 * r, '#9575cd', '#4527a0', 0.04 * r);    // band
            const a = c.t / 700;
            for (const k of [0, Math.PI]) {
                const ox = Math.cos(a + k) * 0.95 * r;
                const oy = -2.0 * r + Math.sin(a + k) * 0.35 * r;
                u.circle(g, ox, oy, 0.3 * r, u.radial(g, ox, oy, 0, ox, oy, 0.3 * r, ['rgba(234,128,252,0.9)', 'rgba(234,128,252,0)']));  // glow
                u.circle(g, ox, oy, 0.12 * r, '#f3e5f5');                                       // orb
            }
        }
    },
]);
// ---- cosmetics/packs/hat-b-food.js
Cosmetics.define({ pack: 'hat-b-food', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'food_chef', name: 'Chef Toque', rarity: 'common', tags: ['chef', 'white', 'kitchen'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, -0.5 * r, -1.85 * r, 0.6 * r, '#ffffff', '#bdbdbd', 0.05 * r);
            u.circle(g, 0.5 * r, -1.85 * r, 0.6 * r, '#ffffff', '#bdbdbd', 0.05 * r);
            u.circle(g, 0, -2.25 * r, 0.6 * r, '#ffffff', '#bdbdbd', 0.05 * r);
            u.rect(g, -0.6 * r, -1.95 * r, 1.2 * r, 0.9 * r, '#ffffff');
            u.rect(g, -0.55 * r, -1.25 * r, 1.1 * r, 0.25 * r, '#eeeeee', '#bdbdbd', 0.05 * r);
        }
    },
    {
        id: 'food_pizza', name: 'Pizza Slice', rarity: 'common', tags: ['pizza', 'cheese', 'red'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-1.0 * r, -2.0 * r], [1.0 * r, -2.0 * r], [0, -1.0 * r]], '#ffd54f', '#f9a825', 0.06 * r);
            u.rect(g, -1.05 * r, -2.1 * r, 2.1 * r, 0.2 * r, '#d7a24a', '#a1672a', 0.04 * r);
            u.circle(g, -0.4 * r, -1.7 * r, 0.16 * r, '#c62828');
            u.circle(g, 0.3 * r, -1.6 * r, 0.16 * r, '#c62828');
            u.circle(g, 0, -1.3 * r, 0.13 * r, '#c62828');
        }
    },
    {
        id: 'food_burger', name: 'Burger Bun', rarity: 'common', tags: ['burger', 'bun', 'lettuce'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.95 * r, 0.95 * r, 0.5 * r, 0, '#d98e3a');
            u.circle(g, -0.35 * r, -2.1 * r, 0.06 * r, '#ffffff');
            u.circle(g, 0.1 * r, -2.2 * r, 0.06 * r, '#ffffff');
            u.circle(g, 0.4 * r, -2.05 * r, 0.06 * r, '#ffffff');
            u.poly(g, [[-1.0 * r, -1.5 * r], [-0.6 * r, -1.6 * r], [-0.2 * r, -1.45 * r], [0.2 * r, -1.6 * r], [0.6 * r, -1.45 * r], [1.0 * r, -1.5 * r], [1.0 * r, -1.35 * r], [-1.0 * r, -1.35 * r]], '#66bb6a');
            u.rect(g, -0.9 * r, -1.35 * r, 1.8 * r, 0.22 * r, '#6d4c41');
            u.rect(g, -0.9 * r, -1.13 * r, 1.8 * r, 0.2 * r, '#d98e3a', '#a1672a', 0.04 * r);
        }
    },
    {
        id: 'food_donut', name: 'Donut Ring', rarity: 'rare', tags: ['donut', 'pink', 'sprinkles'], clearTop: true,
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.35 * r, 0.75 * r, 0.35 * r, 0, '#f8bbd0', '#ad1457', 0.1 * r);
            u.ellipse(g, 0, -1.35 * r, 0.25 * r, 0.12 * r, 0, null, '#ad1457', 0.06 * r);
            u.rect(g, -0.55 * r, -1.6 * r, 0.12 * r, 0.05 * r, '#42a5f5');
            u.rect(g, 0.4 * r, -1.6 * r, 0.12 * r, 0.05 * r, '#ffee58');
            u.rect(g, -0.1 * r, -1.7 * r, 0.12 * r, 0.05 * r, '#66bb6a');
            u.rect(g, 0.3 * r, -1.2 * r, 0.12 * r, 0.05 * r, '#ab47bc');
        }
    },
    {
        id: 'food_icecream', name: 'Ice Cream Cone', rarity: 'common', tags: ['icecream', 'waffle', 'strawberry'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.55 * r, -1.8 * r], [0.55 * r, -1.8 * r], [0, -1.0 * r]], '#d7a24a', '#a1672a', 0.05 * r);
            u.line(g, [[-0.4 * r, -1.75 * r], [0.15 * r, -1.3 * r]], '#a1672a', 0.04 * r);
            u.line(g, [[0.4 * r, -1.75 * r], [-0.15 * r, -1.3 * r]], '#a1672a', 0.04 * r);
            u.circle(g, 0, -2.1 * r, 0.55 * r, '#f06292', '#c2185b', 0.05 * r);
        }
    },
    {
        id: 'food_sushi', name: 'Sushi Roll', rarity: 'rare', tags: ['sushi', 'salmon', 'rice'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.7 * r, -1.45 * r, 1.4 * r, 0.45 * r, '#fafafa', '#bdbdbd', 0.05 * r);
            u.rect(g, -0.7 * r, -1.25 * r, 1.4 * r, 0.2 * r, '#2e7d32');
            u.ellipse(g, 0, -1.65 * r, 0.95 * r, 0.3 * r, 0, '#ff7043', '#e64a19', 0.05 * r);
            u.line(g, [[-0.5 * r, -1.7 * r], [-0.1 * r, -1.6 * r], [0.3 * r, -1.7 * r]], '#ffccbc', 0.05 * r, 'round');
        }
    },
    {
        id: 'food_taco', name: 'Taco Hat', rarity: 'common', tags: ['taco', 'yellow', 'lettuce'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-1.2 * r, -1.0 * r], [-0.9 * r, -1.9 * r], [0, -2.4 * r], [0.9 * r, -1.9 * r], [1.2 * r, -1.0 * r]], '#fdd835', '#f9a825', 0.06 * r);
            u.poly(g, [[-1.2 * r, -1.05 * r], [-0.8 * r, -0.8 * r], [-0.4 * r, -1.1 * r], [0, -0.8 * r], [0.4 * r, -1.1 * r], [0.8 * r, -0.8 * r], [1.2 * r, -1.05 * r], [1.2 * r, -0.95 * r], [-1.2 * r, -0.95 * r]], '#66bb6a');
            u.circle(g, -0.3 * r, -1.7 * r, 0.12 * r, '#e53935');
            u.circle(g, 0.4 * r, -1.9 * r, 0.12 * r, '#e53935');
        }
    },
    {
        id: 'food_egg', name: 'Fried Egg', rarity: 'common', tags: ['egg', 'breakfast', 'yolk'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.6 * r, 1.1 * r, 0.6 * r, 0, '#ffffff', '#e0e0e0', 0.05 * r);
            u.circle(g, 0.1 * r, -1.65 * r, 0.4 * r, '#ffb300', '#f57f17', 0.04 * r);
        }
    },
    {
        id: 'food_cake', name: 'Birthday Cake', rarity: 'epic', tags: ['cake', 'candles', 'pink', 'anim'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.75 * r, -1.35 * r, 1.5 * r, 0.35 * r, '#f8bbd0', '#ec407a', 0.04 * r);
            u.rect(g, -0.55 * r, -1.7 * r, 1.1 * r, 0.35 * r, '#f48fb1', '#ec407a', 0.04 * r);
            u.rect(g, -0.35 * r, -2.0 * r, 0.7 * r, 0.3 * r, '#ec407a', '#ad1457', 0.04 * r);
            u.rect(g, -0.2 * r, -2.3 * r, 0.08 * r, 0.3 * r, '#ffffff');
            u.rect(g, -0.04 * r, -2.3 * r, 0.08 * r, 0.3 * r, '#ffffff');
            u.rect(g, 0.12 * r, -2.3 * r, 0.08 * r, 0.3 * r, '#ffffff');
            const flick = 0.03 * r * Math.sin(c.t / 120);
            u.ellipse(g, -0.16 * r, -2.45 * r, 0.08 * r, 0.14 * r + flick, 0, '#ff9800');
            u.ellipse(g, 0, -2.5 * r, 0.09 * r, 0.16 * r - flick, 0, '#ffca28');
            u.ellipse(g, 0.16 * r, -2.45 * r, 0.08 * r, 0.14 * r + flick, 0, '#ff9800');
        }
    },
    {
        id: 'food_goldcrust', name: 'Golden Crust', rarity: 'legendary', tags: ['pie', 'gold', 'crown', 'anim'], anim: true,
        draw(g, c) {
            const r = c.r;
            const gold = u.linear(g, -1.2 * r, -2.5 * r, 1.2 * r, -1.1 * r, ['#ffe082', '#f9a825']);
            u.poly(g, [[-1.2 * r, -1.1 * r], [-1.3 * r, -2.2 * r], [-0.6 * r, -1.6 * r], [0, -2.5 * r], [0.6 * r, -1.6 * r], [1.3 * r, -2.2 * r], [1.2 * r, -1.1 * r]], gold, '#8d6e63', 0.06 * r);
            u.line(g, [[-0.9 * r, -1.25 * r], [0, -1.25 * r], [0.9 * r, -1.25 * r]], '#a1672a', 0.05 * r);
            u.circle(g, 0, -1.9 * r, 0.12 * r, '#e53935');
            const wob = 0.1 * r * Math.sin(c.t / 300);
            u.line(g, [[-0.4 * r, -2.7 * r], [-0.4 * r + wob, -2.9 * r], [-0.4 * r, -3.1 * r]], 'rgba(255,255,255,0.85)', 0.07 * r, 'round');
            u.line(g, [[0.4 * r, -2.7 * r], [0.4 * r - wob, -2.9 * r], [0.4 * r, -3.1 * r]], 'rgba(255,255,255,0.85)', 0.07 * r, 'round');
            const tw = 0.5 + 0.5 * Math.sin(c.t / 200);
            u.star(g, -1.3 * r, -2.6 * r, (0.15 + 0.08 * tw) * r, 0.05 * r, 4, '#fff59d');
            u.star(g, 1.3 * r, -2.8 * r, (0.12 + 0.08 * (1 - tw)) * r, 0.05 * r, 4, '#fff59d');
        }
    },
]);
// ---- cosmetics/packs/hat-b-holiday.js
Cosmetics.define({ pack: 'hat-b-holiday', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'holiday_elf', name: 'Elf Cap', rarity: 'common', tags: ['christmas', 'green'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.6 * r, -1.0 * r], [0.6 * r, -1.0 * r], [0.3 * c.look * r, -2.7 * r]], '#2e7d32', null);
            u.rect(g, -0.68 * r, -1.14 * r, 1.36 * r, 0.18 * r, '#c62828', null);
            u.circle(g, 0.3 * c.look * r, -2.75 * r, 0.18 * r, '#ffd54f', null);
        }
    },
    {
        id: 'holiday_reindeer', name: 'Reindeer Antlers', rarity: 'common', tags: ['christmas', 'animal'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.25 * r, -1.3 * r], [-0.5 * r, -2.1 * r], [-0.95 * r, -2.5 * r]], '#6d4c41', 0.12 * r, 'round');
            u.line(g, [[-0.5 * r, -1.9 * r], [-0.8 * r, -1.95 * r]], '#6d4c41', 0.1 * r, 'round');
            u.line(g, [[0.25 * r, -1.3 * r], [0.5 * r, -2.1 * r], [0.95 * r, -2.5 * r]], '#6d4c41', 0.12 * r, 'round');
            u.line(g, [[0.5 * r, -1.9 * r], [0.8 * r, -1.95 * r]], '#6d4c41', 0.1 * r, 'round');
            u.circle(g, 0, -1.15 * r, 0.2 * r, '#e53935', null);
        }
    },
    {
        id: 'holiday_bunny', name: 'Easter Basket', rarity: 'common', tags: ['easter', 'pastel'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.8 * r, -1.0 * r], [0.8 * r, -1.0 * r], [0.65 * r, -1.5 * r], [-0.65 * r, -1.5 * r]], '#f8bbd0', null);
            u.line(g, [[-0.72 * r, -1.25 * r], [0.72 * r, -1.25 * r]], '#f48fb1', 0.08 * r, 'round');
            u.ellipse(g, -0.35 * r, -1.7 * r, 0.22 * r, 0.28 * r, 0, '#fff59d', null);
            u.ellipse(g, 0.1 * r, -1.85 * r, 0.22 * r, 0.28 * r, 0, '#b2ebf2', null);
            u.ellipse(g, 0.45 * r, -1.6 * r, 0.2 * r, 0.26 * r, 0, '#d1c4e9', null);
        }
    },
    {
        id: 'holiday_cupid', name: 'Cupid Hearts', rarity: 'common', tags: ['valentine', 'pink'], clearTop: true,
        draw(g, c) {
            const r = c.r;
            const heart = (x, y, s, fill) => {
                u.circle(g, x - 0.13 * s * r, y - 0.1 * r, 0.2 * s * r, fill, null);
                u.circle(g, x + 0.13 * s * r, y - 0.1 * r, 0.2 * s * r, fill, null);
                u.poly(g, [[x - 0.32 * s * r, y - 0.05 * r], [x + 0.32 * s * r, y - 0.05 * r], [x, y + 0.35 * s * r]], fill, null);
            };
            u.line(g, [[-0.95 * r, -1.0 * r], [-0.3 * r, -1.3 * r], [0.3 * r, -1.3 * r], [0.95 * r, -1.0 * r]], '#f48fb1', 0.18 * r, 'round');
            heart(-0.75 * r, -2.0 * r, 1.0, '#ec407a');
            heart(0.75 * r, -2.0 * r, 1.0, '#ec407a');
        }
    },
    {
        id: 'holiday_leprechaun', name: 'Leprechaun', rarity: 'rare', tags: ['stpatricks', 'green'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.55 * r, -2.4 * r, 1.1 * r, 1.3 * r, '#2e7d32', null);
            u.ellipse(g, 0, -1.1 * r, 0.95 * r, 0.14 * r, 0, '#1b5e20', null);
            u.rect(g, -0.55 * r, -1.5 * r, 1.1 * r, 0.2 * r, '#1b5e20', null);
            u.rect(g, -0.2 * r, -1.45 * r, 0.4 * r, 0.3 * r, '#ffca28', '#f9a825', 0.04 * r);
            const cx = 0.36 * r, cy = -1.85 * r;
            u.circle(g, cx - 0.09 * r, cy, 0.1 * r, '#66bb6a', null);
            u.circle(g, cx + 0.09 * r, cy, 0.1 * r, '#66bb6a', null);
            u.circle(g, cx, cy - 0.09 * r, 0.1 * r, '#66bb6a', null);
            u.circle(g, cx, cy + 0.09 * r, 0.1 * r, '#66bb6a', null);
        }
    },
    {
        id: 'holiday_turkey', name: 'Turkey Feathers', rarity: 'common', tags: ['thanksgiving', 'autumn'],
        draw(g, c) {
            const r = c.r;
            const angles = [-0.9, -0.45, 0, 0.45, 0.9];
            const tips = ['#ff8f00', '#e53935', '#fdd835', '#e53935', '#ff8f00'];
            for (let i = 0; i < angles.length; i++) {
                const a = angles[i];
                u.ellipse(g, Math.sin(a) * 0.9 * r, -1.2 * r - Math.cos(a) * 0.9 * r, 0.2 * r, 0.75 * r, a, '#6d4c41', null);
            }
            for (let i = 0; i < angles.length; i++) {
                const a = angles[i];
                u.ellipse(g, Math.sin(a) * 1.45 * r, -1.2 * r - Math.cos(a) * 1.45 * r, 0.2 * r, 0.3 * r, a, tips[i], null);
            }
            u.ellipse(g, 0, -1.15 * r, 0.6 * r, 0.2 * r, 0, '#6d4c41', null);
        }
    },
    {
        id: 'holiday_firework', name: 'Firework Burst', rarity: 'rare', tags: ['celebration', 'sparks'], anim: true,
        draw(g, c) {
            const r = c.r;
            const t = c.t;
            const cols = ['#ff1744', '#ffea00', '#00e5ff', '#76ff03', '#d500f9', '#ff9100', '#2979ff'];
            const cx = 0, cy = -1.7 * r;
            for (let i = 0; i < 7; i++) {
                const a = -Math.PI + (i + 0.5) * Math.PI / 7 + Math.sin(t / 400) * 0.1;
                const len = (0.8 + 0.2 * Math.sin(t / 250 + i * 1.3)) * r;
                const x1 = cx + Math.cos(a) * 0.3 * r;
                const y1 = cy + Math.sin(a) * 0.3 * r;
                const x2 = cx + Math.cos(a) * len;
                const y2 = cy + Math.sin(a) * len;
                u.line(g, [[x1, y1], [x2, y2]], cols[i], 0.1 * r, 'round');
            }
            u.circle(g, cx, cy, 0.15 * r, '#fff59d', null);
        }
    },
    {
        id: 'holiday_newyear', name: 'New Year Hat', rarity: 'common', tags: ['party', 'gold'],
        draw(g, c) {
            const r = c.r;
            const rnd = u.rng(5);
            const cols = ['#e53935', '#1e88e5', '#43a047', '#ffffff', '#ec407a'];
            u.poly(g, [[-0.6 * r, -1.0 * r], [0.6 * r, -1.0 * r], [0, -2.8 * r]], '#ffc107', null);
            u.circle(g, 0, -2.85 * r, 0.14 * r, '#ffffff', null);
            for (let i = 0; i < 10; i++) {
                const x = (rnd() - 0.5) * 1.6 * r;
                const y = -1.2 * r - rnd() * 1.4 * r;
                u.circle(g, x, y, 0.07 * r, cols[i % cols.length], null);
            }
        }
    },
    {
        id: 'holiday_snowman', name: 'Snowman Top', rarity: 'epic', tags: ['winter', 'snow'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.5 * r, -2.3 * r, 1.0 * r, 1.2 * r, '#212121', null);
            u.ellipse(g, 0, -1.1 * r, 0.8 * r, 0.14 * r, 0, '#212121', null);
            u.rect(g, -0.5 * r, -1.5 * r, 1.0 * r, 0.2 * r, '#e53935', null);
            u.circle(g, -0.3 * r, -2.35 * r, 0.16 * r, '#ffffff', null);
            u.circle(g, 0.15 * r, -2.42 * r, 0.2 * r, '#ffffff', null);
            u.circle(g, -0.55 * r, -1.12 * r, 0.1 * r, '#ffffff', null);
            u.circle(g, 0.6 * r, -1.05 * r, 0.12 * r, '#ffffff', null);
            u.poly(g, [[0.25 * r, -1.3 * r], [0.5 * r, -1.3 * r], [0.55 * r, -0.95 * r], [0.3 * r, -0.95 * r]], '#e53935', null);
        }
    },
    {
        id: 'holiday_gingerbread', name: 'Gingerbread', rarity: 'legendary', tags: ['christmas', 'candy'], anim: true,
        draw(g, c) {
            const r = c.r;
            const t = c.t;
            u.poly(g, [[-1.5 * r, -1.0 * r], [1.5 * r, -1.0 * r], [0, -2.9 * r]], '#8d5524', null);
            const xs = [-1.2, -0.6, 0, 0.6, 1.2];
            for (let i = 0; i < xs.length; i++) {
                u.circle(g, xs[i] * r, -1.2 * r, 0.18 * r, '#ffffff', null);
            }
            u.circle(g, -0.7 * r, -1.7 * r, 0.14 * r, '#e53935', null);
            u.circle(g, 0.65 * r, -1.75 * r, 0.14 * r, '#43a047', null);
            u.circle(g, 0.1 * r, -2.2 * r, 0.12 * r, '#fdd835', null);
            const lights = [[-0.8, -1.5], [-0.35, -1.9], [0.35, -1.9], [0.8, -1.5], [-0.2, -2.4], [0.2, -2.4]];
            for (let i = 0; i < lights.length; i++) {
                const b = 0.5 + 0.5 * Math.sin(t / 300 + i);
                u.circle(g, lights[i][0] * r, lights[i][1] * r, 0.08 * r, `rgba(255,235,59,${b.toFixed(3)})`, null);
            }
        }
    },
]);
// ---- cosmetics/packs/hat-b-jobs.js
Cosmetics.define({ pack: 'hat-b-jobs', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'jobs_hardhat', name: 'Hard Hat', rarity: 'common', tags: ['jobs', 'construction'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.5 * r, 0.95 * r, 0.5 * r, 0, '#fdd835', '#f9a825', 0.06 * r);
            u.rect(g, -1.0 * r, -1.12 * r, 2.0 * r, 0.14 * r, '#f9a825');
            u.rect(g, -0.1 * r, -2.05 * r, 0.2 * r, 0.3 * r, '#f9a825');
        }
    },
    {
        id: 'jobs_firefighter', name: 'Fire Helmet', rarity: 'common', tags: ['jobs', 'fire'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.5 * r, 0.95 * r, 0.5 * r, 0, '#d32f2f', '#b71c1c', 0.05 * r);
            u.rect(g, -0.95 * r, -1.2 * r, 1.9 * r, 0.22 * r, '#b71c1c');
            u.poly(g, [[-0.35 * r, -1.85 * r], [0.35 * r, -1.85 * r], [0.35 * r, -1.45 * r], [0, -1.2 * r], [-0.35 * r, -1.45 * r]], '#ffca28', '#f9a825', 0.04 * r);
        }
    },
    {
        id: 'jobs_police', name: 'Police Cap', rarity: 'common', tags: ['jobs', 'police'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.8 * r, -1.95 * r, 1.6 * r, 0.95 * r, '#1a237e');
            u.ellipse(g, 0.45 * r * c.look, -1.0 * r, 0.6 * r, 0.14 * r, 0, '#0d1452');
            u.star(g, 0, -1.5 * r, 0.25 * r, 0.11 * r, 5, '#ffca28', '#f9a825', 0.03 * r);
        }
    },
    {
        id: 'jobs_nurse', name: 'Nurse Cap', rarity: 'common', tags: ['jobs', 'medical'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.8 * r, -1.95 * r, 1.6 * r, 0.95 * r, '#ffffff', '#bdbdbd', 0.05 * r);
            u.rect(g, -0.08 * r, -1.8 * r, 0.16 * r, 0.5 * r, '#e53935');
            u.rect(g, -0.25 * r, -1.63 * r, 0.5 * r, 0.16 * r, '#e53935');
        }
    },
    {
        id: 'jobs_pilot', name: 'Pilot Cap', rarity: 'rare', tags: ['jobs', 'aviation'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.45 * r, 0.95 * r, 0.5 * r, 0, '#1a237e');
            u.ellipse(g, 0.4 * r * c.look, -1.0 * r, 0.65 * r, 0.12 * r, 0, '#0d1452');
            u.ellipse(g, -0.35 * r, -1.55 * r, 0.35 * r, 0.14 * r, -0.3, '#ffca28');
            u.ellipse(g, 0.35 * r, -1.55 * r, 0.35 * r, 0.14 * r, 0.3, '#ffca28');
            u.circle(g, 0, -1.55 * r, 0.1 * r, '#f9a825');
        }
    },
    {
        id: 'jobs_miner', name: 'Miner Lamp', rarity: 'common', tags: ['jobs', 'mining'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.45 * r, 0.92 * r, 0.5 * r, 0, '#cfd8dc', '#90a4ae', 0.05 * r);
            u.rect(g, -0.95 * r, -1.1 * r, 1.9 * r, 0.12 * r, '#90a4ae');
            u.circle(g, 0.55 * r * c.look, -1.55 * r, 0.3 * r, 'rgba(255,241,118,0.35)', null);
            u.circle(g, 0.55 * r * c.look, -1.55 * r, 0.18 * r, '#fff59d', '#f9a825', 0.04 * r);
        }
    },
    {
        id: 'jobs_graduate', name: 'Graduation Cap', rarity: 'rare', tags: ['jobs', 'school'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.25 * r, 0.62 * r, 0.22 * r, 0, '#263238');
            u.poly(g, [[0, -2.05 * r], [1.2 * r, -1.6 * r], [0, -1.05 * r], [-1.2 * r, -1.6 * r]], '#212121', '#000000', 0.04 * r);
            u.line(g, [[0, -1.8 * r], [0.9 * r, -1.7 * r], [0.95 * r, -1.25 * r]], '#fbc02d', 0.05 * r, 'round');
            u.circle(g, 0.95 * r, -1.2 * r, 0.08 * r, '#fbc02d');
        }
    },
    {
        id: 'jobs_painter', name: 'Painter Beret', rarity: 'common', tags: ['jobs', 'art'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.45 * r, 1.0 * r, 0.42 * r, -0.08, '#e53935', '#b71c1c', 0.04 * r);
            u.circle(g, 0.1 * r, -1.9 * r, 0.1 * r, '#b71c1c');
            u.circle(g, -0.5 * r, -1.5 * r, 0.12 * r, '#43a047');
            u.circle(g, 0.2 * r, -1.6 * r, 0.1 * r, '#1e88e5');
            u.circle(g, 0.5 * r, -1.4 * r, 0.09 * r, '#fdd835');
            u.circle(g, -0.1 * r, -1.35 * r, 0.08 * r, '#8e24aa');
        }
    },
    {
        id: 'jobs_detective', name: 'Detective', rarity: 'rare', tags: ['jobs', 'checkered'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.5 * r, 0.9 * r, 0.5 * r, 0, '#8d6e63');
            for (let i = -2; i <= 1; i++) {
                for (let j = 0; j < 2; j++) {
                    if ((i + j) % 2 === 0) {
                        u.rect(g, (i * 0.3) * r, (-1.9 + j * 0.3) * r, 0.3 * r, 0.3 * r, '#5d4037');
                    }
                }
            }
            u.rect(g, -0.92 * r, -1.12 * r, 1.84 * r, 0.14 * r, '#5d4037');
            u.poly(g, [[-0.8 * r, -1.15 * r], [-1.35 * r, -1.1 * r], [-1.2 * r, -0.98 * r], [-0.8 * r, -1.0 * r]], '#6d4c41');
            u.poly(g, [[0.8 * r, -1.15 * r], [1.35 * r, -1.1 * r], [1.2 * r, -0.98 * r], [0.8 * r, -1.0 * r]], '#6d4c41');
        }
    },
    {
        id: 'jobs_chief', name: 'Mayor Topper', rarity: 'epic', tags: ['jobs', 'formal'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.6 * r, -2.7 * r, 1.2 * r, 1.7 * r, '#212121', '#000000', 0.04 * r);
            u.ellipse(g, 0, -1.05 * r, 1.0 * r, 0.12 * r, 0, '#212121');
            u.rect(g, -0.6 * r, -1.7 * r, 1.2 * r, 0.25 * r, c.team);
            u.circle(g, 0, -1.58 * r, 0.2 * r, '#ffca28', '#f9a825', 0.04 * r);
        }
    },
]);
// ---- cosmetics/packs/hat-b-ocean.js
Cosmetics.define({ pack: 'hat-b-ocean', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'ocean_snorkel', name: 'Snorkel Mask', rarity: 'common', tags: ['ocean', 'yellow'],
        draw(g, c) {
            const r = c.r;
            const b = -c.look;
            u.rect(g, -1.0 * r, -1.2 * r, 2.0 * r, 0.25 * r, '#ffd600', '#f9a825', 0.04 * r);      // yellow strap band
            u.line(g, [[0.8 * b * r, -1.2 * r], [1.2 * b * r, -1.6 * r], [1.1 * b * r, -2.1 * r], [0.8 * b * r, -2.4 * r]], '#ffd600', 0.16 * r, 'round'); // snorkel tube
            u.circle(g, 0.8 * b * r, -2.4 * r, 0.2 * r, '#e53935', '#b71c1c', 0.03 * r);            // red mouth cap
            u.rect(g, -0.75 * r, -1.725 * r, 1.5 * r, 0.55 * r, '#0d47a1', '#0a2a66', 0.03 * r);    // mask frame
            u.rect(g, -0.6 * r, -1.6 * r, 1.2 * r, 0.3 * r, '#81d4fa', null, 0);                    // mask glass
        }
    },
    {
        id: 'ocean_shell', name: 'Seashell', rarity: 'common', tags: ['ocean', 'pink'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.9 * r, 1.1 * r, 0.9 * r, 0, '#f48fb1', '#c2185b', 0.05 * r);          // scallop fan
            u.line(g, [[0, -1.0 * r], [-0.7 * r, -2.4 * r]], '#c2185b', 0.05 * r, 'round');          // ribs
            u.line(g, [[0, -1.0 * r], [0, -2.8 * r]], '#c2185b', 0.05 * r, 'round');
            u.line(g, [[0, -1.0 * r], [0.7 * r, -2.4 * r]], '#c2185b', 0.05 * r, 'round');
        }
    },
    {
        id: 'ocean_fin', name: 'Shark Fin', rarity: 'common', tags: ['ocean', 'grey'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.5 * c.look * r, -1.0 * r], [0.25 * c.look * r, -2.7 * r], [0.8 * c.look * r, -1.0 * r]], '#78909c', '#37474f', 0.05 * r);
        }
    },
    {
        id: 'ocean_octopus', name: 'Octopus', rarity: 'rare', tags: ['ocean', 'purple'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.7 * r, -1.3 * r], [-1.25 * r, -1.0 * r], [-1.1 * r, -0.6 * r], [-1.45 * r, -0.3 * r]], '#8e24aa', 0.22 * r, 'round');
            u.line(g, [[0.7 * r, -1.3 * r], [1.25 * r, -1.0 * r], [1.1 * r, -0.6 * r], [1.45 * r, -0.3 * r]], '#8e24aa', 0.22 * r, 'round');
            u.ellipse(g, 0, -1.75 * r, 0.95 * r, 0.75 * r, 0, '#8e24aa', '#4a148c', 0.06 * r);      // head
        }
    },
    {
        id: 'ocean_crab', name: 'Crab Claws', rarity: 'common', tags: ['ocean', 'red'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.35 * r, 1.0 * r, 0.35 * r, 0, '#e53935', '#b71c1c', 0.06 * r);      // shell
            for (const s of [-1, 1]) {
                u.line(g, [[s * 0.8 * r, -1.35 * r], [s * 1.2 * r, -2.2 * r]], '#e53935', 0.2 * r, 'round'); // arm
                u.circle(g, s * 1.35 * r, -2.45 * r, 0.32 * r, '#ef5350', '#b71c1c', 0.05 * r);             // claw
            }
        }
    },
    {
        id: 'ocean_jelly', name: 'Jellyfish', rarity: 'rare', tags: ['ocean', 'pink'], anim: true,
        draw(g, c) {
            const r = c.r;
            const sway = Math.sin(c.t / 300) * 0.15 * r;
            [-1.2, -0.9, 0.9, 1.2].forEach((k, i) => {
                const x0 = k * r;
                const dx = (i % 2 ? sway : -sway);
                u.line(g, [[x0, -1.7 * r], [x0 + dx, -1.0 * r], [x0 - dx, -0.5 * r]], 'rgba(236,64,122,0.85)', 0.08 * r, 'round');
            });
            u.ellipse(g, 0, -1.8 * r, 1.25 * r, 0.8 * r, 0, 'rgba(255,128,171,0.7)', '#ec407a', 0.05 * r); // bell
        }
    },
    {
        id: 'ocean_captain', name: 'Sea Captain', rarity: 'common', tags: ['ocean', 'navy'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.8 * r, -1.9 * r, 1.6 * r, 0.9 * r, '#1a237e', '#0d1450', 0.04 * r);        // crown
            u.rect(g, -1.05 * r, -1.12 * r, 2.1 * r, 0.14 * r, '#1a237e', '#0d1450', 0.04 * r);     // brim
            u.circle(g, 0, -1.45 * r, 0.25 * r, '#ffd54f', '#1a237e', 0.04 * r);                    // anchor badge
        }
    },
    {
        id: 'ocean_coral', name: 'Coral Crown', rarity: 'epic', tags: ['ocean', 'orange'],
        draw(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.line(g, [[s * 0.6 * r, -1.0 * r], [s * 1.0 * r, -1.9 * r], [s * 1.25 * r, -2.4 * r]], '#ff7043', 0.24 * r, 'round');
                u.line(g, [[s * 1.0 * r, -1.9 * r], [s * 0.6 * r, -2.5 * r]], '#f06292', 0.14 * r, 'round');
                u.circle(g, s * 1.25 * r, -2.4 * r, 0.12 * r, '#ff8a65', null, 0);
            }
            u.line(g, [[0, -1.0 * r], [0, -2.7 * r]], '#ff7043', 0.3 * r, 'round');
            u.line(g, [[0, -2.0 * r], [-0.35 * r, -2.6 * r]], '#f06292', 0.14 * r, 'round');
            u.line(g, [[0, -2.1 * r], [0.35 * r, -2.6 * r]], '#f06292', 0.14 * r, 'round');
        }
    },
    {
        id: 'ocean_pearl', name: 'Pearl Clam', rarity: 'rare', tags: ['ocean', 'pearl'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, -1.75 * r, 0.6 * r, 'rgba(255,255,255,0.35)', null, 0);                 // glow
            u.ellipse(g, 0, -1.5 * r, 1.2 * r, 0.5 * r, 0, '#b0bec5', '#546e7a', 0.05 * r);        // shell
            u.line(g, [[-0.6 * r, -1.9 * r], [-0.4 * r, -1.0 * r]], '#546e7a', 0.05 * r, 'round');
            u.line(g, [[0.6 * r, -1.9 * r], [0.4 * r, -1.0 * r]], '#546e7a', 0.05 * r, 'round');
            u.circle(g, 0, -1.75 * r, 0.4 * r, u.radial(g, -0.1 * r, -1.85 * r, 0.05 * r, 0, -1.75 * r, 0.4 * r, ['#ffffff', '#b3e5fc']), '#81d4fa', 0.03 * r); // pearl
        }
    },
    {
        id: 'ocean_trident', name: 'Poseidon Crown', rarity: 'legendary', tags: ['ocean', 'gold'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-1.0 * r, -1.2 * r], [-0.8 * r, -1.9 * r], [-0.4 * r, -1.45 * r], [0.4 * r, -1.45 * r], [0.8 * r, -1.9 * r], [1.0 * r, -1.2 * r]], '#ffd54f', '#ff8f00', 0.05 * r); // gold crown
            u.rect(g, -1.0 * r, -1.2 * r, 2.0 * r, 0.2 * r, '#26a69a', '#ffd54f', 0.05 * r);       // sea-green band
            u.line(g, [[0, -1.2 * r], [0, -2.9 * r]], '#26a69a', 0.1 * r, 'round');                 // trident shaft
            u.line(g, [[-0.25 * r, -3.0 * r], [-0.25 * r, -2.6 * r], [0, -2.4 * r], [0.25 * r, -2.6 * r], [0.25 * r, -3.0 * r]], '#26a69a', 0.08 * r, 'round');
            const rnd = u.rng(5);
            for (let i = 0; i < 5; i++) {
                const bx = (rnd() * 2 - 1) * 1.4 * r;
                const ph = rnd();
                const t = (c.t / 1200 + ph) % 1;
                const by = -1.0 * r - t * 1.8 * r;
                u.circle(g, bx, by, (0.1 + 0.05 * ph) * r, 'rgba(255,255,255,0.6)', '#b2ebf2', 0.03 * r); // rising bubble
            }
        }
    },
]);
// ---- cosmetics/packs/hat-b-royal.js
Cosmetics.define({ pack: 'hat-b-royal', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'royal_tiara', name: 'Tiara', rarity: 'rare', tags: ['royal', 'silver'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.75 * r, -1.2 * r], [-0.55 * r, -1.6 * r], [-0.35 * r, -1.2 * r]], '#e0e7ea', '#90a4ae', 0.03 * r);
            u.poly(g, [[-0.2 * r, -1.2 * r], [0, -1.8 * r], [0.2 * r, -1.2 * r]], '#e0e7ea', '#90a4ae', 0.03 * r);
            u.poly(g, [[0.35 * r, -1.2 * r], [0.55 * r, -1.6 * r], [0.75 * r, -1.2 * r]], '#e0e7ea', '#90a4ae', 0.03 * r);
            u.rect(g, -0.75 * r, -1.2 * r, 1.5 * r, 0.2 * r, '#cfd8dc', '#90a4ae', 0.03 * r);
            u.circle(g, 0, -1.12 * r, 0.12 * r, '#ec407a', '#880e4f', 0.02 * r);
        }
    },
    {
        id: 'royal_jester', name: 'Jester Cap', rarity: 'common', tags: ['jester', 'fun'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.6 * r, -1.15 * r], [-1.1 * r, -1.9 * r], [-0.9 * r, -2.2 * r], [-0.4 * r, -1.5 * r]], '#e53935');
            u.poly(g, [[0.6 * r, -1.15 * r], [1.1 * r, -1.9 * r], [0.9 * r, -2.2 * r], [0.4 * r, -1.5 * r]], '#fdd835');
            u.poly(g, [[-0.2 * r, -1.3 * r], [0, -2.5 * r], [0.2 * r, -1.3 * r]], '#e53935');
            u.circle(g, -0.9 * r, -2.2 * r, 0.14 * r, '#ffd54f', '#f9a825', 0.02 * r);
            u.circle(g, 0.9 * r, -2.2 * r, 0.14 * r, '#ffd54f', '#f9a825', 0.02 * r);
            u.circle(g, 0, -2.5 * r, 0.14 * r, '#ffd54f', '#f9a825', 0.02 * r);
            u.rect(g, -0.6 * r, -1.15 * r, 1.2 * r, 0.15 * r, '#fdd835');
        }
    },
    {
        id: 'royal_guard', name: 'Palace Guard', rarity: 'common', tags: ['guard', 'black'],
        draw(g, c) {
            const r = c.r;
            const rnd = u.rng(5);
            u.ellipse(g, 0, -1.98 * r, 0.72 * r, 0.98 * r, 0, '#212121', '#000000', 0.03 * r);
            for (let i = 0; i < 10; i++) {
                const x = (rnd() * 2 - 1) * 0.6 * r;
                const y = -2.6 * r + rnd() * 1.4 * r;
                u.line(g, [[x, y], [x + 0.05 * r, y + 0.2 * r]], '#424242', 0.03 * r);
            }
            u.line(g, [[-0.66 * r, -1.2 * r], [-0.55 * r, -0.6 * r]], '#fdd835', 0.06 * r);
            u.line(g, [[0.66 * r, -1.2 * r], [0.55 * r, -0.6 * r]], '#fdd835', 0.06 * r);
            u.rect(g, -0.2 * r, -1.2 * r, 0.4 * r, 0.2 * r, '#fdd835');
        }
    },
    {
        id: 'royal_laurel', name: 'Roman Wreath', rarity: 'common', tags: ['roman', 'green'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.95 * r, -1.1 * r], [0, -1.2 * r], [0.95 * r, -1.1 * r]], '#2e7d32', 0.14 * r, 'round');
            for (let i = 0; i < 7; i++) {
                const t = -1 + i / 3;
                const x = t * 0.9 * r;
                const y = -1.25 * r - (1 - t * t) * 0.2 * r;
                u.ellipse(g, x, y, 0.18 * r, 0.08 * r, t * 0.8, '#43a047', '#1b5e20', 0.02 * r);
            }
            u.poly(g, [[-0.1 * r, -1.0 * r], [-0.3 * r, -0.7 * r], [-0.2 * r, -0.6 * r], [0, -0.9 * r]], '#d32f2f');
            u.poly(g, [[0.1 * r, -1.0 * r], [0.3 * r, -0.7 * r], [0.2 * r, -0.6 * r], [0, -0.9 * r]], '#d32f2f');
            u.circle(g, 0, -1.05 * r, 0.12 * r, '#d32f2f', '#7f0000', 0.02 * r);
        }
    },
    {
        id: 'royal_turban', name: 'Sultan Turban', rarity: 'rare', tags: ['sultan', 'purple'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.45 * r, 0.95 * r, 0.45 * r, 0, '#7b1fa2', '#4a0072', 0.04 * r);
            u.line(g, [[-0.9 * r, -1.3 * r], [0.9 * r, -1.15 * r]], '#ce93d8', 0.06 * r);
            u.line(g, [[-0.9 * r, -1.15 * r], [0.9 * r, -1.0 * r]], '#ce93d8', 0.06 * r);
            u.circle(g, 0, -1.5 * r, 0.14 * r, '#ffd54f', '#ff6f00', 0.03 * r);
            u.ellipse(g, 0.45 * r * c.look, -2.1 * r, 0.12 * r, 0.55 * r, 0.35 * c.look, '#ef5350');
        }
    },
    {
        id: 'royal_samurai', name: 'Kabuto', rarity: 'epic', tags: ['samurai', 'red'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.5 * r, 0.95 * r, 0.5 * r, 0, '#8b0000', '#4a0000', 0.04 * r);
            u.poly(g, [[-0.35 * r, -1.3 * r], [0, -1.05 * r], [0.35 * r, -1.3 * r], [0.25 * r, -1.1 * r], [-0.25 * r, -1.1 * r]], '#5d0000');
            u.poly(g, [[-0.15 * r, -1.9 * r], [-0.9 * r, -2.7 * r], [-0.75 * r, -2.8 * r], [-0.05 * r, -2.0 * r]], '#ffd700', '#b8860b', 0.03 * r);
            u.poly(g, [[0.15 * r, -1.9 * r], [0.9 * r, -2.7 * r], [0.75 * r, -2.8 * r], [0.05 * r, -2.0 * r]], '#ffd700', '#b8860b', 0.03 * r);
            u.rect(g, -0.05 * r, -1.9 * r, 0.1 * r, 0.6 * r, '#ffd700');
        }
    },
    {
        id: 'royal_mitre', name: 'Bishop Mitre', rarity: 'common', tags: ['bishop', 'white'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.65 * r, -1.0 * r], [-0.45 * r, -2.3 * r], [0, -2.5 * r], [0.45 * r, -2.3 * r], [0.65 * r, -1.0 * r]], '#fafafa', '#b0bec5', 0.03 * r);
            u.rect(g, -0.65 * r, -1.25 * r, 1.3 * r, 0.2 * r, '#ffc107');
            u.rect(g, -0.05 * r, -2.1 * r, 0.1 * r, 0.5 * r, '#ffc107');
            u.rect(g, -0.2 * r, -1.85 * r, 0.4 * r, 0.1 * r, '#ffc107');
        }
    },
    {
        id: 'royal_pharaoh', name: 'Pharaoh', rarity: 'rare', tags: ['pharaoh', 'blue'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.85 * r, -1.0 * r], [-0.95 * r, -1.8 * r], [-0.6 * r, -2.1 * r], [0.6 * r, -2.1 * r], [0.95 * r, -1.8 * r], [0.85 * r, -1.0 * r]], '#1e88e5', '#0d47a1', 0.03 * r);
            u.line(g, [[-0.9 * r, -1.6 * r], [0.9 * r, -1.6 * r]], '#ffca28', 0.08 * r);
            u.line(g, [[-0.9 * r, -1.35 * r], [0.9 * r, -1.35 * r]], '#ffca28', 0.08 * r);
            u.ellipse(g, 0, -2.25 * r, 0.2 * r, 0.28 * r, 0, '#ffca28', '#b8860b', 0.02 * r);
            u.poly(g, [[-0.15 * r, -2.1 * r], [0, -2.6 * r], [0.15 * r, -2.1 * r]], '#ffca28', '#b8860b', 0.02 * r);
        }
    },
    {
        id: 'royal_admiral', name: 'Admiral', rarity: 'common', tags: ['admiral', 'navy'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-1.3 * r, -1.1 * r], [-0.7 * r, -1.9 * r], [0, -2.0 * r], [0.7 * r, -1.9 * r], [1.3 * r, -1.1 * r], [0.8 * r, -1.0 * r], [-0.8 * r, -1.0 * r]], '#1a237e', '#0d1452', 0.04 * r);
            u.line(g, [[-1.25 * r, -1.1 * r], [-0.7 * r, -1.85 * r], [0, -1.95 * r], [0.7 * r, -1.85 * r], [1.25 * r, -1.1 * r]], '#ffc107', 0.06 * r);
            u.circle(g, 0, -1.9 * r, 0.14 * r, '#e53935', '#ffc107', 0.03 * r);
        }
    },
    {
        id: 'royal_emperor', name: 'Emperor Crown', rarity: 'legendary', tags: ['emperor', 'gold'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-1.0 * r, -1.3 * r], [-1.0 * r, -2.2 * r], [-0.7 * r, -1.75 * r], [-0.45 * r, -2.6 * r], [-0.2 * r, -1.8 * r], [0, -2.9 * r], [0.2 * r, -1.8 * r], [0.45 * r, -2.6 * r], [0.7 * r, -1.75 * r], [1.0 * r, -2.2 * r], [1.0 * r, -1.3 * r]], '#ffd700', '#b8860b', 0.04 * r);
            u.rect(g, -1.0 * r, -1.3 * r, 2.0 * r, 0.3 * r, '#ffc107', '#b8860b', 0.04 * r);
            u.circle(g, 0, -1.65 * r, 0.12 * r, '#d50000', '#7f0000', 0.02 * r);
            u.circle(g, -0.6 * r, -1.15 * r, 0.09 * r, '#d50000', '#7f0000', 0.02 * r);
            u.circle(g, 0.6 * r, -1.15 * r, 0.09 * r, '#d50000', '#7f0000', 0.02 * r);
            const a = 0.3 + 0.3 * Math.sin(c.t / 300);
            u.circle(g, 0, -2.0 * r, 0.9 * r, `rgba(255,255,255,${a.toFixed(3)})`);
        }
    },
]);
// ---- cosmetics/packs/hat-b-space.js
Cosmetics.define({ pack: 'hat-b-space', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'space_helmet', name: 'Space Helmet', rarity: 'common', tags: ['space', 'white'],
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, -1.6 * r, 0.6 * r, '#eeeeee', '#90a4ae', 0.06 * r);   // helmet shell
            u.circle(g, 0, -1.7 * r, 0.4 * r, 'rgba(129,212,250,0.85)', '#29b6f6', 0.05 * r); // glass dome
            u.rect(g, -0.7 * r, -1.1 * r, 1.4 * r, 0.18 * r, '#cfd8dc');          // neck ring
        }
    },
    {
        id: 'space_antenna', name: 'Antenna Cap', rarity: 'common', tags: ['space', 'green'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.6 * r, -1.6 * r, 1.2 * r, 0.55 * r, '#43a047', '#1b5e20', 0.05 * r); // cap
            u.rect(g, -0.75 * r, -1.1 * r, 1.5 * r, 0.14 * r, '#2e7d32');          // brim
            u.line(g, [[-0.3 * r, -1.6 * r], [-0.5 * r, -2.5 * r]], '#616161', 0.07 * r, 'round');
            u.line(g, [[0.3 * r, -1.6 * r], [0.5 * r, -2.5 * r]], '#616161', 0.07 * r, 'round');
            u.circle(g, -0.5 * r, -2.6 * r, 0.14 * r, '#ffeb3b', '#f9a825', 0.04 * r);
            u.circle(g, 0.5 * r, -2.6 * r, 0.14 * r, '#ffeb3b', '#f9a825', 0.04 * r);
        }
    },
    {
        id: 'space_alien', name: 'Alien Dome', rarity: 'rare', tags: ['space', 'green'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.45 * r, 0.95 * r, 0.5 * r, 0, '#66bb6a', '#2e7d32', 0.06 * r); // bulgy dome
            u.line(g, [[-0.5 * r, -1.85 * r], [0, -2.1 * r], [0.5 * r, -1.85 * r]], '#2e7d32', 0.12 * r, 'round'); // ridge
        }
    },
    {
        id: 'space_rocket', name: 'Rocket Nose', rarity: 'common', tags: ['space', 'red'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[0, -2.7 * r], [0.6 * r, -1.0 * r], [-0.6 * r, -1.0 * r]], '#ffffff', '#b0bec5', 0.05 * r); // white cone
            u.poly(g, [[0, -2.7 * r], [0.6 * r, -1.9 * r], [-0.6 * r, -1.9 * r]], '#e53935', null);            // red tip
        }
    },
    {
        id: 'space_ufo', name: 'Mini UFO', rarity: 'rare', tags: ['space', 'silver'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.35 * r, 0.55 * r, 0.35 * r, 0, 'rgba(179,229,255,0.9)', null);      // glass dome
            u.ellipse(g, 0, -1.2 * r, 1.2 * r, 0.22 * r, 0, '#cfd8dc', '#78909c', 0.05 * r);       // saucer
            u.circle(g, -0.6 * r, -1.2 * r, 0.08 * r, '#ff5252', null);                              // lights
            u.circle(g, 0, -1.15 * r, 0.08 * r, '#ffeb3b', null);
            u.circle(g, 0.6 * r, -1.2 * r, 0.08 * r, '#69f0ae', null);
        }
    },
    {
        id: 'space_comet', name: 'Comet Tail', rarity: 'common', tags: ['space', 'orange'],
        draw(g, c) {
            const r = c.r;
            const p = (x, y) => [x * c.look * r, y * r];
            u.poly(g, [p(0.6, -1.25), p(-1.7, -2.0), p(-1.2, -1.45), p(0.6, -1.05)], '#ffb74d', null); // streaking tail
            u.circle(g, -1.5 * c.look * r, -1.95 * r, 0.16 * r, '#fff3e0', null);                        // comet head
            u.rect(g, -0.85 * r, -1.2 * r, 1.7 * r, 0.22 * r, '#fb8c00');                                // headband
        }
    },
    {
        id: 'space_astro', name: 'Astro Visor', rarity: 'common', tags: ['space', 'blue'],
        draw(g, c) {
            const r = c.r;
            g.beginPath();
            g.ellipse(0, -1.05 * r, 1.0 * r, 0.6 * r, 0, Math.PI, 2 * Math.PI);                 // blue dome (top half)
            g.closePath();
            g.fillStyle = '#1e88e5';
            g.fill();
            g.strokeStyle = '#0d47a1';
            g.lineWidth = 0.05 * r;
            g.stroke();
            u.rect(g, -1.0 * r, -1.25 * r, 2.0 * r, 0.12 * r, '#ffc107');                       // gold stripe across dome
            u.poly(g, [[0.5 * c.look * r, -1.1 * r], [1.3 * c.look * r, -1.0 * r], [0.5 * c.look * r, -0.92 * r]], '#0d47a1', null); // peak
        }
    },
    {
        id: 'space_moon', name: 'Crescent Moon', rarity: 'rare', tags: ['space', 'yellow'],
        draw(g, c) {
            const r = c.r;
            const cx = 0, cy = -0.33 * r, R = 0.9 * r;
            g.beginPath();
            g.arc(cx, cy, R, -2.3, -0.84, false);                       // outer edge over the top
            g.quadraticCurveTo(cx, cy + 0.3 * r, -0.6 * r, -1.0 * r);   // inner edge back, lower tips at y -1.0r
            g.closePath();
            g.fillStyle = '#fdd835';
            g.fill();
            g.strokeStyle = '#f9a825';
            g.lineWidth = 0.05 * r;
            g.stroke();
        }
    },
    {
        id: 'space_nebula', name: 'Nebula Crown', rarity: 'epic', tags: ['space', 'purple'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.5 * r, -1.6 * r, 0.5 * r, 0.3 * r, 0, '#7b1fa2');       // purple cloud
            u.ellipse(g, 0.5 * r, -1.6 * r, 0.5 * r, 0.3 * r, 0, '#ec407a');        // pink cloud
            u.ellipse(g, 0, -1.95 * r, 0.55 * r, 0.3 * r, 0, '#ab47bc');            // top cloud
            u.rect(g, -0.9 * r, -1.45 * r, 1.8 * r, 0.22 * r, '#8e24aa');           // crown band
            const pts = [[-1.0, -2.25], [0.9, -2.4], [0.0, -2.65]];
            for (let i = 0; i < pts.length; i++) {
                g.globalAlpha = 0.5 + 0.5 * Math.sin(c.t / 250 + i * 2);            // twinkle
                u.star(g, pts[i][0] * r, pts[i][1] * r, 0.14 * r, 0.05 * r, 5, '#ffffff');
            }
            g.globalAlpha = 1;
        }
    },
    {
        id: 'space_blackhole', name: 'Black Hole', rarity: 'legendary', tags: ['space', 'dark'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.65 * r, 1.25 * r, 0.4 * r, 0, '#1a1a2e');                          // dark disc
            u.ellipse(g, 0, -1.65 * r, 1.25 * r, 0.4 * r, 0, null, '#ff9800', 0.12 * r);           // glowing ring
            for (let i = 0; i < 3; i++) {
                const rot = c.t / 600 + i * 2.1;                                                    // spinning swirl
                u.ellipse(g, 0, -1.65 * r, 0.9 * r, 0.25 * r, rot, null, 'rgba(255,255,255,0.25)', 0.05 * r);
            }
        }
    },
    // one object per item, in the order listed
]);
// ---- cosmetics/packs/hat-b-spooky.js
Cosmetics.define({ pack: 'hat-b-spooky', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'spooky_pumpkin', name: 'Pumpkin', rarity: 'common', tags: ['spooky', 'orange'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.07 * r, -2.5 * r, 0.14 * r, 0.3 * r, '#558b2f');                       // stem
            u.ellipse(g, 0, -1.65 * r, 0.8 * r, 0.65 * r, 0, '#ff7a18', '#c25e00', 0.05 * r);   // body
            u.poly(g, [[-0.45 * r, -1.9 * r], [-0.22 * r, -1.75 * r], [-0.45 * r, -1.6 * r]], '#3e1f00'); // eye L
            u.poly(g, [[0.45 * r, -1.9 * r], [0.22 * r, -1.75 * r], [0.45 * r, -1.6 * r]], '#3e1f00');    // eye R
            u.poly(g, [[-0.5 * r, -1.35 * r], [0.5 * r, -1.35 * r], [0.3 * r, -1.15 * r], [-0.3 * r, -1.15 * r]], '#3e1f00'); // mouth
        }
    },
    {
        id: 'spooky_ghost', name: 'Ghost Sheet', rarity: 'common', tags: ['spooky', 'white'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [
                [-0.95 * r, -1.0 * r], [-0.95 * r, -1.7 * r], [-0.6 * r, -2.4 * r], [0, -2.6 * r],
                [0.6 * r, -2.4 * r], [0.95 * r, -1.7 * r], [0.95 * r, -1.0 * r],
                [0.6 * r, -1.15 * r], [0.3 * r, -1.0 * r], [0, -1.15 * r], [-0.3 * r, -1.0 * r], [-0.6 * r, -1.15 * r]
            ], '#f5f5f5', '#bdbdbd', 0.04 * r);
            u.circle(g, -0.35 * r, -1.9 * r, 0.1 * r, '#9e9e9e');
            u.circle(g, 0.35 * r, -1.9 * r, 0.1 * r, '#9e9e9e');
        }
    },
    {
        id: 'spooky_bat', name: 'Bat Wings', rarity: 'common', tags: ['spooky', 'black'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.5 * r, -1.3 * r], [-1.6 * r, -1.9 * r], [-1.3 * r, -1.5 * r], [-1.7 * r, -1.6 * r], [-1.1 * r, -1.1 * r], [-0.5 * r, -1.1 * r]], '#151515');
            u.poly(g, [[0.5 * r, -1.3 * r], [1.6 * r, -1.9 * r], [1.3 * r, -1.5 * r], [1.7 * r, -1.6 * r], [1.1 * r, -1.1 * r], [0.5 * r, -1.1 * r]], '#151515');
        }
    },
    {
        id: 'spooky_vamp', name: 'Vampire Collar', rarity: 'rare', tags: ['spooky', 'black', 'red'],
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-1.2 * r, -1.0 * r], [-1.35 * r, -1.9 * r], [-0.9 * r, -1.65 * r], [-0.7 * r, -1.0 * r]], '#c62828');
            u.poly(g, [[1.2 * r, -1.0 * r], [1.35 * r, -1.9 * r], [0.9 * r, -1.65 * r], [0.7 * r, -1.0 * r]], '#c62828');
            u.poly(g, [[-0.75 * r, -1.0 * r], [-0.55 * r, -2.0 * r], [0, -2.3 * r], [0.55 * r, -2.0 * r], [0.75 * r, -1.0 * r]], '#1a1a1a');
        }
    },
    {
        id: 'spooky_zombie', name: 'Zombie Brain', rarity: 'common', tags: ['spooky', 'green'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.5 * r, 0.9 * r, 0.5 * r, 0, '#9ccc65', '#558b2f', 0.05 * r);
            u.line(g, [[-0.5 * r, -1.6 * r], [-0.2 * r, -1.35 * r], [0.1 * r, -1.6 * r], [0.45 * r, -1.35 * r]], '#33691e', 0.06 * r);
            u.line(g, [[-0.6 * r, -1.2 * r], [-0.3 * r, -1.2 * r]], '#1b1b1b', 0.05 * r);
            u.line(g, [[0.1 * r, -1.2 * r], [0.4 * r, -1.2 * r]], '#1b1b1b', 0.05 * r);
        }
    },
    {
        id: 'spooky_skull', name: 'Skull Cap', rarity: 'common', tags: ['spooky', 'bone'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.7 * r, 0.95 * r, 0.7 * r, 0, '#f5f5dc', '#bdbdbd', 0.04 * r);
            u.circle(g, -0.35 * r, -1.85 * r, 0.2 * r, '#1a1a1a');
            u.circle(g, 0.35 * r, -1.85 * r, 0.2 * r, '#1a1a1a');
            u.poly(g, [[-0.1 * r, -2.1 * r], [0.1 * r, -2.1 * r], [0, -1.95 * r]], '#1a1a1a');
        }
    },
    {
        id: 'spooky_cauldron', name: 'Cauldron', rarity: 'rare', tags: ['spooky', 'black', 'green'], anim: true,
        draw(g, c) {
            const r = c.r;
            const t = c.t / 800;
            u.rect(g, -0.6 * r, -1.8 * r, 1.2 * r, 0.5 * r, '#212121');
            u.ellipse(g, 0, -1.3 * r, 0.6 * r, 0.3 * r, 0, '#212121');
            u.ellipse(g, 0, -1.8 * r, 0.8 * r, 0.18 * r, 0, '#424242');
            u.ellipse(g, 0, -1.82 * r, 0.7 * r, 0.1 * r, 0, '#76ff03');
            for (let i = 0; i < 3; i++) {
                const p = (t + i * 0.33) % 1;
                u.circle(g, (i - 1) * 0.4 * r, (-1.9 - p * 0.5) * r, (0.1 - p * 0.04) * r, '#b9f6ca');
            }
        }
    },
    {
        id: 'spooky_mummy', name: 'Mummy Wrap', rarity: 'common', tags: ['spooky', 'white'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.95 * r, -1.55 * r, 1.9 * r, 0.22 * r, '#efe8d2', '#bcae8f', 0.03 * r);
            u.rect(g, -0.95 * r, -1.3 * r, 1.9 * r, 0.3 * r, '#efe8d2', '#bcae8f', 0.03 * r);
            u.line(g, [[-0.95 * r, -1.44 * r], [0.95 * r, -1.44 * r]], '#bcae8f', 0.03 * r);
        }
    },
    {
        id: 'spooky_reaper', name: 'Reaper Hood', rarity: 'epic', tags: ['spooky', 'black', 'purple'],
        draw(g, c) {
            const r = c.r;
            const hood = [[-0.95 * r, -1.0 * r], [-0.85 * r, -1.9 * r], [-0.3 * r, -2.7 * r], [0.3 * r, -2.7 * r], [0.85 * r, -1.9 * r], [0.95 * r, -1.0 * r]];
            u.poly(g, hood, '#0d0d0d', 'rgba(156,39,176,0.7)', 0.08 * r);
            u.ellipse(g, 0, -1.5 * r, 0.45 * r, 0.5 * r, 0, '#000000');
            u.poly(g, hood, null, 'rgba(206,147,216,0.5)', 0.14 * r);
        }
    },
    {
        id: 'spooky_eclipse', name: 'Blood Moon', rarity: 'legendary', tags: ['spooky', 'dark', 'red'], anim: true,
        draw(g, c) {
            const r = c.r;
            const pulse = 0.9 + 0.08 * Math.sin(c.t / 300);
            g.save();
            g.shadowColor = '#ff1744';
            g.shadowBlur = 0.4 * r;
            g.strokeStyle = '#ff1744';
            g.lineWidth = 0.12 * r;
            g.beginPath();
            g.arc(0, -2.0 * r, pulse * r, 0, Math.PI * 2);
            g.stroke();
            g.restore();
            u.rect(g, -0.8 * r, -1.45 * r, 1.6 * r, 0.45 * r, '#1c1c1c', '#4a0000', 0.04 * r);
            u.poly(g, [[-0.8 * r, -1.45 * r], [-0.8 * r, -2.2 * r], [-0.4 * r, -1.8 * r], [0, -2.35 * r], [0.4 * r, -1.8 * r], [0.8 * r, -2.2 * r], [0.8 * r, -1.45 * r]], '#212121', '#4a0000', 0.04 * r);
            u.circle(g, 0, -1.7 * r, 0.12 * r, '#ff1744');
        }
    },
]);
// ---- cosmetics/packs/hat-b-sport.js
Cosmetics.define({ pack: 'hat-b-sport', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'sport_helmet', name: 'Football Helmet', rarity: 'common', tags: ['football', 'team'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.7 * r, 0.95 * r, 0.7 * r, 0, c.team, '#263238', 0.06 * r);
            u.rect(g, -0.1 * r, -2.4 * r, 0.2 * r, 1.4 * r, '#ffffff');
        }
    },
    {
        id: 'sport_baseball', name: 'Baseball Cap', rarity: 'common', tags: ['baseball', 'team'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.55 * r, 0.8 * r, 0.55 * r, 0, c.team);
            u.ellipse(g, 0.5 * c.look * r, -1.02 * r, 0.6 * r, 0.14 * r, -0.15 * c.look, c.team, '#263238', 0.04 * r);
            u.circle(g, 0, -2.08 * r, 0.08 * r, '#ffffff');
        }
    },
    {
        id: 'sport_bike', name: 'Cycling Helmet', rarity: 'common', tags: ['cycling', 'yellow'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.62 * r, 0.92 * r, 0.62 * r, 0, '#fdd835', '#f9a825', 0.05 * r);
            u.rect(g, -0.5 * r, -1.85 * r, 0.22 * r, 0.12 * r, '#f57f17');
            u.rect(g, -0.15 * r, -1.85 * r, 0.22 * r, 0.12 * r, '#f57f17');
            u.rect(g, 0.2 * r, -1.85 * r, 0.22 * r, 0.12 * r, '#f57f17');
        }
    },
    {
        id: 'sport_swim', name: 'Swim Cap', rarity: 'common', tags: ['swim', 'blue'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.65 * r, 0.9 * r, 0.66 * r, 0, '#81d4fa');
            u.rect(g, -0.7 * r, -1.98 * r, 1.4 * r, 0.12 * r, '#ffffff');
        }
    },
    {
        id: 'sport_sweat', name: 'Sweatband', rarity: 'common', tags: ['sweat', 'headband'], clearTop: true,
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.95 * r, -1.25 * r, 1.9 * r, 0.25 * r, '#ffffff');
            u.rect(g, -0.95 * r, -1.12 * r, 1.9 * r, 0.06 * r, '#e53935');
        }
    },
    {
        id: 'sport_boxer', name: 'Boxing Headgear', rarity: 'rare', tags: ['boxing', 'red'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.65 * r, 1.0 * r, 0.65 * r, 0, '#d32f2f');
            u.ellipse(g, -0.85 * r, -1.15 * r, 0.2 * r, 0.25 * r, 0, '#d32f2f');
            u.ellipse(g, 0.85 * r, -1.15 * r, 0.2 * r, 0.25 * r, 0, '#d32f2f');
            u.line(g, [[-0.2 * r, -2.0 * r], [0.2 * r, -1.7 * r]], '#ffffff', 0.08 * r, 'round');
            u.line(g, [[0.2 * r, -2.0 * r], [-0.2 * r, -1.7 * r]], '#ffffff', 0.08 * r, 'round');
        }
    },
    {
        id: 'sport_hockey', name: 'Hockey Mask', rarity: 'rare', tags: ['hockey', 'white'],
        draw(g, c) {
            const r = c.r;
            g.save();
            g.beginPath();
            g.rect(-2 * r, -3 * r, 4 * r, 2.05 * r);
            g.clip();
            u.ellipse(g, 0, -0.95 * r, 0.9 * r, 0.5 * r, 0, '#ffffff', '#9e9e9e', 0.03 * r);
            g.restore();
            for (const x of [-0.45, 0, 0.45]) {
                u.rect(g, (x - 0.04) * r, -1.36 * r, 0.08 * r, 0.41 * r, '#212121');
            }
        }
    },
    {
        id: 'sport_laurel', name: 'Laurel Wreath', rarity: 'epic', tags: ['laurel', 'gold'],
        draw(g, c) {
            const r = c.r;
            const arcs = [[1.0, 0.4, 0], [1.08, 0.46, 0.15]];
            for (const [rx, ry, tilt] of arcs) {
                for (let i = 0; i <= 6; i++) {
                    const a = Math.PI * (1 + i / 6);
                    const px = rx * r * Math.cos(a);
                    const py = -0.95 * r + ry * r * Math.sin(a);
                    u.ellipse(g, px, py, 0.18 * r, 0.08 * r, a + Math.PI / 2 + tilt, i % 2 ? '#f9a825' : '#fdd835', '#b8860b', 0.02 * r);
                }
            }
            const bx = -1.05 * c.look * r;
            u.ellipse(g, bx - 0.12 * r, -0.9 * r, 0.14 * r, 0.1 * r, 0.4, '#fdd835', '#b8860b', 0.02 * r);
            u.ellipse(g, bx + 0.12 * r, -0.9 * r, 0.14 * r, 0.1 * r, -0.4, '#fdd835', '#b8860b', 0.02 * r);
            u.circle(g, bx, -0.9 * r, 0.07 * r, '#b8860b');
        }
    },
    {
        id: 'sport_trophy', name: 'Trophy Cup', rarity: 'epic', tags: ['trophy', 'gold'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.4375 * r, -1.15 * r, 0.875 * r, 0.15 * r, '#b8860b');
            u.rect(g, -0.1125 * r, -1.5625 * r, 0.225 * r, 0.4375 * r, '#ffc107');
            u.ellipse(g, -0.6875 * r, -2.5 * r, 0.175 * r, 0.225 * r, 0, null, '#b8860b', 0.0875 * r);
            u.ellipse(g, 0.6875 * r, -2.5 * r, 0.175 * r, 0.225 * r, 0, null, '#b8860b', 0.0875 * r);
            u.poly(g, [[-0.625 * r, -2.875 * r], [0.625 * r, -2.875 * r], [0.525 * r, -2.1875 * r], [0.1875 * r, -1.6875 * r], [-0.1875 * r, -1.6875 * r], [-0.525 * r, -2.1875 * r]], '#ffc107', '#b8860b', 0.075 * r);
            u.rect(g, -0.4 * r, -2.75 * r, 0.125 * r, 0.375 * r, 'rgba(255,255,255,0.6)');
        }
    },
    {
        id: 'sport_champion', name: 'Champion Belt', rarity: 'legendary', tags: ['champion', 'gold', 'crown'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, -1.8 * r, 1.1 * r, u.radial(g, 0, -1.8 * r, 0.4 * r, 0, -1.8 * r, 1.1 * r, ['rgba(255,215,0,0.5)', 'rgba(255,215,0,0)']), null);
            const gold = u.linear(g, -1 * r, -2.4 * r, 1 * r, -1 * r, ['#fff3a0', '#ffb300', '#b8860b']);
            u.poly(g, [[-0.9 * r, -1.25 * r], [-0.95 * r, -2.0 * r], [-0.45 * r, -1.6 * r], [0, -2.4 * r], [0.45 * r, -1.6 * r], [0.95 * r, -2.0 * r], [0.9 * r, -1.25 * r]], gold, '#b8860b', 0.05 * r);
            u.rect(g, -0.9 * r, -1.25 * r, 1.8 * r, 0.25 * r, '#ffb300', '#b8860b', 0.05 * r);
            u.circle(g, -0.5 * r, -1.12 * r, 0.08 * r, '#e53935');
            u.circle(g, 0, -1.12 * r, 0.08 * r, '#29b6f6');
            u.circle(g, 0.5 * r, -1.12 * r, 0.08 * r, '#e53935');
            u.circle(g, 0, -2.3 * r, 0.1 * r, '#29b6f6');
            const f = (c.t % 2000) / 2000;
            const sx = (-0.8 + 1.6 * f) * r;
            u.ellipse(g, sx, -1.75 * r, 0.1 * r, 0.45 * r, 0.3, 'rgba(255,255,255,0.7)');
        }
    },
]);
// ---- cosmetics/packs/hat-b-tech.js
Cosmetics.define({ pack: 'hat-b-tech', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'tech_headset', name: 'Gamer Headset', rarity: 'common', tags: ['tech', 'gaming'],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.95 * r, -0.8 * r], [-0.8 * r, -1.5 * r], [0, -1.7 * r], [0.8 * r, -1.5 * r], [0.95 * r, -0.8 * r]], '#111111', 0.18 * r, 'round');
            u.ellipse(g, -0.95 * r, -0.8 * r, 0.28 * r, 0.36 * r, 0, '#111111', c.team, 0.08 * r);
            u.ellipse(g, 0.95 * r, -0.8 * r, 0.28 * r, 0.36 * r, 0, '#111111', c.team, 0.08 * r);
            u.circle(g, -0.95 * r, -0.8 * r, 0.1 * r, c.team);
            u.circle(g, 0.95 * r, -0.8 * r, 0.1 * r, c.team);
            u.line(g, [[0.95 * r, -0.44 * r], [0.7 * r, -0.3 * r]], '#111111', 0.07 * r, 'round');
        }
    },
    {
        id: 'tech_vr', name: 'VR Goggles', rarity: 'rare', tags: ['tech', 'vr'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -1.0 * r, -1.3 * r, 2.0 * r, 0.35 * r, '#546e7a', null);
            u.rect(g, -0.9 * r, -1.12 * r, 1.8 * r, 0.1 * r, '#00e5ff', null);
            u.rect(g, -1.15 * r, -1.22 * r, 0.22 * r, 0.22 * r, '#37474f', null);
            u.rect(g, 0.93 * r, -1.22 * r, 0.22 * r, 0.22 * r, '#37474f', null);
        }
    },
    {
        id: 'tech_circuit', name: 'Circuit Band', rarity: 'common', tags: ['tech', 'circuit'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -1.0 * r, -1.25 * r, 2.0 * r, 0.22 * r, '#1b5e20', '#0a2e10', 0.03 * r);
            u.line(g, [[-0.85 * r, -1.14 * r], [-0.5 * r, -1.14 * r], [-0.5 * r, -1.07 * r]], '#ffd54f', 0.04 * r);
            u.line(g, [[-0.2 * r, -1.14 * r], [0.2 * r, -1.14 * r]], '#ffd54f', 0.04 * r);
            u.line(g, [[0.5 * r, -1.07 * r], [0.5 * r, -1.14 * r], [0.85 * r, -1.14 * r]], '#ffd54f', 0.04 * r);
            u.circle(g, -0.5 * r, -1.14 * r, 0.05 * r, '#ffd54f');
            u.circle(g, 0.5 * r, -1.14 * r, 0.05 * r, '#ffd54f');
        }
    },
    {
        id: 'tech_bot', name: 'Robo Antenna', rarity: 'common', tags: ['tech', 'robot'], anim: true,
        draw(g, c) {
            const r = c.r;
            const on = Math.floor(c.t / 400) % 2 === 0;
            u.line(g, [[0, -1.3 * r], [0, -1.95 * r]], '#78909c', 0.06 * r);
            u.ellipse(g, 0, -1.15 * r, 0.5 * r, 0.2 * r, 0, '#b0bec5', '#607d8b', 0.04 * r);
            u.circle(g, 0, -2.0 * r, 0.14 * r, on ? '#ff1744' : '#4a0a10');
        }
    },
    {
        id: 'tech_pixel', name: 'Pixel Crown', rarity: 'common', tags: ['tech', 'gold'],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.8 * r, -1.2 * r, 1.6 * r, 0.2 * r, '#ffc107', '#8a5a00', 0.04 * r);
            u.rect(g, -0.8 * r, -1.6 * r, 0.3 * r, 0.4 * r, '#ffc107', '#8a5a00', 0.04 * r);
            u.rect(g, -0.25 * r, -1.75 * r, 0.5 * r, 0.55 * r, '#ffc107', '#8a5a00', 0.04 * r);
            u.rect(g, 0.5 * r, -1.6 * r, 0.3 * r, 0.4 * r, '#ffc107', '#8a5a00', 0.04 * r);
            u.rect(g, -0.07 * r, -1.5 * r, 0.14 * r, 0.14 * r, '#e53935', null);
        }
    },
    {
        id: 'tech_neon', name: 'Neon Halo', rarity: 'rare', tags: ['tech', 'glow'], clearTop: true, anim: true,
        draw(g, c) {
            const r = c.r;
            const a = 0.6 + 0.4 * Math.sin(c.t / 300);
            u.ellipse(g, 0, -1.95 * r, 1.0 * r, 0.22 * r, 0, null, 'rgba(0,229,255,' + a.toFixed(2) + ')', 0.14 * r);
            u.ellipse(g, 0, -1.95 * r, 1.0 * r, 0.22 * r, 0, null, '#e0ffff', 0.04 * r);
        }
    },
    {
        id: 'tech_wifi', name: 'Wifi Wave', rarity: 'common', tags: ['tech', 'signal'],
        draw(g, c) {
            const r = c.r;
            const arc = (R) => {
                const pts = [];
                for (let i = 0; i <= 8; i++) {
                    const t = 0.6 + (Math.PI - 1.2) * i / 8;
                    pts.push([Math.cos(t) * R * r, -1.35 * r - Math.sin(t) * R * r]);
                }
                return pts;
            };
            u.line(g, arc(0.55), '#29b6f6', 0.12 * r, 'round');
            u.line(g, arc(0.9), '#29b6f6', 0.12 * r, 'round');
            u.line(g, arc(1.25), '#29b6f6', 0.12 * r, 'round');
            u.circle(g, 0, -1.35 * r, 0.12 * r, '#29b6f6');
        }
    },
    {
        id: 'tech_hologram', name: 'Hologram', rarity: 'epic', tags: ['tech', 'hologram'], anim: true,
        draw(g, c) {
            const r = c.r;
            const f = Math.floor(c.t / 80) % 5 === 0 ? 0.3 : 0.75;
            const fill = 'rgba(0,229,255,' + (f * 0.5).toFixed(2) + ')';
            const stroke = 'rgba(0,229,255,' + f.toFixed(2) + ')';
            u.line(g, [[-0.4 * r, -2.3 * r], [-0.2 * r, -2.5 * r]], stroke, 0.05 * r);
            u.line(g, [[0.3 * r, -2.3 * r], [0.5 * r, -2.5 * r]], stroke, 0.05 * r);
            u.line(g, [[0.3 * r, -1.6 * r], [0.5 * r, -1.8 * r]], stroke, 0.05 * r);
            u.line(g, [[-0.4 * r, -1.6 * r], [-0.2 * r, -1.8 * r]], stroke, 0.05 * r);
            u.rect(g, -0.2 * r, -2.5 * r, 0.7 * r, 0.7 * r, fill, stroke, 0.05 * r);
            u.rect(g, -0.4 * r, -2.3 * r, 0.7 * r, 0.7 * r, fill, stroke, 0.06 * r);
        }
    },
    {
        id: 'tech_drone', name: 'Drone Cap', rarity: 'rare', tags: ['tech', 'drone'], anim: true,
        draw(g, c) {
            const r = c.r;
            const by = Math.sin(c.t / 300) * 0.05 * r;
            const cy = -2.0 * r + by;
            const ry = -2.3 * r + by;
            u.line(g, [[0, cy], [-0.7 * r, ry]], '#37474f', 0.05 * r);
            u.line(g, [[0, cy], [0.7 * r, ry]], '#37474f', 0.05 * r);
            u.ellipse(g, -0.7 * r, ry, 0.3 * r, 0.05 * r, c.t / 60, 'rgba(255,255,255,0.8)', null);
            u.ellipse(g, 0.7 * r, ry, 0.3 * r, 0.05 * r, c.t / 60, 'rgba(255,255,255,0.8)', null);
            u.rect(g, -0.35 * r, cy - 0.11 * r, 0.7 * r, 0.22 * r, '#37474f', null);
            u.circle(g, 0, cy, 0.06 * r, '#ff5252');
        }
    },
    {
        id: 'tech_matrix', name: 'Matrix Code', rarity: 'legendary', tags: ['tech', 'matrix'], anim: true,
        draw(g, c) {
            const r = c.r;
            u.rect(g, -1.1 * r, -1.12 * r, 2.2 * r, 0.12 * r, 'rgba(0,60,0,0.6)', null);
            for (let i = 0; i < 5; i++) {
                const x = (i - 2) * 0.5 * r;
                for (let j = 0; j < 5; j++) {
                    const f = (c.t / 1500 + i * 0.23 + j * 0.17) % 1;
                    const y = (-3.0 + f * 1.85) * r;
                    const a = 0.25 + 0.75 * f;
                    u.rect(g, x - 0.08 * r, y, 0.16 * r, 0.14 * r, 'rgba(0,255,102,' + a.toFixed(2) + ')', null);
                }
            }
        }
    },
]);
// ---- cosmetics/packs/hat-b-western.js
Cosmetics.define({ pack: 'hat-b-western', category: 'hat', author: 'helper' }, (u) => [
    {
        id: 'western_stetson', name: 'Stetson', rarity: 'common', tags: ['western', 'brown'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.0 * r, 1.25 * r, 0.22 * r, 0, '#8d6e63');
            u.rect(g, -0.55 * r, -1.75 * r, 1.1 * r, 0.75 * r, '#a1887f');
            u.rect(g, -0.55 * r, -1.12 * r, 1.1 * r, 0.12 * r, c.team);
        }
    },
    {
        id: 'western_sheriff', name: 'Sheriff Hat', rarity: 'rare', tags: ['western', 'black', 'badge'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.0 * r, 1.4 * r, 0.25 * r, 0, '#212121');
            u.rect(g, -0.55 * r, -1.75 * r, 1.1 * r, 0.75 * r, '#263238');
            u.star(g, 0, -1.45 * r, 0.22 * r, 0.09 * r, 5, '#ffc107', '#8d6e00', 1);
        }
    },
    {
        id: 'western_bandit', name: 'Bandit Hat', rarity: 'common', tags: ['western', 'grey', 'red'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.02 * r, 1.15 * r, 0.2 * r, 0, '#455a64');
            u.rect(g, -0.5 * r, -1.45 * r, 1.0 * r, 0.42 * r, '#546e7a');
            u.rect(g, -0.5 * r, -1.3 * r, 1.0 * r, 0.16 * r, '#d32f2f');
            u.poly(g, [[0.45 * r, -1.3 * r], [0.75 * r, -1.22 * r], [0.6 * r, -1.1 * r]], '#d32f2f');
        }
    },
    {
        id: 'western_ranch', name: 'Ranch Straw', rarity: 'common', tags: ['western', 'straw', 'yellow'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.0 * r, 1.3 * r, 0.24 * r, 0, '#fff176', '#c0a800', 1);
            u.ellipse(g, -1.1 * r, -1.02 * r, 0.22 * r, 0.14 * r, 0, '#fff59d');
            u.ellipse(g, 1.1 * r, -1.02 * r, 0.22 * r, 0.14 * r, 0, '#fff59d');
            u.rect(g, -0.55 * r, -1.6 * r, 1.1 * r, 0.6 * r, '#fff9c4');
            u.rect(g, -0.55 * r, -1.2 * r, 1.1 * r, 0.1 * r, '#c0a800');
        }
    },
    {
        id: 'western_poncho', name: 'Sombrero', rarity: 'rare', tags: ['western', 'red', 'yellow'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.0 * r, 1.85 * r, 0.3 * r, 0, '#e53935', '#fdd835', 2);
            u.poly(g, [[-0.5 * r, -1.1 * r], [-0.45 * r, -2.2 * r], [0, -2.9 * r], [0.45 * r, -2.2 * r], [0.5 * r, -1.1 * r]], '#fdd835');
            u.rect(g, -0.5 * r, -1.3 * r, 1.0 * r, 0.16 * r, '#e53935');
        }
    },
    {
        id: 'western_coonskin', name: 'Coonskin', rarity: 'common', tags: ['western', 'fur', 'brown'],
        draw(g, c) {
            const r = c.r;
            const tx = -0.7 * c.look * r;
            u.line(g, [[tx * 0.6, -1.3 * r], [tx, -0.9 * r], [tx * 1.1, -0.4 * r], [tx * 1.2, 0.1 * r]], '#6d4c41', 0.22 * r, 'round');
            u.line(g, [[tx * 0.9, -0.8 * r], [tx * 1.15, -0.8 * r]], '#eeeeee', 0.06 * r, 'butt');
            u.line(g, [[tx * 1.1, -0.35 * r], [tx * 1.2, -0.35 * r]], '#eeeeee', 0.06 * r, 'butt');
            u.circle(g, 0, -1.4 * r, 0.7 * r, '#8d6e63', '#4e342e', 1);
            u.ellipse(g, 0, -1.05 * r, 0.55 * r, 0.2 * r, 0, '#5d4037');
        }
    },
    {
        id: 'western_gambler', name: 'Gambler', rarity: 'common', tags: ['western', 'green', 'card'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.0 * r, 1.2 * r, 0.2 * r, 0, '#2e7d32');
            u.rect(g, -0.5 * r, -1.55 * r, 1.0 * r, 0.6 * r, '#1b5e20');
            u.rect(g, -0.5 * r, -1.2 * r, 1.0 * r, 0.22 * r, '#43a047');
            u.poly(g, [[0.2 * r, -1.55 * r], [0.45 * r, -1.6 * r], [0.5 * r, -1.25 * r], [0.25 * r, -1.2 * r]], '#ffffff', '#9e9e9e', 1);
        }
    },
    {
        id: 'western_cavalry', name: 'Cavalry Hat', rarity: 'rare', tags: ['western', 'navy', 'gold'],
        draw(g, c) {
            const r = c.r;
            const s = c.look;
            u.ellipse(g, 0, -1.0 * r, 1.25 * r, 0.22 * r, 0, '#1a237e');
            u.poly(g, [[-0.6 * r, -1.0 * r], [0.6 * r, -1.0 * r], [0.9 * r, -1.35 * r], [0.2 * r, -1.25 * r], [-0.6 * r, -1.25 * r]], '#283593');
            u.rect(g, -0.5 * r, -1.8 * r, 1.0 * r, 0.8 * r, '#1a237e');
            u.line(g, [[-0.5 * s * r, -1.2 * r], [0.5 * s * r, -1.15 * r]], '#ffc107', 0.1 * r, 'round');
        }
    },
    {
        id: 'western_desperado', name: 'Desperado', rarity: 'epic', tags: ['western', 'black', 'silver'],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.0 * r, 1.3 * r, 0.22 * r, 0, '#101010');
            u.rect(g, -0.5 * r, -2.5 * r, 1.0 * r, 1.5 * r, '#1c1c1c');
            u.rect(g, -0.5 * r, -1.2 * r, 1.0 * r, 0.16 * r, '#37474f');
            const xs = [-0.4, -0.2, 0, 0.2, 0.4];
            for (const x of xs) u.circle(g, x * r, -1.12 * r, 0.05 * r, '#eceff1');
            u.ellipse(g, 0.45 * c.look * r, -2.2 * r, 0.12 * r, 0.5 * r, 0.5 * c.look, '#e53935');
        }
    },
    {
        id: 'western_goldrush', name: 'Gold Rush', rarity: 'legendary', tags: ['western', 'gold', 'shiny'], anim: true,
        draw(g, c) {
            const r = c.r;
            const pulse = 0.6 + 0.4 * Math.sin(c.t / 200);
            u.ellipse(g, 0, -1.0 * r, 1.3 * r, 0.24 * r, 0, '#ffd54f', '#b8860b', 1);
            u.rect(g, -0.55 * r, -1.75 * r, 1.1 * r, 0.75 * r, '#ffca28', '#b8860b', 1);
            u.rect(g, -0.55 * r, -1.12 * r, 1.1 * r, 0.12 * r, '#fff176');
            g.globalAlpha = pulse;
            u.star(g, -0.9 * r, -1.9 * r, 0.22 * r, 0.09 * r, 4, '#ffffff');
            u.star(g, 0.85 * r, -2.2 * r, 0.18 * r, 0.08 * r, 4, '#fffde7');
            g.globalAlpha = 1;
        }
    },
    // one object per item, in the order listed
]);
// ---- cosmetics/packs/skin-a-arcade.js
Cosmetics.define({ pack: 'skin-a-arcade', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'arcade_pixel', name: 'Pixel Man', rarity: 'common', tags: ['arcade', 'checker', 'retro'],
        fill: '#e53935',
        pattern: ['checker', '#fdd835', 0.3],
    },
    {
        id: 'arcade_ghost', name: 'Pac Ghost', rarity: 'common', tags: ['arcade', 'ghost', 'lilac'],
        fill: '#b39ddb',
        draw(g, c) {
            const r = c.r;
            u.poly(g, [
                [-1.2 * r, 1.3 * r], [-0.8 * r, 1.9 * r], [-0.4 * r, 1.3 * r], [0, 1.9 * r],
                [0.4 * r, 1.3 * r], [0.8 * r, 1.9 * r], [1.2 * r, 1.3 * r], [1.2 * r, 2.2 * r], [-1.2 * r, 2.2 * r],
            ], '#f3e5f5');
        },
    },
    {
        id: 'arcade_invader', name: 'Invader', rarity: 'common', tags: ['arcade', 'green', 'pixel'],
        fill: '#66bb6a',
        draw(g, c) {
            const r = c.r;
            const rows = [
                [0, 1, 0, 1, 0],
                [1, 1, 1, 1, 1],
                [1, 0, 1, 0, 1],
                [0, 1, 0, 1, 0],
            ];
            for (let j = 0; j < rows.length; j++) {
                for (let i = 0; i < 5; i++) {
                    if (rows[j][i]) u.rect(g, (-0.8 + i * 0.4) * r, (-0.6 + j * 0.4) * r, 0.3 * r, 0.3 * r, '#1b5e20');
                }
            }
        },
    },
    {
        id: 'arcade_joystick', name: 'Joystick', rarity: 'common', tags: ['arcade', 'red', 'bands'],
        fill: '#e53935',
        draw(g, c) {
            const r = c.r;
            u.rect(g, -r, -0.7 * r, 2 * r, 0.3 * r, '#111111');
            u.rect(g, -r, 0.3 * r, 2 * r, 0.3 * r, '#111111');
        },
    },
    {
        id: 'arcade_coin', name: 'Coin Op', rarity: 'common', tags: ['arcade', 'gold', 'dots'],
        fill: '#ffc107',
        pattern: ['dots', '#b8860b', 0.12, 0.45],
    },
    {
        id: 'arcade_8bit', name: '8-Bit Hero', rarity: 'common', tags: ['arcade', 'blue', 'red'],
        fill: '#1e40af',
        pattern: ['rows', ['#1e40af', '#dc2626']],
    },
    {
        id: 'arcade_neonrun', name: 'Neon Racer', rarity: 'rare', tags: ['arcade', 'neon', 'black'],
        fill: '#111111',
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-r, -0.4 * r], [r, -0.4 * r]], '#ff2fd2', 0.18 * r, 'butt');
            u.line(g, [[-r, 0.4 * r], [r, 0.4 * r]], '#ff2fd2', 0.18 * r, 'butt');
            u.line(g, [[-r, -0.1 * r], [r, -0.1 * r]], '#22d3ee', 0.14 * r, 'butt');
            u.line(g, [[-r, 0.9 * r], [r, 0.9 * r]], '#22d3ee', 0.14 * r, 'butt');
        },
    },
    {
        id: 'arcade_glitch', name: 'Glitch', rarity: 'rare', tags: ['arcade', 'glitch', 'bands'],
        fill: '#7c3aed',
        draw(g, c) {
            const r = c.r;
            const slices = [[-0.9, 0.22], [-0.2, 0.16], [0.4, 0.26], [1.0, 0.14]];
            for (const [y, h] of slices) {
                u.rect(g, -0.85 * r, y * r, 1.7 * r, h * r, '#22d3ee');
                u.rect(g, -0.7 * r, (y + 0.06) * r, 1.7 * r, h * r * 0.5, '#f43f5e');
            }
        },
    },
    {
        id: 'arcade_highscore', name: 'High Score', rarity: 'epic', tags: ['arcade', 'rainbow', 'animated'], anim: true,
        fill: (g, c) => {
            const h = (c.t * 0.12) % 360;
            return u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, [`hsl(${h}, 90%, 60%)`, `hsl(${(h + 120) % 360}, 90%, 55%)`]);
        },
        draw(g, c) {
            const r = c.r;
            const h = (c.t * 0.25) % 360;
            const alpha = 0.5 + 0.5 * Math.sin(c.t / 80);
            u.star(g, 0, 0.2 * r, 0.6 * r, 0.25 * r, 5, `hsla(${h}, 100%, 70%, ${alpha})`, null);
        },
    },
    {
        id: 'arcade_cartridge', name: 'Cartridge', rarity: 'common', tags: ['arcade', 'grey', 'label'],
        fill: '#9e9e9e',
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.7 * r, -0.6 * r, 1.4 * r, 1.0 * r, '#ffffff', '#424242', 0.06 * r);
        },
    },
]);
// ---- cosmetics/packs/skin-a-candy.js
Cosmetics.define({ pack: 'skin-a-candy', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'candy_mint', name: 'Mint Swirl', rarity: 'common', tags: ['candy', 'mint', 'green'],
        fill: '#ffffff',
        pattern: [['stripes', '#2ecc71']],
    },
    {
        id: 'candy_lolly', name: 'Lollipop', rarity: 'common', tags: ['candy', 'rainbow', 'swirl'],
        fill: '#ffffff',
        draw(g, c) {
            const r = c.r;
            const cols = ['#ff3b3b', '#ff9f1c', '#ffe066', '#2ecc71', '#3b82f6', '#a855f7'];
            for (let i = 0; i < cols.length; i++) {
                u.circle(g, 0, 0.2 * r, (0.9 - i * 0.14) * r, cols[i], null);
            }
        },
        extras(g, c) {
            const r = c.r;
            u.rect(g, -0.1 * r, 1.4 * r, 0.2 * r, 0.7 * r, '#f5f5f5', '#cfcfcf', 0.03 * r);
        },
    },
    {
        id: 'candy_gummy', name: 'Gummy Bear', rarity: 'common', tags: ['candy', 'gummy', 'red'],
        fill: 'rgba(230, 30, 60, 0.75)',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.4 * r, -0.3 * r, 0.25 * r, 0.4 * r, 0.3, 'rgba(255,255,255,0.55)', null);
            u.circle(g, 0.35 * r, 0.4 * r, 0.12 * r, 'rgba(255,255,255,0.45)', null);
        },
    },
    {
        id: 'candy_cotton', name: 'Cotton Candy', rarity: 'common', tags: ['candy', 'pink', 'blue'],
        fill: (g, c) => u.linear(g, 0, -1.3 * c.r, 0, 1.7 * c.r, ['#ff9ecf', '#8ec5ff']),
    },
    {
        id: 'candy_choc', name: 'Chocolate', rarity: 'common', tags: ['candy', 'chocolate', 'brown'],
        fill: '#6d4128',
        pattern: [['checker', '#4e2a17', 0.5]],
    },
    {
        id: 'candy_bubble', name: 'Bubblegum', rarity: 'common', tags: ['candy', 'pink', 'bubble'],
        fill: '#ff2d95',
        draw(g, c) {
            const r = c.r;
            u.circle(g, -0.4 * r, -0.4 * r, 0.2 * r, 'rgba(255,255,255,0.7)', null);
            u.circle(g, 0.35 * r, 0.3 * r, 0.12 * r, 'rgba(255,255,255,0.6)', null);
            u.circle(g, 0.1 * r, 0.9 * r, 0.08 * r, 'rgba(255,255,255,0.5)', null);
        },
    },
    {
        id: 'candy_donut', name: 'Donut', rarity: 'rare', tags: ['candy', 'donut', 'sprinkles'],
        fill: '#d9a66b',
        draw(g, c) {
            const r = c.r, rnd = u.rng(7);
            u.ellipse(g, 0, -0.2 * r, 0.95 * r, 0.7 * r, 0, '#ff7eb6', null);
            const sprinkle = ['#ffffff', '#3b82f6', '#2ecc71', '#ffe066', '#a855f7'];
            for (let i = 0; i < 16; i++) {
                const x = (rnd() * 1.6 - 0.8) * r;
                const y = (rnd() * 1.0 - 0.6) * r;
                u.ellipse(g, x, y, 0.06 * r, 0.03 * r, rnd() * 3, sprinkle[i % sprinkle.length], null);
            }
        },
    },
    {
        id: 'candy_icecream', name: 'Ice Cream', rarity: 'rare', tags: ['candy', 'icecream', 'scoops'],
        fill: '#ffffff',
        pattern: [['rows', ['#ff9ec7', '#ffe66d', '#8fd3ff']]],
    },
    {
        id: 'candy_cupcake', name: 'Cupcake', rarity: 'epic', tags: ['candy', 'cupcake', 'cherry'],
        fill: '#ffd6e8',
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, -0.7 * r, 0.6 * r, '#ff5fa2', null);
            u.circle(g, -0.45 * r, -0.2 * r, 0.4 * r, '#ff5fa2', null);
            u.circle(g, 0.45 * r, -0.2 * r, 0.4 * r, '#ff5fa2', null);
            u.circle(g, 0, 0.3 * r, 0.3 * r, '#ff8fc0', null);
        },
        extras(g, c) {
            const r = c.r;
            u.line(g, [[0, -1.3 * r], [0.2 * r, -1.9 * r]], '#2e7d32', 0.06 * r, 'round');
            u.circle(g, 0, -1.5 * r, 0.22 * r, '#d00000', '#8b0000', 0.03 * r);
        },
    },
    {
        id: 'candy_sour', name: 'Sour Worms', rarity: 'common', tags: ['candy', 'sour', 'neon'],
        fill: '#39ff14',
        pattern: [['bands', ['#39ff14', '#ff8c00']]],
    },
]);
// ---- cosmetics/packs/skin-a-cosmic.js
Cosmetics.define({ pack: 'skin-a-cosmic', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'cosmic_moon', name: 'Moon', rarity: 'common', tags: ['space', 'grey'],
        fill: '#b0bec5',
        draw(g, c) {
            const r = c.r;
            u.circle(g, -0.4 * r, 0.2 * r, 0.32 * r, '#78909c');
            u.circle(g, 0.45 * r, -0.5 * r, 0.22 * r, '#78909c');
            u.circle(g, 0.3 * r, 0.9 * r, 0.28 * r, '#78909c');
            u.circle(g, -0.5 * r, -0.6 * r, 0.15 * r, '#78909c');
        },
    },
    {
        id: 'cosmic_mars', name: 'Mars', rarity: 'common', tags: ['space', 'red'],
        fill: '#e65100',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.5 * r, 0.1 * r, 0.45 * r, 0.3 * r, 0.3, '#7f2704');
            u.ellipse(g, 0.5 * r, -0.4 * r, 0.35 * r, 0.25 * r, 0, '#7f2704');
            u.ellipse(g, 0.2 * r, 0.9 * r, 0.5 * r, 0.25 * r, -0.2, '#8d3a12');
            u.circle(g, -0.3 * r, -0.8 * r, 0.2 * r, '#8d3a12');
        },
    },
    {
        id: 'cosmic_saturn', name: 'Saturn', rarity: 'common', tags: ['space', 'tan'],
        fill: '#d7b98e',
        pattern: [['band', '#a67c52', 0.25, 0.3]],
        extras(g, c) {
            const r = c.r;
            u.ellipse(g, 0, 0.25 * r, 1.9 * r, 0.32 * r, -0.15, null, '#c9a66b', 0.14 * r);
        },
    },
    {
        id: 'cosmic_comet', name: 'Comet', rarity: 'common', tags: ['space', 'ice'],
        fill: (g, c) => u.linear(g, 0, -c.r, 0, c.r * 1.7, ['#ffffff', '#81d4fa']),
        extras(g, c) {
            const r = c.r;
            u.poly(g, [[-c.look * 0.6 * r, -0.5 * r], [-c.look * 2.3 * r, 0], [-c.look * 0.6 * r, 0.5 * r]], 'rgba(179,229,252,0.8)');
            u.poly(g, [[-c.look * 0.6 * r, -0.2 * r], [-c.look * 1.9 * r, 0.1 * r], [-c.look * 0.6 * r, 0.3 * r]], '#ffffff');
        },
    },
    {
        id: 'cosmic_alien', name: 'Little Green', rarity: 'common', tags: ['space', 'alien'],
        fill: '#7cb342',
        draw(g, c) {
            const r = c.r;
            u.circle(g, -0.5 * r, -0.3 * r, 0.35 * r, '#33691e');
            u.circle(g, 0.55 * r, 0.3 * r, 0.4 * r, '#33691e');
            u.ellipse(g, -0.1 * r, 1.0 * r, 0.45 * r, 0.3 * r, 0, '#33691e');
        },
        extras(g, c) {
            const r = c.r;
            u.line(g, [[0, -1.2 * r], [0, -2.2 * r]], '#558b2f', 0.1 * r, 'round');
            u.circle(g, 0, -2.3 * r, 0.16 * r, '#c6ff00', '#33691e', 0.05 * r);
        },
    },
    {
        id: 'cosmic_astro', name: 'Astronaut', rarity: 'common', tags: ['space', 'suit'],
        fill: '#f5f5f5',
        pattern: [['collar', '#ff7043']],
        draw(g, c) {
            const r = c.r;
            u.rect(g, -r, -1.0 * r, 2 * r, 0.3 * r, '#263238');
            u.rect(g, -r, -0.9 * r, 2 * r, 0.1 * r, '#90a4ae');
        },
    },
    {
        id: 'cosmic_nebula', name: 'Nebula', rarity: 'rare', tags: ['space', 'purple'],
        fill: (g, c) => u.radial(g, 0, 0.2 * c.r, 0.2 * c.r, 0, 0.2 * c.r, 1.6 * c.r, ['#f48fb1', '#6a1b9a']),
        draw(g, c) {
            const r = c.r, rnd = u.rng(7);
            u.circle(g, -0.5 * r, -0.2 * r, 0.55 * r, 'rgba(206,147,216,0.6)');
            u.circle(g, 0.5 * r, 0.5 * r, 0.6 * r, 'rgba(244,143,177,0.55)');
            u.circle(g, 0.1 * r, -0.7 * r, 0.4 * r, 'rgba(186,104,200,0.6)');
            for (let i = 0; i < 12; i++) u.circle(g, (rnd() * 1.8 - 0.9) * r, (rnd() * 2.6 - 1.0) * r, 0.05 * r, '#ffffff');
        },
    },
    {
        id: 'cosmic_blackhole', name: 'Black Hole', rarity: 'rare', tags: ['space', 'dark'],
        fill: '#0a0a0f',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, 0.2 * r, 1.1 * r, 0.45 * r, -0.3, null, '#9c27b0', 0.2 * r);
            u.ellipse(g, 0, 0.2 * r, 0.8 * r, 0.3 * r, -0.3, null, '#ce93d8', 0.08 * r);
            u.circle(g, 0, 0.2 * r, 0.3 * r, '#000000');
        },
    },
    {
        id: 'cosmic_supernova', name: 'Supernova', rarity: 'epic', tags: ['space', 'star'], anim: true,
        fill: (g, c) => u.linear(g, 0, -c.r, 0, c.r * 1.7, ['#ffb74d', '#ef6c00']),
        draw(g, c) {
            const r = c.r;
            const pulse = 1 + 0.15 * Math.sin(c.t / 200);
            u.star(g, 0, 0.2 * r, 1.4 * r * pulse, 0.55 * r, 10, '#fff176', '#ffeb3b', 0.05 * r);
            u.circle(g, 0, 0.2 * r, 0.35 * r, '#ffffff');
        },
    },
    {
        id: 'cosmic_quasar', name: 'Quasar', rarity: 'legendary', tags: ['space', 'rainbow'], anim: true,
        fill: (g, c) => u.radial(g, 0, 0.2 * c.r, 0.1 * c.r, 0, 0.2 * c.r, 1.5 * c.r, ['#303f9f', '#12124a']),
        draw(g, c) {
            const r = c.r;
            const cols = ['#ff1744', '#ff9100', '#ffea00', '#00e676', '#00b0ff', '#d500f9'];
            const off = Math.floor(c.t / 250);
            for (let i = 0; i < cols.length; i++) {
                u.circle(g, 0, 0.2 * r, (1.1 - i * 0.13) * r, null, cols[(i + off) % cols.length], 0.12 * r);
            }
            u.circle(g, 0, 0.2 * r, 0.2 * r, '#ffffff');
        },
    },
]);
// ---- cosmetics/packs/skin-a-forest.js
Cosmetics.define({ pack: 'skin-a-forest', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'forest_pine', name: 'Pine', rarity: 'common', tags: ['forest', 'green'],
        fill: '#1b5e20',
        pattern: [['stripes', '#0d3b13']],
    },
    {
        id: 'forest_bark', name: 'Bark', rarity: 'common', tags: ['forest', 'brown'],
        fill: '#6d4c41',
        pattern: [['bands', ['#6d4c41', '#4e342e', '#8d6e63']]],
    },
    {
        id: 'forest_mushroom', name: 'Toadstool', rarity: 'common', tags: ['forest', 'red'],
        fill: '#d32f2f',
        pattern: [['dots', '#ffffff', 0.12, 0.5]],
    },
    {
        id: 'forest_moss', name: 'Mossy Rock', rarity: 'common', tags: ['forest', 'grey'],
        fill: '#8a9a8b',
        pattern: [['blobs', ['#558b2f', '#33691e'], 6, 4]],
    },
    {
        id: 'forest_fox', name: 'Fox', rarity: 'common', tags: ['forest', 'orange'],
        fill: '#ef6c00',
        pattern: [['belly', '#ffffff']],
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) u.poly(g, [[s * 0.25 * r, -1.1 * r], [s * 0.8 * r, -2.4 * r], [s * 0.9 * r, -0.9 * r]], '#e65100');
        },
    },
    {
        id: 'forest_owl', name: 'Owl', rarity: 'common', tags: ['forest', 'brown'],
        fill: '#8d6e63',
        pattern: [['dots', '#d7ccc8', 0.12, 0.38]],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, 1.0 * r, 0.7 * r, 0.6 * r, 0, '#efebe9');
            u.poly(g, [[-0.15 * r, 0.2 * r], [0.15 * r, 0.2 * r], [0, 0.5 * r]], '#ffb300');
        },
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) u.poly(g, [[s * 0.35 * r, -1.2 * r], [s * 0.85 * r, -1.9 * r], [s * 0.9 * r, -0.9 * r]], '#6d4c41');
        }
    },
    {
        id: 'forest_deer', name: 'Fawn', rarity: 'rare', tags: ['forest', 'tan'],
        fill: '#d2b48c',
        pattern: [['dots', '#ffffff', 0.1, 0.55]],
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) u.line(g, [[s * 0.45 * r, -1.2 * r], [s * 0.8 * r, -2.2 * r], [s * 1.1 * r, -2.4 * r]], '#5d4037', 0.12 * r, 'round');
        },
    },
    {
        id: 'forest_bear', name: 'Bear', rarity: 'rare', tags: ['forest', 'brown'],
        fill: '#5d4037',
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.circle(g, s * 0.8 * r, -1.25 * r, 0.4 * r, '#5d4037');
                u.circle(g, s * 0.8 * r, -1.25 * r, 0.2 * r, '#8d6e63');
            }
        },
    },
    {
        id: 'forest_firefly', name: 'Firefly', rarity: 'epic', tags: ['forest', 'glow'], anim: true,
        fill: '#0b3d1e',
        draw(g, c) {
            const r = c.r, rnd = u.rng(7);
            for (let i = 0; i < 6; i++) {
                const x = (rnd() * 1.6 - 0.8) * r;
                const y = (rnd() * 2.4 - 0.8) * r;
                const a = 0.5 + 0.5 * Math.sin(c.t / 400 + i * 1.7);
                u.circle(g, x, y, 0.09 * r, 'rgba(255,241,118,' + a.toFixed(2) + ')', null);
            }
        },
    },
    {
        id: 'forest_leaf', name: 'Autumn Leaf', rarity: 'common', tags: ['forest', 'autumn'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#c62828', '#ef6c00', '#fdd835']),
        draw(g, c) {
            const r = c.r;
            u.line(g, [[0, -1.1 * r], [0, 1.5 * r]], 'rgba(255,255,255,0.4)', 0.06 * r, 'round');
        },
    },
]);
// ---- cosmetics/packs/skin-a-frost.js
Cosmetics.define({ pack: 'skin-a-frost', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'frost_snowman', name: 'Snowman', rarity: 'common', tags: ['winter', 'white'],
        fill: '#ffffff',
        draw(g, c) {
            const r = c.r;
            u.rect(g, -r, 0.9 * r, 2 * r, 0.25 * r, '#d32f2f');
            for (const y of [0.2, 0.6]) u.circle(g, 0, y * r, 0.09 * r, '#222222');
        },
    },
    {
        id: 'frost_ice', name: 'Ice Cube', rarity: 'common', tags: ['winter', 'cyan'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#e0f7fa', '#4dd0e1']),
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.7 * r, -0.9 * r], [-0.4 * r, -0.3 * r]], 'rgba(255,255,255,0.8)', 0.12 * r, 'round');
        },
    },
    {
        id: 'frost_penguin', name: 'Penguin', rarity: 'common', tags: ['winter', 'black'],
        fill: '#1b1b1b',
        pattern: [['belly', '#ffffff']],
        extras(g, c) {
            const r = c.r, l = c.look;
            u.poly(g, [[l * 0.9 * r, -0.1 * r], [l * 1.3 * r, 0.1 * r], [l * 0.9 * r, 0.3 * r]], '#ff9800');
        },
    },
    {
        id: 'frost_polar', name: 'Polar Bear', rarity: 'common', tags: ['winter', 'white', 'bear'],
        fill: '#ffffff',
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.circle(g, s * 0.8 * r, -1.3 * r, 0.35 * r, '#e0e7ee', '#cfd8dc', 0.05 * r);
                u.circle(g, s * 0.8 * r, -1.3 * r, 0.16 * r, '#b0bec5', null);
            }
        },
    },
    {
        id: 'frost_cocoa', name: 'Hot Cocoa', rarity: 'common', tags: ['winter', 'brown', 'drink'],
        fill: '#6d4c41',
        pattern: [['dots', '#ffffff', 0.12, 0.5]],
    },
    {
        id: 'frost_gingerbread', name: 'Gingerbread', rarity: 'common', tags: ['winter', 'tan', 'cookie'],
        fill: '#d7a86e',
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.8 * r, 0.3 * r], [-0.4 * r, 0.5 * r], [0, 0.3 * r], [0.4 * r, 0.5 * r], [0.8 * r, 0.3 * r]], '#ffffff', 0.12 * r, 'round');
            u.line(g, [[-0.8 * r, 0.9 * r], [-0.4 * r, 1.1 * r], [0, 0.9 * r], [0.4 * r, 1.1 * r], [0.8 * r, 0.9 * r]], '#ffffff', 0.12 * r, 'round');
        },
    },
    {
        id: 'frost_snowflake', name: 'Snowflake', rarity: 'rare', tags: ['winter', 'blue', 'star'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#81d4fa', '#1565c0']),
        draw(g, c) {
            const r = c.r;
            u.star(g, -0.5 * r, 0.3 * r, 0.3 * r, 0.12 * r, 6, '#ffffff');
            u.star(g, 0.5 * r, 0.9 * r, 0.3 * r, 0.12 * r, 6, '#ffffff');
            u.star(g, 0, 1.35 * r, 0.25 * r, 0.1 * r, 6, '#ffffff');
        },
    },
    {
        id: 'frost_aurora', name: 'Aurora', rarity: 'rare', tags: ['winter', 'green', 'purple', 'sky'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#69f0ae', '#7e57c2']),
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.3 * r, -0.8 * r, 0.9 * r, 0.12 * r, -0.2, 'rgba(255,255,255,0.35)');
            u.ellipse(g, 0.3 * r, 0.6 * r, 0.9 * r, 0.12 * r, 0.2, 'rgba(255,255,255,0.3)');
        },
    },
    {
        id: 'frost_yeti', name: 'Yeti', rarity: 'epic', tags: ['winter', 'white', 'blue', 'monster'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#f5fbff', '#90caf9']),
        draw(g, c) {
            const r = c.r;
            for (const [x, y] of [[-0.7, 0.2], [0.7, 0.2], [-0.5, 1.0], [0.5, 1.0], [0, 0.6]]) {
                u.circle(g, x * r, y * r, 0.14 * r, 'rgba(255,255,255,0.6)');
            }
        },
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.poly(g, [[s * 0.6 * r, -1.2 * r], [s * 0.9 * r, -1.9 * r], [s * 0.2 * r, -1.4 * r]], '#eceff1', '#90a4ae', 0.04 * r);
            }
        },
    },
    {
        id: 'frost_elf', name: 'Elf', rarity: 'common', tags: ['winter', 'green', 'red', 'elf'],
        fill: '#2e7d32',
        pattern: [['rows', ['#2e7d32', '#c62828']]],
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.poly(g, [[s * 0.9 * r, -0.6 * r], [s * 1.5 * r, -0.9 * r], [s * 0.9 * r, -0.2 * r]], '#f2c6a0');
            }
        },
    },
]);
// ---- cosmetics/packs/skin-a-fruit.js
Cosmetics.define({ pack: 'skin-a-fruit', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'fruit_lime', name: 'Lime', rarity: 'common', tags: ['fruit', 'green'],
        fill: '#a3e635', pattern: [['dots', '#ecfccb', 0.1, 0.45], ['collar', '#3f6212']]
    },
    {
        id: 'fruit_cherry', name: 'Cherry', rarity: 'common', tags: ['fruit', 'red'],
        fill: '#b71c1c',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.4 * r, -0.3 * r, 0.22 * r, 0.55 * r, 0.25, 'rgba(255,255,255,0.5)');
        }
    },
    {
        id: 'fruit_orange', name: 'Orange', rarity: 'common', tags: ['fruit', 'orange'],
        fill: '#ff9800', pattern: [['dots', '#e65100', 0.08, 0.4]]
    },
    {
        id: 'fruit_blueberry', name: 'Blueberry', rarity: 'common', tags: ['fruit', 'blue'],
        fill: '#4f5b8a',
        draw(g, c) {
            const r = c.r;
            u.star(g, 0, 0.75 * r, 0.28 * r, 0.12 * r, 5, '#1f2a4d');
        }
    },
    {
        id: 'fruit_banana', name: 'Banana', rarity: 'common', tags: ['fruit', 'yellow'],
        fill: '#fdd835', pattern: [['band', '#5d4037', -1.0, 0.18], ['band', '#5d4037', 1.5, 0.18]]
    },
    {
        id: 'fruit_grape', name: 'Grape Bunch', rarity: 'common', tags: ['fruit', 'purple'],
        fill: '#6a1b9a', pattern: ['blobs', ['#8e24aa', '#ab47bc', '#4a148c'], 14, 7]
    },
    {
        id: 'fruit_strawberry', name: 'Strawberry', rarity: 'rare', tags: ['fruit', 'red'],
        fill: '#e53935', pattern: [['dots', '#fff176', 0.09, 0.5], ['collar', '#2e7d32']],
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) u.poly(g, [[0, -1.2 * r], [s * 0.9 * r, -1.5 * r], [s * 0.6 * r, -1.0 * r]], '#43a047');
        }
    },
    {
        id: 'fruit_kiwi', name: 'Kiwi', rarity: 'rare', tags: ['fruit', 'brown'],
        fill: '#8d6e63', pattern: [['dots', '#5d4037', 0.07, 0.35]],
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, 0.2 * r, 0.6 * r, 0.95 * r, 0, null, '#7cb342', 0.12 * r);
            u.ellipse(g, 0, 0.2 * r, 0.3 * r, 0.5 * r, 0, '#c5e1a5', null);
        }
    },
    {
        id: 'fruit_dragon', name: 'Dragonfruit', rarity: 'epic', tags: ['fruit', 'pink'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#ff4fa3', '#c2185b']),
        draw(g, c) {
            const r = c.r, rnd = u.rng(3);
            for (let i = 0; i < 14; i++) u.ellipse(g, (rnd() * 1.8 - 0.9) * r, (rnd() * 2.6 - 1.0) * r, 0.05 * r, 0.09 * r, 0, '#1b1b1b');
        },
        extras(g, c) { const r = c.r; for (const s of [-1, 1]) u.poly(g, [[s * 0.9 * r, -0.2 * r], [s * 1.35 * r, -0.5 * r], [s * 0.95 * r, 0.2 * r]], '#7cb342'); }
    },
    {
        id: 'fruit_golden', name: 'Golden Apple', rarity: 'common', tags: ['fruit', 'gold'],
        fill: '#ffd54f',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.4 * r, -0.3 * r, 0.18 * r, 0.35 * r, 0.3, 'rgba(255,255,255,0.6)');
        },
        extras(g, c) {
            const r = c.r;
            u.line(g, [[0, -1.3 * r], [0.15 * r, -1.8 * r]], '#5d4037', 0.1 * r, 'round');
            u.poly(g, [[0.15 * r, -1.7 * r], [0.7 * r, -2.1 * r], [0.6 * r, -1.55 * r]], '#43a047');
        }
    },
]);
// ---- cosmetics/packs/skin-a-gem.js
Cosmetics.define({ pack: 'skin-a-gem', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'gem_ruby', name: 'Ruby', rarity: 'common', tags: ['gem', 'red'],
        fill: (g, c) => u.linear(g, 0, -1.3 * c.r, 0, 1.7 * c.r, ['#e53935', '#7f0000']),
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.7 * r, -0.4 * r], [0, -0.9 * r], [0.7 * r, -0.4 * r], [0, 0.2 * r]], '#ff5252');
            u.poly(g, [[-0.7 * r, -0.4 * r], [0, 0.2 * r], [-0.2 * r, 0.9 * r]], '#b71c1c');
            u.poly(g, [[0.7 * r, -0.4 * r], [0, 0.2 * r], [0.2 * r, 0.9 * r]], '#c62828');
            u.line(g, [[-0.7 * r, -0.4 * r], [0, 0.2 * r], [0.7 * r, -0.4 * r]], '#ffcdd2', 0.08 * r);
        },
    },
    {
        id: 'gem_sapphire', name: 'Sapphire', rarity: 'common', tags: ['gem', 'blue'],
        fill: (g, c) => u.linear(g, 0, -1.3 * c.r, 0, 1.7 * c.r, ['#1e88e5', '#0d2a6b']),
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.7 * r, -0.4 * r], [0, -0.9 * r], [0.7 * r, -0.4 * r], [0, 0.2 * r]], '#42a5f5');
            u.poly(g, [[-0.7 * r, -0.4 * r], [0, 0.2 * r], [-0.2 * r, 0.9 * r]], '#0d47a1');
            u.poly(g, [[0.7 * r, -0.4 * r], [0, 0.2 * r], [0.2 * r, 0.9 * r]], '#1565c0');
            u.line(g, [[-0.7 * r, -0.4 * r], [0, 0.2 * r], [0.7 * r, -0.4 * r]], '#bbdefb', 0.08 * r);
        },
    },
    {
        id: 'gem_emerald', name: 'Emerald', rarity: 'common', tags: ['gem', 'green'],
        fill: (g, c) => u.linear(g, 0, -1.3 * c.r, 0, 1.7 * c.r, ['#43a047', '#1b5e20']),
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.6 * r, -0.6 * r], [0.6 * r, -0.6 * r], [0.5 * r, 0.6 * r], [-0.5 * r, 0.6 * r]], '#81c784');
            u.poly(g, [[-0.35 * r, -0.3 * r], [0.35 * r, -0.3 * r], [0.3 * r, 0.3 * r], [-0.3 * r, 0.3 * r]], '#66bb6a');
            u.line(g, [[-0.6 * r, -0.6 * r], [0.6 * r, -0.6 * r], [0.5 * r, 0.6 * r], [-0.5 * r, 0.6 * r], [-0.6 * r, -0.6 * r]], '#c8e6c9', 0.07 * r);
        },
    },
    {
        id: 'gem_amber', name: 'Amber', rarity: 'common', tags: ['gem', 'orange'],
        fill: (g, c) => u.radial(g, -0.4 * c.r, -0.6 * c.r, 0.1 * c.r, 0, 0, 1.6 * c.r, ['#ffe082', '#ff8f00', '#8a4b00']),
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.45 * r, -0.7 * r, 0.3 * r, 0.18 * r, -0.5, 'rgba(255,255,255,0.7)');
        },
    },
    {
        id: 'gem_amethyst', name: 'Amethyst', rarity: 'common', tags: ['gem', 'purple'],
        fill: (g, c) => u.linear(g, -c.r, -c.r, c.r, c.r, ['#ce93d8', '#8e24aa', '#38006b']),
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[0, -1.0 * r], [0.5 * r, -0.4 * r], [0.35 * r, 0.5 * r], [0, 0.9 * r]], 'rgba(255,255,255,0.18)');
            u.line(g, [[0, -1.0 * r], [0, 0.9 * r]], 'rgba(255,255,255,0.35)', 0.06 * r);
        },
    },
    {
        id: 'gem_opal', name: 'Opal', rarity: 'rare', tags: ['gem', 'pearl'],
        fill: '#f7f4ff',
        pattern: ['blobs', ['#ffccf9', '#b9fbc0', '#a0e7ff', '#fff5ba'], 6, 7],
    },
    {
        id: 'gem_topaz', name: 'Topaz', rarity: 'rare', tags: ['gem', 'yellow'],
        fill: (g, c) => u.linear(g, 0, -1.3 * c.r, 0, 1.7 * c.r, ['#fdd835', '#f9a825']),
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.7 * r, -0.4 * r], [0, -0.9 * r], [0.7 * r, -0.4 * r], [0, 0.2 * r]], '#fff59d');
            u.poly(g, [[-0.7 * r, -0.4 * r], [0, 0.2 * r], [-0.2 * r, 0.9 * r]], '#f57f17');
            u.poly(g, [[0.7 * r, -0.4 * r], [0, 0.2 * r], [0.2 * r, 0.9 * r]], '#fbc02d');
            u.line(g, [[-0.7 * r, -0.4 * r], [0, 0.2 * r], [0.7 * r, -0.4 * r]], '#fffde7', 0.08 * r);
        },
    },
    {
        id: 'gem_diamond', name: 'Diamond', rarity: 'epic', tags: ['gem', 'white', 'sparkle'],
        fill: (g, c) => u.linear(g, 0, -1.3 * c.r, 0, 1.7 * c.r, ['#e0f7fa', '#80deea']),
        draw(g, c) {
            const r = c.r;
            u.poly(g, [[-0.7 * r, -0.4 * r], [0, -0.9 * r], [0.7 * r, -0.4 * r], [0, 0.2 * r]], '#ffffff');
            u.poly(g, [[-0.7 * r, -0.4 * r], [0, 0.2 * r], [-0.2 * r, 0.9 * r]], '#4dd0e1');
            u.poly(g, [[0.7 * r, -0.4 * r], [0, 0.2 * r], [0.2 * r, 0.9 * r]], '#00acc1');
            u.line(g, [[-0.7 * r, -0.4 * r], [0, 0.2 * r], [0.7 * r, -0.4 * r]], '#ffffff', 0.08 * r);
            u.star(g, 0.5 * r, -0.8 * r, 0.3 * r, 0.08 * r, 4, '#ffffff');
        },
    },
    {
        id: 'gem_obsidian', name: 'Obsidian', rarity: 'common', tags: ['gem', 'black'],
        fill: (g, c) => u.linear(g, 0, -1.3 * c.r, 0, 1.7 * c.r, ['#3a3a3a', '#0a0a0a']),
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.3 * r, -0.6 * r, 0.45 * r, 0.12 * r, -0.6, 'rgba(255,255,255,0.4)');
            u.line(g, [[0.2 * r, -0.2 * r], [0.6 * r, 0.6 * r]], 'rgba(255,255,255,0.15)', 0.1 * r);
        },
    },
    {
        id: 'gem_rainbow', name: 'Prism', rarity: 'legendary', tags: ['gem', 'rainbow', 'animated'], anim: true,
        fill: '#ffffff',
        draw(g, c) {
            const r = c.r;
            for (let i = 0; i < 8; i++) {
                g.fillStyle = `hsl(${(i * 45 + c.t / 15) % 360}, 90%, 60%)`;
                g.fillRect(-r + i * 0.25 * r, -1.3 * r, 0.25 * r, 3 * r);
            }
            u.ellipse(g, -0.3 * r, -0.7 * r, 0.3 * r, 0.12 * r, -0.6, 'rgba(255,255,255,0.7)');
        },
    },
]);
// ---- cosmetics/packs/skin-a-knight.js
Cosmetics.define({ pack: 'skin-a-knight', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'knight_iron', name: 'Iron Knight', rarity: 'common', tags: ['knight', 'silver', 'armor'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#eceff1', '#90a4ae']),
        pattern: [['band', '#607d8b', -0.3, 0.12]],
        draw(g, c) {
            const r = c.r;
            for (const x of [-0.6, -0.2, 0.2, 0.6]) for (const y of [-0.6, 0.1, 0.8]) u.circle(g, x * r, y * r, 0.06 * r, '#455a64');
        },
    },
    {
        id: 'knight_bronze', name: 'Bronze Armor', rarity: 'common', tags: ['knight', 'bronze', 'armor'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#d08a4e', '#a0612a']),
        pattern: [['band', '#6d3b1a', -0.2, 0.16], ['band', '#6d3b1a', 0.5, 0.16]],
    },
    {
        id: 'knight_squire', name: 'Squire', rarity: 'common', tags: ['knight', 'blue', 'tabard'],
        fill: '#1e5fb4',
        pattern: [['sash', '#f5c542'], ['collar', '#e8eaf6']],
    },
    {
        id: 'knight_archer', name: 'Archer', rarity: 'common', tags: ['knight', 'green', 'tunic'],
        fill: '#2e7d32',
        pattern: [['collar', '#a5d6a7']],
    },
    {
        id: 'knight_peasant', name: 'Peasant', rarity: 'common', tags: ['knight', 'cloth', 'rough'],
        fill: '#d7c4a0',
        pattern: [['blobs', ['#8d6e63', '#a1887f', '#6d4c41'], 7, 11]],
    },
    {
        id: 'knight_banner', name: 'Banner', rarity: 'common', tags: ['knight', 'heraldic', 'team'],
        fill: '#f5f5f5',
        draw(g, c) {
            const r = c.r;
            u.rect(g, -r, -1.5 * r, r, 3.5 * r, c.team, null);
        },
    },
    {
        id: 'knight_dragonscale', name: 'Dragon Scale', rarity: 'rare', tags: ['knight', 'red', 'scale'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#c62828', '#7f0000']),
        pattern: [['rows', ['#b71c1c', '#e53935']]],
    },
    {
        id: 'knight_royal', name: 'Royal Guard', rarity: 'rare', tags: ['knight', 'red', 'gold', 'royal'],
        fill: '#c62828',
        pattern: [['checker', '#ffd54f', 0.4]],
    },
    {
        id: 'knight_paladin', name: 'Paladin', rarity: 'epic', tags: ['knight', 'white', 'gold', 'holy'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#ffffff', '#ffe082']),
        draw(g, c) {
            const r = c.r;
            u.circle(g, 0, 0.1 * r, 0.9 * r, u.radial(g, 0, 0.1 * r, 0, 0, 0.1 * r, 0.9 * r, ['rgba(255,235,59,0.8)', 'rgba(255,235,59,0)']));
            u.rect(g, -0.12 * r, -0.7 * r, 0.24 * r, 1.2 * r, '#ffca28', null);
            u.rect(g, -0.45 * r, -0.3 * r, 0.9 * r, 0.24 * r, '#ffca28', null);
        },
    },
    {
        id: 'knight_mage', name: 'Court Mage', rarity: 'common', tags: ['knight', 'indigo', 'gold', 'magic'],
        fill: '#283593',
        draw(g, c) {
            const r = c.r, rnd = u.rng(4);
            for (let i = 0; i < 6; i++) u.star(g, (rnd() * 1.4 - 0.7) * r, (rnd() * 2.4 - 0.8) * r, 0.1 * r, 0.04 * r, 5, '#ffd54f', null);
        },
    },
]);
// ---- cosmetics/packs/skin-a-ocean.js
Cosmetics.define({ pack: 'skin-a-ocean', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'ocean_wave', name: 'Wave', rarity: 'common', tags: ['ocean', 'blue'],
        fill: '#1e88e5',
        draw(g, c) {
            const r = c.r;
            for (const y of [-0.2, 0.4, 1.0]) {
                const pts = [];
                for (let i = 0; i <= 8; i++) pts.push([(-0.9 + i * 0.225) * r, (y + Math.sin(i * Math.PI / 2) * 0.12) * r]);
                u.line(g, pts, '#ffffff', 0.09 * r, 'round');
            }
        },
    },
    {
        id: 'ocean_coral', name: 'Coral', rarity: 'common', tags: ['ocean', 'pink'],
        fill: '#ff7f7f',
        pattern: [['blobs', ['#ff4f79', '#ffc1b8'], 7, 4]],
    },
    {
        id: 'ocean_clownfish', name: 'Clownfish', rarity: 'common', tags: ['ocean', 'orange'],
        fill: '#ff7a1a',
        pattern: [['band', '#ffffff', -0.1, 0.35], ['band', '#ffffff', 0.9, 0.35]],
    },
    {
        id: 'ocean_jelly', name: 'Jellyfish', rarity: 'common', tags: ['ocean', 'lilac'],
        fill: 'rgba(200,162,255,0.85)',
        extras(g, c) {
            const r = c.r;
            for (const x of [-0.6, -0.2, 0.2, 0.6]) u.line(g, [[x * r, 1.4 * r], [(x + 0.12) * r, 1.8 * r], [x * r, 2.05 * r]], '#b388ff', 0.07 * r, 'round');
        },
    },
    {
        id: 'ocean_seaweed', name: 'Kelp', rarity: 'common', tags: ['ocean', 'green'],
        fill: '#2e7d32',
        draw(g, c) {
            const r = c.r;
            for (const y of [-0.2, 0.4, 1.0]) {
                const pts = [];
                for (let i = 0; i <= 8; i++) pts.push([(-0.9 + i * 0.225) * r, (y + Math.sin(i * Math.PI / 2 + 1) * 0.12) * r]);
                u.line(g, pts, '#81c784', 0.09 * r, 'round');
            }
        },
    },
    {
        id: 'ocean_pearl', name: 'Pearl', rarity: 'common', tags: ['ocean', 'white'],
        fill: (g, c) => u.radial(g, -0.3 * c.r, -0.5 * c.r, 0.1 * c.r, 0, 0, 1.6 * c.r, ['#ffffff', '#f8bbd0', '#f3e5f5']),
    },
    {
        id: 'ocean_shark', name: 'Shark', rarity: 'rare', tags: ['ocean', 'grey'],
        fill: '#78909c',
        pattern: [['belly', '#eceff1']],
        extras(g, c) {
            const r = c.r;
            u.poly(g, [[-0.1 * r, -1.1 * r], [0.45 * r, -1.1 * r], [0.15 * r, -2.1 * r]], '#607d8b');
        },
    },
    {
        id: 'ocean_octopus', name: 'Octopus', rarity: 'rare', tags: ['ocean', 'purple'],
        fill: '#8e24aa',
        pattern: [['dots', '#e1bee7', 0.1, 0.45]],
        extras(g, c) {
            const r = c.r;
            for (const x of [-0.7, -0.25, 0.25, 0.7]) u.line(g, [[x * r, 1.3 * r], [(x + 0.15) * r, 1.8 * r], [x * r, 2.05 * r]], '#8e24aa', 0.22 * r, 'round');
        },
    },
    {
        id: 'ocean_anglerfish', name: 'Anglerfish', rarity: 'epic', tags: ['ocean', 'dark', 'glow'], anim: true,
        fill: '#1a1a2e',
        extras(g, c) {
            const r = c.r, s = c.look;
            const p = 0.5 + 0.5 * Math.sin(c.t / 300);
            const lx = 0.6 * r * s, ly = -2.1 * r;
            u.line(g, [[0.2 * r * s, -1.2 * r], [lx, ly]], '#2a2a40', 0.07 * r, 'round');
            u.circle(g, lx, ly, (0.22 + 0.06 * p) * r, 'rgba(255,235,59,' + (0.3 + 0.3 * p) + ')');
            u.circle(g, lx, ly, 0.12 * r, '#fff59d');
        },
    },
    {
        id: 'ocean_poseidon', name: 'Poseidon', rarity: 'legendary', tags: ['ocean', 'teal', 'gold'],
        fill: (g, c) => u.linear(g, 0, -1.3 * c.r, 0, 1.7 * c.r, ['#00695c', '#004d40']),
        draw(g, c) {
            const r = c.r, gold = '#ffd54f';
            u.line(g, [[0, 0.3 * r], [0, 1.5 * r]], gold, 0.12 * r, 'round');
            u.line(g, [[-0.3 * r, -0.1 * r], [-0.3 * r, 0.25 * r], [0, 0.45 * r], [0.3 * r, 0.25 * r], [0.3 * r, -0.1 * r]], gold, 0.1 * r, 'round');
            u.line(g, [[-0.4 * r, 0.25 * r], [0.4 * r, 0.25 * r]], gold, 0.1 * r, 'round');
            u.poly(g, [[-0.75 * r, -0.9 * r], [-0.5 * r, -0.9 * r], [-0.8 * r, 0.7 * r], [-1.0 * r, 0.7 * r]], 'rgba(255,255,255,0.18)', null);
        },
    },
]);
// ---- cosmetics/packs/skin-a-safari.js
Cosmetics.define({ pack: 'skin-a-safari', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'safari_lion', name: 'Lion', rarity: 'common', tags: ['safari', 'golden'],
        fill: '#e8b130',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, 0.3 * r, 0.5 * r, 0.35 * r, 0, '#f7d774');
        },
        extras(g, c) {
            const r = c.r;
            u.circle(g, 0, -0.5 * r, 1.45 * r, '#b5651d');
        },
    },
    {
        id: 'safari_zebra', name: 'Zebra', rarity: 'common', tags: ['safari', 'stripes'],
        fill: '#ffffff',
        pattern: ['stripes', '#1b1b1b'],
    },
    {
        id: 'safari_giraffe', name: 'Giraffe', rarity: 'common', tags: ['safari', 'yellow'],
        fill: '#ffe066',
        pattern: ['blobs', ['#8d5524'], 7, 3],
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.line(g, [[s * 0.35 * r, -1.2 * r], [s * 0.35 * r, -1.6 * r]], '#8d5524', 0.14 * r, 'round');
                u.circle(g, s * 0.35 * r, -1.65 * r, 0.14 * r, '#5d3a1a');
            }
        },
    },
    {
        id: 'safari_elephant', name: 'Elephant', rarity: 'common', tags: ['safari', 'grey'],
        fill: '#9e9e9e',
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) u.ellipse(g, s * 1.1 * r, -0.1 * r, 0.7 * r, 0.9 * r, 0, '#bdbdbd');
            u.line(g, [[0, 0.4 * r], [0.5 * r * c.look, 0.9 * r], [0.4 * r * c.look, 1.4 * r]], '#9e9e9e', 0.25 * r, 'round');
        },
    },
    {
        id: 'safari_leopard', name: 'Leopard', rarity: 'common', tags: ['safari', 'spotted'],
        fill: '#d9a441',
        pattern: ['dots', '#3e2723', 0.12, 0.5],
    },
    {
        id: 'safari_flamingo', name: 'Flamingo', rarity: 'common', tags: ['safari', 'pink'],
        fill: (g, c) => u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, ['#ffc1e3', '#ff4fa3']),
        extras(g, c) {
            const r = c.r;
            u.poly(g, [[0.3 * r * c.look, -0.5 * r], [1.0 * r * c.look, -0.3 * r], [0.3 * r * c.look, -0.1 * r]], '#ff8a00');
        },
    },
    {
        id: 'safari_panda', name: 'Panda', rarity: 'rare', tags: ['safari', 'black', 'white'],
        fill: '#ffffff',
        draw(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) u.ellipse(g, s * 0.45 * r, -0.4 * r, 0.35 * r, 0.3 * r, 0, '#1b1b1b');
        },
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) u.circle(g, s * 0.8 * r, -1.25 * r, 0.4 * r, '#1b1b1b');
        },
    },
    {
        id: 'safari_cheetah', name: 'Cheetah', rarity: 'rare', tags: ['safari', 'dots', 'fast'],
        fill: '#e0a458',
        pattern: ['dots', '#5d3a1a', 0.08, 0.4],
        draw(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) u.line(g, [[s * 0.45 * r, -0.2 * r], [s * 0.55 * r, 0.5 * r]], '#3e2723', 0.08 * r, 'round');
        },
    },
    {
        id: 'safari_chameleon', name: 'Chameleon', rarity: 'epic', tags: ['safari', 'shift', 'colour'], anim: true,
        fill: (g, c) => {
            const h = (c.t / 20) % 360;
            return u.linear(g, 0, -c.r * 1.3, 0, c.r * 1.7, [`hsl(${h},80%,55%)`, `hsl(${(h + 90) % 360},80%,45%)`]);
        },
        extras(g, c) {
            const r = c.r;
            const h = (c.t / 20) % 360;
            for (const s of [-1, 1]) u.circle(g, s * 1.0 * r, -0.9 * r, 0.35 * r, '#7cb342');
            u.line(g, [[-0.6 * c.look * r, 1.2 * r], [-1.5 * c.look * r, 1.5 * r], [-1.2 * c.look * r, 0.9 * r]], `hsl(${(h + 180) % 360},80%,50%)`, 0.15 * r, 'round');
        },
    },
    {
        id: 'safari_parrot', name: 'Parrot', rarity: 'common', tags: ['safari', 'bird', 'colourful'],
        fill: '#e53935',
        pattern: ['rows', ['#e53935', '#fdd835', '#1e88e5']],
        extras(g, c) {
            const r = c.r;
            u.poly(g, [[0.9 * r * c.look, -0.4 * r], [1.4 * r * c.look, -0.1 * r], [0.9 * r * c.look, 0.2 * r]], '#ff9800');
        },
    },
]);
// ---- cosmetics/packs/skin-a-snack.js
Cosmetics.define({ pack: 'skin-a-snack', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'snack_pizza', name: 'Pizza', rarity: 'common', tags: ['food', 'tan'],
        fill: '#e8b45c',
        draw(g, c) {
            const r = c.r;
            const spots = [[-0.45, -0.3], [0.35, -0.25], [-0.1, 0.25], [0.55, 0.45], [-0.55, 0.55], [0.1, 0.8]];
            for (const [x, y] of spots) u.circle(g, x * r, y * r, 0.17 * r, '#c62828', '#8e0000', 0.04 * r);
        }
    },
    {
        id: 'snack_burger', name: 'Burger', rarity: 'common', tags: ['food', 'bun'],
        fill: '#d89a4a',
        draw(g, c) {
            const r = c.r;
            u.rect(g, -1 * r, -0.1 * r, 2 * r, 0.22 * r, '#66bb6a');
            u.rect(g, -1 * r, 0.22 * r, 2 * r, 0.3 * r, '#5d3a1a');
            u.rect(g, -1 * r, 0.62 * r, 2 * r, 0.16 * r, '#66bb6a');
        }
    },
    {
        id: 'snack_fries', name: 'Fries', rarity: 'common', tags: ['food', 'red'],
        fill: '#fdd835',
        draw(g, c) {
            const r = c.r;
            u.rect(g, -1 * r, 0.35 * r, 2 * r, 1.4 * r, '#d32f2f');
            for (const x of [-0.5, 0, 0.5]) u.line(g, [[x * r, 0.5 * r], [x * r, 1.6 * r]], '#ffee58', 0.14 * r);
        },
        extras(g, c) {
            const r = c.r;
            for (const x of [-0.5, 0, 0.5]) u.rect(g, (x - 0.08) * r, -2.4 * r, 0.16 * r, 1.0 * r, '#ffeb3b');
        }
    },
    {
        id: 'snack_taco', name: 'Taco', rarity: 'common', tags: ['food', 'yellow'],
        fill: '#fbc02d',
        pattern: [['blobs', ['#43a047', '#e53935'], 6, 7]]
    },
    {
        id: 'snack_sushi', name: 'Sushi', rarity: 'common', tags: ['food', 'white'],
        fill: '#fafafa',
        pattern: [['band', '#1b1b1b', 0.2, 0.45]]
    },
    {
        id: 'snack_pretzel', name: 'Pretzel', rarity: 'common', tags: ['food', 'brown'],
        fill: '#8d5524',
        pattern: [['dots', '#f5f5f5', 0.12, 0.5]]
    },
    {
        id: 'snack_hotdog', name: 'Hot Dog', rarity: 'rare', tags: ['food', 'bun'],
        fill: '#e0a96d',
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.8 * r, -0.2 * r], [-0.4 * r, -0.45 * r], [0, -0.2 * r], [0.4 * r, -0.45 * r], [0.8 * r, -0.2 * r]], '#e53935', 0.14 * r, 'round');
            u.line(g, [[-0.8 * r, 0.4 * r], [-0.4 * r, 0.15 * r], [0, 0.4 * r], [0.4 * r, 0.15 * r], [0.8 * r, 0.4 * r]], '#e53935', 0.14 * r, 'round');
        }
    },
    {
        id: 'snack_cookie', name: 'Cookie', rarity: 'rare', tags: ['food', 'chocolate'],
        fill: '#c8a165',
        draw(g, c) {
            const r = c.r;
            const chips = [[-0.5, -0.4], [0.3, -0.3], [-0.2, 0.2], [0.6, 0.3], [-0.6, 0.7], [0.1, 0.9]];
            for (const [x, y] of chips) u.ellipse(g, x * r, y * r, 0.16 * r, 0.11 * r, 0.4, '#4e2a14');
        }
    },
    {
        id: 'snack_ramen', name: 'Ramen', rarity: 'epic', tags: ['food', 'broth'], anim: true,
        fill: '#ff8f00',
        draw(g, c) {
            const r = c.r;
            u.rect(g, -1 * r, 0.2 * r, 2 * r, 0.25 * r, '#fff8e1');
            u.ellipse(g, -0.3 * r, 0.9 * r, 0.25 * r, 0.12 * r, 0, '#fdd835');
            u.ellipse(g, 0.4 * r, 0.8 * r, 0.22 * r, 0.1 * r, 0, '#e53935');
            u.line(g, [[-0.6 * r, 0.35 * r], [0.6 * r, 0.35 * r]], '#66bb6a', 0.08 * r, 'round');
        },
        extras(g, c) {
            const r = c.r;
            for (let i = 0; i < 3; i++) {
                const x = (-0.6 + i * 0.6) * r;
                const wob = Math.sin(c.t / 400 + i * 1.7) * 0.12 * r;
                u.line(g, [[x, -1.4 * r], [x + wob, -1.9 * r], [x - wob, -2.4 * r]], 'rgba(255,255,255,0.85)', 0.1 * r, 'round');
            }
        }
    },
    {
        id: 'snack_popcorn', name: 'Popcorn', rarity: 'common', tags: ['food', 'red'],
        fill: '#fafafa',
        pattern: [['stripes', '#e53935']],
        draw(g, c) {
            const r = c.r, rnd = u.rng(5);
            for (let i = 0; i < 9; i++) u.circle(g, (rnd() * 1.6 - 0.8) * r, (rnd() * 2.2 - 0.8) * r, 0.1 * r, '#ffd54f');
        }
    },
]);
// ---- cosmetics/packs/skin-a-spooky.js
Cosmetics.define({ pack: 'skin-a-spooky', category: 'skin', author: 'helper' }, (u) => [
    {
        id: 'spooky_ghost', name: 'Boo', rarity: 'common', tags: ['spooky', 'ghost', 'white'],
        fill: '#f5f5f5',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, -0.45 * r, -0.4 * r, 0.38 * r, 0.3 * r, 0, 'rgba(0,0,0,0.25)');
            u.ellipse(g, 0.45 * r, -0.4 * r, 0.38 * r, 0.3 * r, 0, 'rgba(0,0,0,0.25)');
            for (let i = 0; i < 4; i++) u.circle(g, (-0.75 + i * 0.5) * r, 1.7 * r, 0.22 * r, '#f5f5f5');
        },
    },
    {
        id: 'spooky_pumpkin', name: 'Pumpkin', rarity: 'common', tags: ['spooky', 'pumpkin', 'orange'],
        fill: '#ff7a1a',
        draw(g, c) {
            const r = c.r;
            for (const x of [-0.5, 0, 0.5]) u.line(g, [[x * r, -1.0 * r], [x * r, 1.5 * r]], 'rgba(120,50,0,0.5)', 0.08 * r);
        },
        extras(g, c) {
            const r = c.r;
            u.rect(g, -0.12 * r, -1.6 * r, 0.24 * r, 0.45 * r, '#2e7d32');
        },
    },
    {
        id: 'spooky_bat', name: 'Bat', rarity: 'common', tags: ['spooky', 'bat', 'purple'],
        fill: '#3b1f4f',
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.poly(g, [[s * 0.9 * r, -0.2 * r], [s * 2.2 * r, -0.9 * r], [s * 2.0 * r, 0.5 * r], [s * 1.2 * r, 0.2 * r]], '#2a1239');
                u.poly(g, [[s * 0.9 * r, -1.2 * r], [s * 0.6 * r, -1.7 * r], [s * 0.2 * r, -1.2 * r]], '#2a1239');
            }
        },
    },
    {
        id: 'spooky_witch', name: 'Witch', rarity: 'common', tags: ['spooky', 'witch', 'green'],
        fill: '#4caf50',
        pattern: [['collar', '#7b1fa2']],
        extras(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -1.25 * r, 1.4 * r, 0.3 * r, 0, '#1a1a2e');
            u.poly(g, [[-0.8 * r, -1.3 * r], [0.8 * r, -1.3 * r], [0.1 * r, -2.5 * r]], '#1a1a2e');
        },
    },
    {
        id: 'spooky_skeleton', name: 'Skeleton', rarity: 'common', tags: ['spooky', 'skeleton', 'black'],
        fill: '#111111',
        draw(g, c) {
            const r = c.r;
            for (let i = 0; i < 4; i++) {
                const y = (-0.2 + i * 0.4) * r;
                u.line(g, [[-0.6 * r, y], [0.6 * r, y]], '#ffffff', 0.08 * r);
            }
        },
    },
    {
        id: 'spooky_mummy', name: 'Mummy', rarity: 'common', tags: ['spooky', 'mummy', 'bandage'],
        fill: '#efe6cf',
        draw(g, c) {
            const r = c.r;
            for (let i = 0; i < 4; i++) u.rect(g, -r, (-1.0 + i * 0.6) * r, 2 * r, 0.18 * r, '#d9cdb0');
        },
    },
    {
        id: 'spooky_zombie', name: 'Zombie', rarity: 'rare', tags: ['spooky', 'zombie', 'green', 'stitches'],
        fill: '#7cb342',
        pattern: [['blobs', ['#558b2f', '#9ccc65'], 6, 3]],
        draw(g, c) {
            const r = c.r;
            u.line(g, [[-0.7 * r, 0.1 * r], [0.7 * r, 0.1 * r]], '#222222', 0.05 * r);
            for (let i = 0; i < 5; i++) {
                const x = (-0.6 + i * 0.3) * r;
                u.line(g, [[x, 0.0 * r], [x, 0.25 * r]], '#222222', 0.05 * r);
            }
        },
    },
    {
        id: 'spooky_vampire', name: 'Vampire', rarity: 'rare', tags: ['spooky', 'vampire', 'pale', 'red'],
        fill: '#eceff1',
        pattern: [['collar', '#b71c1c']],
        extras(g, c) {
            const r = c.r;
            for (const s of [-1, 1]) {
                u.poly(g, [[s * 0.9 * r, -0.6 * r], [s * 1.9 * r, -0.2 * r], [s * 1.7 * r, 0.6 * r], [s * 0.7 * r, 0.1 * r]], '#880e0e');
                u.poly(g, [[s * 1.1 * r, -0.4 * r], [s * 1.6 * r, -0.2 * r], [s * 1.5 * r, 0.4 * r], [s * 0.9 * r, 0.0 * r]], '#b71c1c');
            }
        },
    },
    {
        id: 'spooky_candle', name: 'Candle Ghost', rarity: 'epic', tags: ['spooky', 'candle', 'glow', 'wax'], anim: true,
        fill: '#f3ead2',
        draw(g, c) {
            const r = c.r;
            u.rect(g, -0.6 * r, -0.9 * r, 0.2 * r, 0.4 * r, '#e4d7b5');
            u.rect(g, 0.45 * r, -0.7 * r, 0.2 * r, 0.5 * r, '#e4d7b5');
        },
        extras(g, c) {
            const r = c.r;
            const tip = -2.3 * r + Math.sin(c.t / 110) * 0.12 * r;
            const sway = Math.sin(c.t / 170) * 0.06 * r;
            u.circle(g, 0, -1.7 * r, 0.9 * r, u.radial(g, 0, -1.7 * r, 0.1 * r, 0, -1.7 * r, 0.9 * r, ['rgba(255,200,60,0.55)', 'rgba(255,200,60,0)']));
            u.poly(g, [[-0.2 * r, -1.3 * r], [0.2 * r, -1.3 * r], [0.1 * r, -1.8 * r], [sway, tip], [-0.1 * r, -1.8 * r]], '#ffb300');
            u.poly(g, [[-0.08 * r, -1.35 * r], [0.08 * r, -1.35 * r], [sway * 0.5, -1.85 * r]], '#fff59d');
        },
    },
    {
        id: 'spooky_reaper', name: 'Reaper', rarity: 'legendary', tags: ['spooky', 'reaper', 'black', 'mist'], anim: true,
        fill: '#0d0d12',
        draw(g, c) {
            const r = c.r;
            u.ellipse(g, 0, -0.9 * r, 0.8 * r, 0.7 * r, 0, '#000000');
        },
        extras(g, c) {
            const r = c.r;
            for (let i = 0; i < 3; i++) {
                const off = Math.sin(c.t / 400 + i) * 0.1 * r;
                u.ellipse(g, (i - 1) * 0.9 * r + off, 1.7 * r, 0.6 * r, 0.3 * r, 0, 'rgba(150,80,255,0.45)');
            }
        },
    },
]);
// ---- cosmetics/packs/skin-premium.js
// Premium skins: bought with Wobux (src/shared/shop.ts, slot 'soccerskin'; the shop id is the skin id). What a
// picture can't do (limbs with their own physics, splashes) lives in ../premium, keyed by the same id.
Cosmetics.define({ pack: 'skin-premium', category: 'skin', author: 'core' }, (u) => {
    const srand = u.rng(808);
    // chromatophores: the colour spots a squid's skin flickers with
    const SPOTS = Array.from({ length: 13 }, () => ({ x: srand() * 1.7 - 0.85, y: srand() * 2.1 - 0.9, s: 0.07 + srand() * 0.08, ph: srand() * 6.28 }));
    // the glowing dots down each flank
    const GLOW = [[-0.9, -0.05], [-0.93, 0.35], [-0.9, 0.75], [-0.78, 1.15], [0.9, -0.05], [0.93, 0.35], [0.9, 0.75], [0.78, 1.15]];
    const KRAKEN_SKIN = (g, c) => u.radial(g, -c.r * 0.3, -c.r * 0.6, 2, 0, 0.1 * c.r, c.r * 1.9, [[0, '#ff8a96'], [0.32, '#c8324f'], [0.72, '#6e1638'], [1, '#2a0718']]);
    return [
        {
            id: 'soccer_kraken', name: 'Kraken', rarity: 'epic', anim: true, tags: ['premium', 'ocean', 'squid'],
            desc: 'A squid-headed terror of the deep. Its arms swing on their own and every jump makes a splash.',
            fill: KRAKEN_SKIN,
            draw(g, c) {
                const r = c.r, t = c.t;
                // pale underside
                u.ellipse(g, 0, 1.3 * r, 0.78 * r, 0.62 * r, 0, 'rgba(255,212,222,0.38)');
                for (let k = 0; k < 3; k++) u.line(g, [[-0.5 * r, (0.95 + k * 0.22) * r], [0.5 * r, (0.95 + k * 0.22) * r]], 'rgba(150,40,70,0.22)', 1.5, 'round');
                // chromatophores, each pulsing on its own beat
                for (const s of SPOTS) {
                    const k = 0.55 + 0.45 * Math.sin(t * 0.004 + s.ph);
                    u.circle(g, s.x * r, s.y * r, s.s * r * (0.7 + 0.5 * k), `rgba(255,150,120,${0.18 * k})`);
                    u.circle(g, s.x * r, s.y * r, s.s * r * 0.55 * k, 'rgba(60,6,26,0.6)');
                }
                // bioluminescence: a wave of light running down the flanks
                for (const [x, y] of GLOW) {
                    const a = Math.max(0, Math.sin(t * 0.005 - y * 2.4));
                    u.circle(g, x * r, y * r, 0.14 * r, `rgba(90,230,255,${0.12 + 0.3 * a})`);
                    u.circle(g, x * r, y * r, 0.055 * r, `rgba(210,252,255,${0.45 + 0.55 * a})`);
                }
                // the eye: a gold socket ring round where the game draws it, and a heavy brow
                const ex = 0.4 * r * c.look, ey = -0.4 * r;
                u.circle(g, ex, ey, 0.36 * r, '#f6b93b', '#7d3c0a', 0.05 * r);
                g.strokeStyle = '#3d0a1f'; g.lineWidth = 0.11 * r; g.lineCap = 'round';
                g.beginPath(); g.arc(ex, ey + 0.06 * r, 0.47 * r, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
            },
            extras(g, c) {
                // the mantle: the squid's long head, leaning back as it swims, fins beating near the tip. Under a hat
                // only the fins and a low cap show, so the hat still sits on the head.
                const r = c.r, t = c.t, back = -c.look, hat = !!(c.hat && !c.hat.clearTop);
                const tipY = (hat ? -1.75 : -2.55) * r, sway = Math.sin(t * 0.003) * 0.07 * r, tipX = back * 0.18 * r + sway;
                const baseY = -0.7 * r, finY = hat ? -1.35 * r : -1.95 * r, beat = 0.75 + 0.25 * Math.sin(t * 0.009);
                // fins first, so the mantle overlaps their roots
                for (const s of [-1, 1]) {
                    const fx = tipX * 0.6 + s * 0.22 * r, out = fx + s * (hat ? 0.85 : 1.05) * r * beat;
                    g.beginPath();
                    g.moveTo(fx, finY - 0.5 * r);
                    g.quadraticCurveTo(out, finY - 0.45 * r, out, finY + 0.05 * r);
                    g.quadraticCurveTo(fx + s * 0.55 * r, finY + 0.35 * r, fx + s * 0.25 * r, finY + 0.6 * r);
                    g.closePath();
                    g.fillStyle = u.linear(g, fx, 0, fx + s * r, 0, ['#d9435f', '#7a1a3c']);
                    g.fill();
                    g.strokeStyle = 'rgba(40,0,18,0.45)'; g.lineWidth = 1.5; g.stroke();
                    for (let k = 0; k < 4; k++) u.line(g, [[fx + s * 0.3 * r, finY - 0.3 * r + k * 0.18 * r], [out - s * 0.12 * r, finY - 0.3 * r + k * 0.11 * r]], 'rgba(255,190,200,0.4)', 1, 'round');
                }
                // the mantle itself
                g.beginPath();
                g.moveTo(-0.9 * r, baseY);
                g.bezierCurveTo(-0.95 * r, (baseY + tipY) * 0.55, tipX - 0.45 * r, tipY + 0.25 * r, tipX, tipY);
                g.bezierCurveTo(tipX + 0.45 * r, tipY + 0.25 * r, 0.95 * r, (baseY + tipY) * 0.55, 0.9 * r, baseY);
                g.quadraticCurveTo(0, baseY + 0.35 * r, -0.9 * r, baseY);
                g.closePath();
                g.fillStyle = u.radial(g, -0.25 * r, (baseY + tipY) * 0.55, 2, 0, baseY, 1.9 * r, [[0, '#ff8a96'], [0.4, '#c8324f'], [1, '#4a0d27']]);
                g.fill();
                g.save(); g.clip();
                // ridges running up to the tip, and spots
                for (const k of [-0.5, 0, 0.5]) {
                    g.beginPath(); g.moveTo(k * 1.3 * r, baseY + 0.2 * r);
                    g.quadraticCurveTo(k * 0.9 * r + tipX * 0.4, (baseY + tipY) * 0.5, tipX, tipY + 0.05 * r);
                    g.strokeStyle = 'rgba(70,6,30,0.35)'; g.lineWidth = 2; g.stroke();
                }
                for (let i = 0; i < 5; i++) {
                    const k = 0.55 + 0.45 * Math.sin(t * 0.004 + i * 1.7);
                    u.circle(g, ((i % 3) - 1) * 0.42 * r + tipX * (0.3 + i * 0.1), baseY + (tipY - baseY) * (0.2 + i * 0.14), 0.07 * r * k + 1, 'rgba(60,6,26,0.55)');
                }
                // a soft highlight down the front
                u.ellipse(g, tipX * 0.5 - 0.35 * r, (baseY + tipY) * 0.5, 0.14 * r, 0.6 * r, 0.15 * back, 'rgba(255,255,255,0.18)');
                g.restore();
                g.strokeStyle = 'rgba(40,0,18,0.4)'; g.lineWidth = 2;
                g.beginPath();
                g.moveTo(-0.9 * r, baseY);
                g.bezierCurveTo(-0.95 * r, (baseY + tipY) * 0.55, tipX - 0.45 * r, tipY + 0.25 * r, tipX, tipY);
                g.bezierCurveTo(tipX + 0.45 * r, tipY + 0.25 * r, 0.95 * r, (baseY + tipY) * 0.55, 0.9 * r, baseY);
                g.stroke();
            },
        },
        {
            // Mr. Sigma, the Function Teacher from Wobble Defense (games/defense/content/units/sigma.ts): his light
            // blue polo with a Σ crest, his grey beard, and his chalk-tipped pointer. His jumps are graphed in chalk
            // (premium/sigma.ts).
            id: 'soccer_sigma', name: 'Mr. Sigma', rarity: 'epic', anim: true, tags: ['premium', 'teacher', 'math', 'defense'],
            desc: 'The Function Teacher. Every jump is a lesson, graphed in chalk.',
            fill: (g, c) => u.radial(g, -c.r * 0.3, -c.r * 0.7, 2, 0, -0.3 * c.r, c.r * 1.6, ['#f8d6b8', '#e2a983', '#c4865f']),
            draw(g, c) {
                const r = c.r, L = c.look;
                // the polo, with its collar, placket and crest
                g.beginPath();
                g.moveTo(-1.3 * r, 0.02 * r); g.quadraticCurveTo(0, 0.3 * r, 1.3 * r, 0.02 * r);
                g.lineTo(1.3 * r, 1.9 * r); g.lineTo(-1.3 * r, 1.9 * r); g.closePath();
                g.fillStyle = u.linear(g, 0, 0, 0, 1.8 * r, ['#a9d8f7', '#74b2df', '#4f8fc0']); g.fill();
                u.line(g, [[-1.3 * r, 1.45 * r], [1.3 * r, 1.45 * r]], 'rgba(30,70,110,0.25)', 0.06 * r);
                u.rect(g, -0.08 * r, 0.22 * r, 0.16 * r, 0.62 * r, '#5f9fcf', 'rgba(30,70,110,0.45)', 0.03 * r);
                for (const y of [0.38, 0.64]) u.circle(g, 0, y * r, 0.045 * r, '#f4f8fb', 'rgba(30,70,110,0.5)', 0.02 * r);
                for (const s of [-1, 1]) u.poly(g, [[0, 0.24 * r], [s * 0.55 * r, 0.04 * r], [s * 0.46 * r, 0.42 * r]], '#c4e6fb', 'rgba(30,70,110,0.55)', 0.035 * r);
                g.fillStyle = '#1d3b5c'; g.font = `700 ${0.36 * r}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.fillText('Σ', 0.6 * r * L, 1.0 * r);
                // an ear on the far side of the face
                u.ellipse(g, -0.92 * r * L, -0.42 * r, 0.16 * r, 0.22 * r, 0, '#e2a983', 'rgba(120,60,30,0.35)', 0.03 * r);
                // the beard: sideburns down to the collar, open round the face
                g.beginPath();
                g.moveTo(-1.15 * r, -0.62 * r); g.lineTo(-1.15 * r, 0.06 * r);
                g.bezierCurveTo(-0.9 * r, 0.55 * r, 0.25 * r * L - 0.35 * r, 0.66 * r, 0.25 * r * L, 0.6 * r);
                g.bezierCurveTo(0.25 * r * L + 0.35 * r, 0.66 * r, 0.9 * r, 0.55 * r, 1.15 * r, 0.06 * r);
                g.lineTo(1.15 * r, -0.62 * r);
                g.lineTo(0.96 * r, -0.58 * r);
                g.quadraticCurveTo(0.8 * r, -0.12 * r, 0.3 * r * L, -0.16 * r);
                g.quadraticCurveTo(-0.8 * r, -0.12 * r, -0.96 * r, -0.58 * r);
                g.closePath();
                g.fillStyle = u.linear(g, 0, -0.6 * r, 0, 0.45 * r, ['#a39890', '#8d8279', '#b8afa7']); g.fill();
                g.strokeStyle = 'rgba(70,58,50,0.35)'; g.lineWidth = 0.03 * r; g.lineCap = 'round';
                for (let i = -4; i <= 4; i++) { const x = 0.25 * r * L + i * 0.17 * r; g.beginPath(); g.moveTo(x, 0.1 * r); g.lineTo(x * 1.02, 0.42 * r - Math.abs(i) * 0.06 * r); g.stroke(); }
                u.ellipse(g, 0.25 * r * L - 0.2 * r, 0.3 * r, 0.12 * r, 0.25 * r, 0.2, 'rgba(255,255,255,0.12)');
                // moustache and a smile, on the side he faces
                u.ellipse(g, 0.34 * r * L, -0.07 * r, 0.3 * r, 0.09 * r, 0, '#7b6f66');
                g.strokeStyle = '#5a2b1d'; g.lineWidth = 0.05 * r;
                g.beginPath(); g.arc(0.34 * r * L, -0.02 * r, 0.12 * r, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
                // hair: short and dark, grey at the temples, a side part
                g.beginPath();
                g.moveTo(-1.2 * r, -0.62 * r); g.lineTo(-1.2 * r, -1.5 * r); g.lineTo(1.2 * r, -1.5 * r); g.lineTo(1.2 * r, -0.62 * r);
                g.quadraticCurveTo(1.0 * r, -0.98 * r, 0.55 * r * L, -1.0 * r);
                g.quadraticCurveTo(-0.6 * r * L, -0.92 * r, -1.2 * r, -0.62 * r);
                g.closePath();
                g.fillStyle = '#3a2a22'; g.fill();
                for (const s of [-1, 1]) u.ellipse(g, s * 1.05 * r, -0.75 * r, 0.16 * r, 0.22 * r, 0, 'rgba(170,165,160,0.8)');
                u.line(g, [[-0.25 * r * L, -1.4 * r], [-0.1 * r * L, -1.02 * r]], 'rgba(255,255,255,0.18)', 0.04 * r);
                // a bushy brow over the eye, lifting now and then
                const lift = Math.max(0, Math.sin(c.t * 0.0021)) ** 6 * 0.08 * r;
                u.line(g, [[0.2 * r * L, -0.73 * r - lift], [0.62 * r * L, -0.79 * r - lift]], '#3a2a22', 0.12 * r);
            },
            extras(g, c) {
                // the chalk-tipped pointer in his front hand, tapping the air as if at the board
                const r = c.r, L = c.look;
                const hx = 1.0 * r * L, hy = 0.5 * r, len = 1.75 * r;
                const tap = Math.max(0, Math.sin(c.t * 0.006)) ** 4 * 0.22;
                const a = -1.05 - tap, tx = hx + L * Math.cos(a) * len, ty = hy + Math.sin(a) * len;
                const cx = hx + L * Math.cos(a) * len * 0.86, cy = hy + Math.sin(a) * len * 0.86;
                u.line(g, [[hx - L * Math.cos(a) * 0.15 * r, hy - Math.sin(a) * 0.15 * r], [cx, cy]], '#5e3a1a', 0.13 * r, 'round');
                u.line(g, [[hx, hy], [cx, cy]], '#9a6332', 0.08 * r, 'round');
                u.circle(g, tx, ty, 0.2 * r, 'rgba(255,255,255,0.22)');
                u.line(g, [[cx, cy], [tx, ty]], '#fbfbf6', 0.1 * r, 'round');
                u.circle(g, hx, hy, 0.2 * r, '#e8b08a', 'rgba(120,60,30,0.5)', 0.04 * r);
            },
        },
    ];
});
// ---- the order old saves and old clients referred to items by
const COS_LEGACY = {
            skin: ['classic', 'gold', 'galaxy', 'tiger', 'ninja', 'robot', 'slime', 'magma', 'jersey_hoops', 'jersey_brazil', 'jersey_pinstripe', 'jersey_sash', 'jersey_checker', 'jersey_retro', 'jersey_tuxedo', 'jersey_hawaiian', 'jersey_rainbow', 'jersey_camo'],
            hat: ['none', 'crown', 'cap', 'party', 'viking', 'tophat', 'halo', 'hat_beanie', 'hat_fedora', 'hat_bunny', 'hat_headband', 'hat_wizard', 'hat_pirate', 'hat_propeller', 'hat_flower', 'hat_santa', 'hat_horns'],
            boots: ['none', 'cleats', 'sneaks', 'rain', 'rocket', 'gold'],
            acc: ['none', 'shades', 'mustache', 'bowtie', 'scarf', 'medal'],
            ball: ['classic', 'beach', 'fire', 'neon', 'eight', 'ball_ice', 'ball_galaxy', 'ball_candy', 'ball_melon', 'ball_retro', 'ball_disco', 'ball_bubble', 'ball_gold', 'ball_rainbow', 'ball_pixel'],
            arena: ['night', 'sunset', 'neon', 'beach']
        };
for (const cat in COS_LEGACY) Cosmetics.legacy(cat, COS_LEGACY[cat]);

export default Cosmetics;
